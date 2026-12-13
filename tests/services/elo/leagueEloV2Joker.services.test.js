import { describe, expect, it, vi } from "vitest";
import {
	computeDuoV2,
	computeMatchV2,
	LEAGUE_ELO_V2_DEFAULTS,
} from "../../../src/api/services/elo/leagueEloV2.services.js";
import {
	buildMatchV2,
	emptyStatsV2,
} from "../../../src/api/services/elo/leagueEloV2Input.services.js";
import { replayLeagueEloV2 } from "../../../src/api/services/elo/leagueEloV2Replay.services.js";

const player = (playerId, rating, stats = {}) => ({
	playerId,
	rating,
	stats: { ...emptyStatsV2(), ...stats },
});
const deltas = (result) =>
	Object.fromEntries(result.rows.map((r) => [r.playerId, r.delta]));
const sum = (result) => result.rows.reduce((t, r) => t + r.delta, 0);

describe("computeMatchV2 — underdog joker", () => {
	it("doubles every delta for both sides (1v1 3:1, equal ratings)", () => {
		const match = {
			sides: [[player("A", 1500)], [player("B", 1500)]],
			score: [3, 1],
			shootoutWinner: null,
		};

		const normal = computeMatchV2(match, 75);
		const joker = computeMatchV2({ ...match, jokerSide: 1 }, 75);

		expect(deltas(normal)).toEqual({ A: 24, B: -24 });
		expect(deltas(joker)).toEqual({ A: 48, B: -48 });
		expect(joker.jokerFactor).toBe(2);
	});

	it("counts the same whichever side holds the joker", () => {
		const match = {
			sides: [[player("A", 1500)], [player("B", 1500)]],
			score: [1, 0],
			shootoutWinner: null,
		};

		const jokerHome = computeMatchV2({ ...match, jokerSide: 0 }, 75);
		const jokerAway = computeMatchV2({ ...match, jokerSide: 1 }, 75);

		expect(deltas(jokerHome)).toEqual(deltas(jokerAway));
		expect(deltas(jokerHome)).toEqual({ A: 32, B: -32 });
	});

	it("stays zero-sum in a 2v2 with uneven duo contributions", () => {
		const match = {
			sides: [
				[player("A", 1700, { goals: 2 }), player("B", 1400, { assists: 1 })],
				[player("C", 1500), player("D", 1450, { redCards: 1 })],
			],
			score: [2, 1],
			shootoutWinner: null,
			jokerSide: 1,
		};

		const result = computeMatchV2(match, 75);

		expect(sum(result)).toBe(0);
	});

	it("keeps the minimum win of +1 when doubling still rounds to 0", () => {
		const result = computeMatchV2(
			{
				sides: [[player("A", 2200, { goals: 1 })], [player("B", 1300)]],
				score: [1, 0],
				shootoutWinner: null,
				jokerSide: 1,
			},
			75,
		);

		expect(deltas(result)).toEqual({ A: 1, B: -1 });
	});

	it("doubles the damped value of a shootout (S 0.6, damping 0.5)", () => {
		const match = {
			sides: [[player("A", 1500)], [player("B", 1500)]],
			score: [2, 2],
			shootoutWinner: 0,
		};

		const normal = computeMatchV2(match, 75);
		const joker = computeMatchV2({ ...match, jokerSide: 0 }, 75);

		expect(deltas(normal)).toEqual({ A: 2, B: -2 }); // 1.6 rounded
		expect(deltas(joker)).toEqual({ A: 3, B: -3 }); // 3.2 rounded
	});

	it("doubles the already damped value of a repeated pairing", () => {
		const match = {
			sides: [[player("A", 1500)], [player("B", 1500)]],
			score: [3, 1],
			shootoutWinner: null,
			pairingGameNumber: 2,
		};

		const normal = computeMatchV2(match, 75);
		const joker = computeMatchV2({ ...match, jokerSide: 0 }, 75);

		expect(deltas(normal)).toEqual({ A: 19, B: -19 }); // 24 * 0.8 = 19.2
		expect(deltas(joker)).toEqual({ A: 38, B: -38 });
	});

	it("applies to the 1v2 handicap game too", () => {
		const match = {
			sides: [
				[player("A", 1500)],
				[player("B", 1500), player("C", 1500)],
			],
			score: [1, 0],
			shootoutWinner: null,
		};

		const normal = computeMatchV2(match, 75);
		const joker = computeMatchV2({ ...match, jokerSide: 0 }, 75);

		expect(sum(joker)).toBe(0);
		// Doubled before rounding, so the integers may differ from 2x by one.
		expect(Math.abs(joker.rows[0].delta - 2 * normal.rows[0].delta)).toBeLessThanOrEqual(1);
		expect(joker.rows[0].delta).toBeGreaterThan(normal.rows[0].delta);
	});

	it("changes nothing without a joker: factor 1 and the same rows as before", () => {
		const match = {
			sides: [[player("A", 1600, { goals: 2 })], [player("B", 1400)]],
			score: [2, 0],
			shootoutWinner: null,
		};

		const withNull = computeMatchV2({ ...match, jokerSide: null }, 75);
		const without = computeMatchV2(match, 75);

		expect(withNull.jokerFactor).toBe(1);
		expect(withNull.rows).toEqual(without.rows);
	});

	it("takes the factor from the parameters", () => {
		const params = { ...LEAGUE_ELO_V2_DEFAULTS, jokerFactor: 3 };

		const result = computeMatchV2(
			{
				sides: [[player("A", 1500)], [player("B", 1500)]],
				score: [3, 1],
				shootoutWinner: null,
				jokerSide: 0,
			},
			75,
			params,
		);

		expect(deltas(result)).toEqual({ A: 72, B: -72 });
	});
});

describe("computeDuoV2 — underdog joker", () => {
	const sides = [
		[player("A", 1500), player("B", 1500)],
		[player("C", 1500), player("D", 1500)],
	];
	const base = { sides, score: [1, 0], shootoutWinner: null };

	it("doubles the duo update in a 2v2 and stays zero-sum", () => {
		const normal = computeMatchV2(base, 75);
		const joker = computeMatchV2({ ...base, jokerSide: 1 }, 75);

		const [n] = computeDuoV2(normal, sides, new Map(), 75);
		const [j, jOther] = computeDuoV2(joker, sides, new Map(), 75);

		expect(n.delta).toBe(16);
		expect(j.delta).toBe(32);
		expect(jOther.delta).toBe(-32);
	});

	it("is unchanged for results that predate the joker field", () => {
		const legacy = { ...computeMatchV2(base, 75) };
		delete legacy.jokerFactor;

		const [d] = computeDuoV2(legacy, sides, new Map(), 75);

		expect(d.delta).toBe(16);
	});
});

describe("joker input and replay", () => {
	const lineup = [
		{ player_id: "a", team: "home" },
		{ player_id: "b", team: "away" },
	];
	const row = { id: "g1", played_at: "2026-12-01T10:00:00Z", score_home: 1, score_away: 0 };

	it("maps joker_side to the side index", () => {
		expect(buildMatchV2({ ...row, joker_side: "home" }, lineup).jokerSide).toBe(0);
		expect(buildMatchV2({ ...row, joker_side: "away" }, lineup).jokerSide).toBe(1);
		expect(buildMatchV2({ ...row, joker_side: null }, lineup).jokerSide).toBeNull();
		expect(buildMatchV2(row, lineup).jokerSide).toBeNull();
	});

	it("replays a joker game with the doubled factor", () => {
		const match = buildMatchV2(
			{ ...row, score_home: 3, score_away: 1, joker_side: "away" },
			lineup,
		);

		const { players, log } = replayLeagueEloV2([match]);

		expect(log[0].result.jokerFactor).toBe(2);
		expect(players.get("a").rating).toBe(1548);
		expect(players.get("b").rating).toBe(1452);
	});
});

vi.mock("../../../src/config/logger.config.js", () => ({
	logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
