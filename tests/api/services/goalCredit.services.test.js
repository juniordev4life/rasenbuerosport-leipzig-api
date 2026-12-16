import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/config/database.config.js", () => ({
	getPool: vi.fn(),
}));
vi.mock("../../../src/config/logger.config.js", () => ({
	logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
// Keep the real withTransaction (it runs on the mocked pool below), so the
// tests cover COMMIT and ROLLBACK; only queryOne is stubbed.
vi.mock("../../../src/api/helpers/database.helpers.js", async (importOriginal) => ({
	...(await importOriginal()),
	queryOne: vi.fn(),
}));
vi.mock("../../../src/api/services/elo/leagueEloV2Persistence.services.js", () => ({
	recomputeLeagueEloSafely: vi.fn(async () => ({ status: "ok" })),
}));
vi.mock(
	"../../../src/api/services/playerProfile/playerProfile.services.js",
	() => ({ invalidateProfileCache: vi.fn(async () => {}) }),
);
vi.mock("../../../src/api/services/gameDetail.services.js", () => ({
	getGameById: vi.fn(async (id) => ({ id, detail: true })),
}));

import { queryOne } from "../../../src/api/helpers/database.helpers.js";
import { recomputeLeagueEloSafely } from "../../../src/api/services/elo/leagueEloV2Persistence.services.js";
import {
	applyGoalCredits,
	goalSides,
	updateGoalCredits,
} from "../../../src/api/services/goalCredit.services.js";
import { invalidateProfileCache } from "../../../src/api/services/playerProfile/playerProfile.services.js";
import { getPool } from "../../../src/config/database.config.js";

const PLAYERS = [
	{ player_id: "h1", team: "home" },
	{ player_id: "h2", team: "home" },
	{ player_id: "a1", team: "away" },
	{ player_id: "a2", team: "away" },
];

const TIMELINE = [
	{ home: 1, away: 0, team: "home", minute: 12, period: "regular", scored_by: "h1" },
	{ event_type: "card", card_type: "yellow", player_id: "a1", team: "away", period: "regular" },
	{ home: 1, away: 1, team: "away", minute: 40, period: "regular" },
	{ home: 2, away: 1, team: "home", minute: 71, period: "regular", scored_by_name: "Jackson" },
];

describe("goalSides", () => {
	it("maps every goal index to its side and skips other events", () => {
		expect([...goalSides(TIMELINE)]).toEqual([
			[0, "home"],
			[2, "away"],
			[3, "home"],
		]);
	});

	it("derives the side from the running score for legacy goals without team", () => {
		const legacy = [
			{ home: 0, away: 1, period: "regular" },
			{ home: 1, away: 1, period: "regular" },
		];
		expect([...goalSides(legacy)]).toEqual([
			[0, "away"],
			[1, "home"],
		]);
	});

	it("returns an empty map for a missing timeline", () => {
		expect(goalSides(null).size).toBe(0);
		expect(goalSides([]).size).toBe(0);
	});

	it("leaves shootout kicks out", () => {
		const timeline = [
			{ home: 1, away: 1, team: "home", period: "regular" },
			{ home: 2, away: 1, team: "home", period: "penalty", scored_by: "h1" },
		];
		expect([...goalSides(timeline)]).toEqual([[0, "home"]]);
	});
});

describe("goalSides edge cases", () => {
	it("leaves own goals out but keeps counting their score", () => {
		const timeline = [
			{ home: 1, away: 0, team: "home", is_own_goal: true, scored_by: "a1", period: "regular" },
			{ home: 1, away: 1, period: "regular" },
			{ home: 2, away: 1, team: "home", goal_type: "own_goal", period: "regular" },
		];
		expect([...goalSides(timeline)]).toEqual([[1, "away"]]);
	});

	it("leaves out a goal whose side cannot be told instead of guessing", () => {
		const timeline = [
			{ home: 1, away: 0, period: "regular" },
			{ home: 1, away: 0, period: "regular" },
			{ scored_by: "h1" },
		];
		expect([...goalSides(timeline)]).toEqual([[0, "home"]]);
	});

	it("skips null entries instead of throwing", () => {
		expect([...goalSides([null, { home: 1, away: 0, team: "home" }])]).toEqual([[1, "home"]]);
	});
});

describe("applyGoalCredits", () => {
	it("keeps a null entry as null instead of turning it into a goal", () => {
		const timeline = [null, { home: 1, away: 0, team: "home" }];
		expect(applyGoalCredits(timeline, PLAYERS, [{ index: 1, scored_by: "h1" }])).toEqual([
			null,
			{ home: 1, away: 0, team: "home", scored_by: "h1" },
		]);
	});

	it("rejects an own goal as an index", () => {
		const timeline = [{ home: 1, away: 0, team: "home", is_own_goal: true, scored_by: "a1" }];
		expect(() => applyGoalCredits(timeline, PLAYERS, [{ index: 0, scored_by: "h1" }])).toThrow(
			"Goal not found",
		);
	});

	it("sets scorer and assist on an open goal", () => {
		const next = applyGoalCredits(TIMELINE, PLAYERS, [
			{ index: 2, scored_by: "a2", assist_by: "a1" },
		]);
		expect(next[2]).toMatchObject({ scored_by: "a2", assist_by: "a1", minute: 40 });
	});

	it("does not modify the input timeline", () => {
		applyGoalCredits(TIMELINE, PLAYERS, [{ index: 2, scored_by: "a2" }]);
		expect(TIMELINE[2].scored_by).toBeUndefined();
	});

	it("drops a stale display name when the player changes", () => {
		const next = applyGoalCredits(TIMELINE, PLAYERS, [{ index: 3, scored_by: "h2" }]);
		expect(next[3].scored_by).toBe("h2");
		expect(next[3].scored_by_name).toBeUndefined();
	});

	it("clears a field with null and keeps fields that are not sent", () => {
		const timeline = [{ ...TIMELINE[0], assist_by: "h2" }];
		const next = applyGoalCredits(timeline, PLAYERS, [{ index: 0, assist_by: null }]);
		expect(next[0].assist_by).toBeUndefined();
		expect(next[0].scored_by).toBe("h1");
	});

	it("drops the display names of both fields when they are cleared", () => {
		const timeline = [
			{ ...TIMELINE[0], scored_by_name: "Jackson", assist_by: "h2", assist_by_name: "Nkunku" },
		];
		const next = applyGoalCredits(timeline, PLAYERS, [
			{ index: 0, scored_by: null, assist_by: null },
		]);
		expect(next[0].scored_by).toBeUndefined();
		expect(next[0].scored_by_name).toBeUndefined();
		expect(next[0].assist_by).toBeUndefined();
		expect(next[0].assist_by_name).toBeUndefined();
	});

	it("keeps the display name when the same player is sent again", () => {
		const timeline = [{ ...TIMELINE[0], scored_by_name: "Jackson" }];
		const next = applyGoalCredits(timeline, PLAYERS, [{ index: 0, scored_by: "h1" }]);
		expect(next[0].scored_by_name).toBe("Jackson");
	});

	it("applies several changes in one call", () => {
		const next = applyGoalCredits(TIMELINE, PLAYERS, [
			{ index: 0, assist_by: "h2" },
			{ index: 2, scored_by: "a1" },
		]);
		expect(next[0].assist_by).toBe("h2");
		expect(next[2].scored_by).toBe("a1");
	});

	it("rejects a shootout kick as an index", () => {
		const timeline = [{ home: 1, away: 0, team: "home", period: "penalty" }];
		expect(() => applyGoalCredits(timeline, PLAYERS, [{ index: 0, scored_by: "h1" }])).toThrow(
			expect.objectContaining({ statusCode: 422, message: "Goal not found" }),
		);
	});

	it("rejects setting the scorer to the existing assistant", () => {
		const timeline = [{ ...TIMELINE[0], assist_by: "h2" }];
		expect(() => applyGoalCredits(timeline, PLAYERS, [{ index: 0, scored_by: "h2" }])).toThrow(
			expect.objectContaining({ statusCode: 422, message: "Scorer cannot assist own goal" }),
		);
	});

	it("rejects an index that is not a goal", () => {
		expect(() => applyGoalCredits(TIMELINE, PLAYERS, [{ index: 1, scored_by: "a1" }])).toThrow(
			expect.objectContaining({ statusCode: 422, message: "Goal not found" }),
		);
		expect(() => applyGoalCredits(TIMELINE, PLAYERS, [{ index: 9, scored_by: "a1" }])).toThrow(
			expect.objectContaining({ statusCode: 422 }),
		);
	});

	it("rejects a player of the other side or outside the game", () => {
		for (const id of ["a1", "stranger"]) {
			expect(() => applyGoalCredits(TIMELINE, PLAYERS, [{ index: 0, assist_by: id }])).toThrow(
				expect.objectContaining({ statusCode: 422, message: "Player not on scoring side" }),
			);
		}
	});

	it("rejects a scorer assisting their own goal", () => {
		expect(() => applyGoalCredits(TIMELINE, PLAYERS, [{ index: 0, assist_by: "h1" }])).toThrow(
			expect.objectContaining({ statusCode: 422, message: "Scorer cannot assist own goal" }),
		);
	});
});

function buildClient({ pending = false, timeline = TIMELINE, missing = false } = {}) {
	const executed = [];
	const client = {
		query: vi.fn(async (sql, params) => {
			executed.push({ sql, params });
			if (sql.includes("FOR UPDATE")) {
				return { rows: missing ? [] : [{ score_timeline: timeline, pending }] };
			}
			if (sql.includes("FROM game_players")) return { rows: PLAYERS };
			return { rows: [] };
		}),
		release: vi.fn(),
	};
	getPool.mockReturnValue({ connect: async () => client });
	return executed;
}

describe("updateGoalCredits", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("writes the timeline, drops profile caches and re-rates", async () => {
		// Arrange
		queryOne.mockResolvedValueOnce({ id: "g1" }).mockResolvedValueOnce({ "?column?": 1 });
		const executed = buildClient();

		// Act
		const game = await updateGoalCredits("g1", "h1", [{ index: 2, scored_by: "a1" }]);

		// Assert
		expect(game).toEqual({ id: "g1", detail: true });
		const update = executed.find((e) => e.sql.startsWith("UPDATE games"));
		expect(JSON.parse(update.params[0])[2].scored_by).toBe("a1");
		expect(executed.some((e) => e.sql === "COMMIT")).toBe(true);
		expect(invalidateProfileCache).toHaveBeenCalledWith(
			expect.objectContaining({ playerIds: ["h1", "h2", "a1", "a2"] }),
		);
		expect(recomputeLeagueEloSafely).toHaveBeenCalledWith({
			reason: "goal_credits_updated",
			gameId: "g1",
		});
	});

	it("returns null for an unknown game", async () => {
		queryOne.mockResolvedValueOnce(null);
		await expect(updateGoalCredits("g1", "h1", [{ index: 0, scored_by: "h1" }])).resolves.toBeNull();
	});

	it("refuses someone who neither played nor is admin", async () => {
		queryOne.mockResolvedValueOnce({ id: "g1" }).mockResolvedValueOnce(null);
		const executed = buildClient();

		await expect(updateGoalCredits("g1", "x", [{ index: 0, scored_by: "h1" }])).rejects.toMatchObject({
			statusCode: 403,
		});
		expect(executed).toHaveLength(0);
	});

	it("refuses a pending game and rolls back", async () => {
		queryOne.mockResolvedValueOnce({ id: "g1" }).mockResolvedValueOnce({ "?column?": 1 });
		const executed = buildClient({ pending: true });

		await expect(updateGoalCredits("g1", "h1", [{ index: 0, scored_by: "h1" }])).rejects.toMatchObject({
			statusCode: 409,
		});
		expect(executed.some((e) => e.sql === "ROLLBACK")).toBe(true);
		expect(recomputeLeagueEloSafely).not.toHaveBeenCalled();
	});

	it("writes nothing on an invalid change", async () => {
		queryOne.mockResolvedValueOnce({ id: "g1" }).mockResolvedValueOnce({ "?column?": 1 });
		const executed = buildClient();

		await expect(updateGoalCredits("g1", "h1", [{ index: 0, scored_by: "a1" }])).rejects.toMatchObject({
			statusCode: 422,
		});
		expect(executed.some((e) => e.sql.startsWith("UPDATE games"))).toBe(false);
		expect(recomputeLeagueEloSafely).not.toHaveBeenCalled();
	});

	it("lets an admin who did not play edit a game", async () => {
		queryOne.mockResolvedValueOnce({ id: "g1" }).mockResolvedValueOnce({ "?column?": 1 });
		buildClient();

		await expect(updateGoalCredits("g1", "admin-1", [{ index: 2, scored_by: "a1" }])).resolves.toEqual({
			id: "g1",
			detail: true,
		});
		expect(queryOne.mock.calls[1][1]).toEqual(["g1", "admin-1", "admin"]);
	});

	it("treats a game without a stored timeline as having no goals", async () => {
		queryOne.mockResolvedValueOnce({ id: "g1" }).mockResolvedValueOnce({ "?column?": 1 });
		const executed = buildClient({ timeline: null });

		await expect(updateGoalCredits("g1", "h1", [{ index: 0, scored_by: "h1" }])).rejects.toMatchObject({
			statusCode: 422,
			message: "Goal not found",
		});
		expect(executed.some((e) => e.sql === "ROLLBACK")).toBe(true);
	});

	it("writes nothing and skips the re-rating when nothing changes", async () => {
		queryOne.mockResolvedValueOnce({ id: "g1" }).mockResolvedValueOnce({ "?column?": 1 });
		const executed = buildClient();

		await expect(updateGoalCredits("g1", "h1", [{ index: 0, scored_by: "h1" }])).resolves.toEqual({
			id: "g1",
			detail: true,
		});
		expect(executed.some((e) => e.sql.startsWith("UPDATE games"))).toBe(false);
		expect(invalidateProfileCache).not.toHaveBeenCalled();
		expect(recomputeLeagueEloSafely).not.toHaveBeenCalled();
	});

	it("returns null when the game is gone by the time it is locked", async () => {
		queryOne.mockResolvedValueOnce({ id: "g1" }).mockResolvedValueOnce({ "?column?": 1 });
		buildClient({ missing: true });

		await expect(updateGoalCredits("g1", "h1", [{ index: 0, scored_by: "h2" }])).resolves.toBeNull();
		expect(recomputeLeagueEloSafely).not.toHaveBeenCalled();
	});

	it("drops the caches inside the transaction and re-rates after COMMIT", async () => {
		queryOne.mockResolvedValueOnce({ id: "g1" }).mockResolvedValueOnce({ "?column?": 1 });
		const executed = buildClient();
		const order = [];
		invalidateProfileCache.mockImplementationOnce(async () => {
			order.push(executed.some((e) => e.sql === "COMMIT") ? "cache-after-commit" : "cache");
		});
		recomputeLeagueEloSafely.mockImplementationOnce(async () => {
			order.push(executed.some((e) => e.sql === "COMMIT") ? "elo" : "elo-before-commit");
			return { status: "ok" };
		});

		await updateGoalCredits("g1", "h1", [{ index: 2, scored_by: "a1" }]);

		expect(order).toEqual(["cache", "elo"]);
	});
});
