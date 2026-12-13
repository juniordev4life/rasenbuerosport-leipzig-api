import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/config/logger.config.js", () => ({
	logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../../../src/api/helpers/database.helpers.js", () => ({
	queryOne: vi.fn(),
}));
vi.mock("../../../src/api/services/elo/leagueEloV2Persistence.services.js", () => ({
	recomputeLeagueEloSafely: vi.fn(async () => ({ status: "ok" })),
}));
vi.mock("../../../src/api/services/jokerQuota.services.js", () => ({
	countJokersUsed: vi.fn(async () => new Map()),
}));
vi.mock("../../../src/api/services/odds.services.js", async () => ({
	// The real threshold comparison, only the data access is replaced.
	chanceWithin: (await vi.importActual("../../../src/api/services/odds.services.js")).chanceWithin,
	getSideChances: vi.fn(),
}));

import { queryOne } from "../../../src/api/helpers/database.helpers.js";
import { recomputeLeagueEloSafely } from "../../../src/api/services/elo/leagueEloV2Persistence.services.js";
import {
	assertJokerAllowed,
	removeJoker,
} from "../../../src/api/services/joker.services.js";
import { countJokersUsed } from "../../../src/api/services/jokerQuota.services.js";
import { getSideChances } from "../../../src/api/services/odds.services.js";

const PLAYERS = [
	{ id: "a", team: "home" },
	{ id: "b", team: "home" },
	{ id: "c", team: "away" },
	{ id: "d", team: "away" },
];
const JOKER = { side: "away", player_id: "c" };
const AT = "2026-12-10T12:00:00Z";
const rated = (home, away) => ({
	rated: true,
	mode: "2v2",
	chance: { home, away },
});

async function expectRejected(promise) {
	await expect(promise).rejects.toMatchObject({
		message: "Joker not allowed",
		statusCode: 422,
	});
}

describe("assertJokerAllowed", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		getSideChances.mockResolvedValue(rated(0.65, 0.35));
		countJokersUsed.mockResolvedValue(new Map());
	});

	it("accepts a valid joker", async () => {
		await expect(assertJokerAllowed(JOKER, PLAYERS, AT)).resolves.toBeUndefined();
		expect(getSideChances).toHaveBeenCalledWith(["a", "b"], ["c", "d"]);
		expect(countJokersUsed).toHaveBeenCalledWith(["c"], AT);
	});

	it("rejects an unrated line-up", async () => {
		getSideChances.mockResolvedValue({ rated: false });

		await expectRejected(assertJokerAllowed(JOKER, PLAYERS, AT));
	});

	it("accepts a side up to threshold + tolerance (0.45) and rejects 0.451", async () => {
		getSideChances.mockResolvedValue(rated(0.55, 0.45));
		await expect(assertJokerAllowed(JOKER, PLAYERS, AT)).resolves.toBeUndefined();

		getSideChances.mockResolvedValue(rated(0.549, 0.451));
		await expectRejected(assertJokerAllowed(JOKER, PLAYERS, AT));
	});

	it("rejects a joker for the favourite side", async () => {
		await expectRejected(
			assertJokerAllowed({ side: "home", player_id: "a" }, PLAYERS, AT),
		);
	});

	it("rejects a player who is not on the joker side", async () => {
		await expectRejected(
			assertJokerAllowed({ side: "away", player_id: "a" }, PLAYERS, AT),
		);
	});

	it("rejects when the weekly limit is used up and accepts with one left", async () => {
		countJokersUsed.mockResolvedValue(new Map([["c", 1]]));
		await expect(assertJokerAllowed(JOKER, PLAYERS, AT)).resolves.toBeUndefined();

		countJokersUsed.mockResolvedValue(new Map([["c", 2]]));
		await expectRejected(assertJokerAllowed(JOKER, PLAYERS, AT));
	});

	it("never leaks the reason in the error", async () => {
		countJokersUsed.mockResolvedValue(new Map([["c", 2]]));

		const err = await assertJokerAllowed(JOKER, PLAYERS, AT).catch((e) => e);

		expect(err.message).toBe("Joker not allowed");
		expect(JSON.stringify(err)).not.toContain("weekly");
	});
});

describe("removeJoker", () => {
	beforeEach(() => vi.clearAllMocks());

	it("returns null for an unknown game", async () => {
		queryOne.mockResolvedValueOnce(null);

		expect(await removeJoker("g1", "u1")).toBeNull();
		expect(recomputeLeagueEloSafely).not.toHaveBeenCalled();
	});

	it("rejects with 403 for someone who neither played nor is admin", async () => {
		queryOne.mockResolvedValueOnce({ id: "g1" }).mockResolvedValueOnce(null);

		await expect(removeJoker("g1", "stranger")).rejects.toMatchObject({
			statusCode: 403,
			message: "Not allowed",
		});
		expect(recomputeLeagueEloSafely).not.toHaveBeenCalled();
	});

	it("clears both columns, recomputes and returns the re-read game", async () => {
		queryOne
			.mockResolvedValueOnce({ id: "g1" })
			.mockResolvedValueOnce({ "?column?": 1 })
			.mockResolvedValueOnce({ id: "g1" })
			.mockResolvedValueOnce({ id: "g1", joker_side: null, joker_player_id: null });

		const game = await removeJoker("g1", "u1");

		expect(queryOne.mock.calls[2][0]).toContain(
			"SET joker_side = NULL, joker_player_id = NULL",
		);
		expect(recomputeLeagueEloSafely).toHaveBeenCalledWith({
			reason: "joker_removed",
			gameId: "g1",
		});
		expect(game.joker_side).toBeNull();
	});
});
