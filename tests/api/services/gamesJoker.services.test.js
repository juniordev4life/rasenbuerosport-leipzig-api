import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/config/database.config.js", () => ({
	getPool: vi.fn(),
}));
vi.mock("../../../src/config/logger.config.js", () => ({
	logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../../../src/api/helpers/database.helpers.js", () => ({
	query: vi.fn(async () => []),
	queryOne: vi.fn(async () => null),
}));
vi.mock("../../../src/api/services/elo/leagueEloV2Persistence.services.js", () => ({
	recomputeLeagueEloSafely: vi.fn(async () => ({ status: "ok" })),
}));
vi.mock("../../../src/api/services/leagueSeason.services.js", () => ({
	assertPlayedAtInOpenSeason: vi.fn(async () => {}),
}));
vi.mock("../../../src/api/services/joker.services.js", () => ({
	assertJokerAllowed: vi.fn(async () => {}),
}));
vi.mock(
	"../../../src/api/services/playerProfile/playerProfile.services.js",
	() => ({ invalidateProfileCache: vi.fn(async () => {}) }),
);
vi.mock("../../../src/api/services/pushSender.services.js", () => ({
	notifyMatchCreated: vi.fn(async () => ({ recipients: 0 })),
}));
vi.mock("../../../src/api/services/recording.services.js", () => ({
	hasFailedCapture: vi.fn(async () => false),
}));

import { assertJokerAllowed } from "../../../src/api/services/joker.services.js";
import { recomputeLeagueEloSafely } from "../../../src/api/services/elo/leagueEloV2Persistence.services.js";
import { createGame } from "../../../src/api/services/games.services.js";
import { getPool } from "../../../src/config/database.config.js";

const ARGS = {
	mode: "1v1",
	score_home: 0,
	score_away: 1,
	players: [
		{ id: "p-home", team: "home" },
		{ id: "p-away", team: "away" },
	],
	created_by: "p-home",
	played_at: "2026-12-10T12:00:00.000Z",
};
const JOKER = { side: "away", player_id: "p-away" };

function mockPool() {
	const executed = [];
	const client = {
		query: vi.fn(async (sql, params) => {
			executed.push({ sql, params });
			if (sql.includes("INSERT INTO games")) {
				return { rows: [{ id: "game-1", pending: false }] };
			}
			return { rows: [] };
		}),
		release: vi.fn(),
	};
	const connect = vi.fn(async () => client);
	getPool.mockReturnValue({ connect, query: vi.fn(async () => ({ rows: [] })) });
	return { executed, connect };
}

describe("createGame — joker", () => {
	beforeEach(() => vi.clearAllMocks());

	it("validates with the line-up and played_at, stores both columns, then recomputes", async () => {
		const { executed } = mockPool();

		await createGame({ ...ARGS, joker: JOKER });

		expect(assertJokerAllowed).toHaveBeenCalledWith(
			JOKER,
			ARGS.players,
			ARGS.played_at,
		);
		const insert = executed.find((e) => e.sql.includes("INSERT INTO games"));
		expect(insert.params).toContain("away");
		expect(insert.params).toContain("p-away");
		expect(recomputeLeagueEloSafely).toHaveBeenCalledWith({
			reason: "game_created",
			gameId: "game-1",
		});
	});

	it("writes NULL joker columns and skips validation without a joker", async () => {
		const { executed } = mockPool();

		await createGame(ARGS);

		const insert = executed.find((e) => e.sql.includes("INSERT INTO games"));
		expect(assertJokerAllowed).not.toHaveBeenCalled();
		expect(insert.params.slice(-3)).toEqual([null, null, null]);
	});

	it("answers 422 and writes nothing when the joker is rejected", async () => {
		const { connect } = mockPool();
		const rejection = Object.assign(new Error("Joker not allowed"), {
			statusCode: 422,
		});
		assertJokerAllowed.mockRejectedValueOnce(rejection);

		await expect(createGame({ ...ARGS, joker: JOKER })).rejects.toMatchObject({
			statusCode: 422,
			message: "Joker not allowed",
		});
		expect(connect).not.toHaveBeenCalled();
		expect(recomputeLeagueEloSafely).not.toHaveBeenCalled();
	});
});
