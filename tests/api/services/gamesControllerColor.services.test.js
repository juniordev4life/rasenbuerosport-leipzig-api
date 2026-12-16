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

import {
	assertControllerColorsUnique,
	createGame,
} from "../../../src/api/services/games.services.js";
import { getPool } from "../../../src/config/database.config.js";

const PLAYERS = [
	{ id: "p1", team: "home", controller_color: "yellow" },
	{ id: "p2", team: "home", controller_color: "purple" },
	{ id: "p3", team: "away", controller_color: "cyan" },
	{ id: "p4", team: "away" },
];
const ARGS = {
	mode: "2v2",
	score_home: 0,
	score_away: 0,
	players: PLAYERS,
	created_by: "p1",
	played_at: "2026-12-16T12:00:00.000Z",
	pending: true,
};

function mockPool() {
	const executed = [];
	const client = {
		query: vi.fn(async (sql, params) => {
			executed.push({ sql, params });
			if (sql.includes("INSERT INTO games")) {
				return { rows: [{ id: "game-1", pending: true }] };
			}
			return { rows: [] };
		}),
		release: vi.fn(),
	};
	getPool.mockReturnValue({
		connect: vi.fn(async () => client),
		query: vi.fn(async () => ({ rows: [] })),
	});
	return { executed };
}

describe("assertControllerColorsUnique", () => {
	it("accepts distinct colours and players without one", () => {
		expect(() => assertControllerColorsUnique(PLAYERS)).not.toThrow();
	});

	it("accepts a line-up without any colour (1v1)", () => {
		expect(() =>
			assertControllerColorsUnique([{ id: "a", team: "home" }]),
		).not.toThrow();
	});

	it("rejects two players with the same colour as a 422", () => {
		const players = [
			{ id: "a", team: "home", controller_color: "pink" },
			{ id: "b", team: "away", controller_color: "pink" },
		];

		let error;
		try {
			assertControllerColorsUnique(players);
		} catch (err) {
			error = err;
		}

		expect(error?.message).toBe("Controller color taken");
		expect(error?.statusCode).toBe(422);
	});
});

describe("createGame — controller colour", () => {
	beforeEach(() => vi.clearAllMocks());

	it("stores each player's colour, NULL when none was picked", async () => {
		const { executed } = mockPool();

		await createGame(ARGS);

		const inserts = executed.filter((e) =>
			e.sql.includes("INSERT INTO game_players"),
		);
		expect(inserts).toHaveLength(4);
		expect(inserts[0].sql).toContain("controller_color");
		expect(inserts.map((e) => e.params[4])).toEqual([
			"yellow",
			"purple",
			"cyan",
			null,
		]);
	});

	it("writes nothing when a colour is taken twice", async () => {
		const { executed } = mockPool();
		const players = [
			{ id: "p1", team: "home", controller_color: "pink" },
			{ id: "p2", team: "away", controller_color: "pink" },
		];

		await expect(createGame({ ...ARGS, players })).rejects.toThrow(
			"Controller color taken",
		);
		expect(executed).toHaveLength(0);
	});
});
