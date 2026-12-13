import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/api/helpers/database.helpers.js", () => ({
	query: vi.fn(),
}));

import { query } from "../../../src/api/helpers/database.helpers.js";
import {
	chanceWithin,
	getOdds,
	getSideChances,
} from "../../../src/api/services/odds.services.js";

const NOW = new Date("2026-12-10T12:00:00Z"); // Thursday, 2026-W50

/** Routes the service's queries by SQL fragment. */
function mockDb({ ratings = {}, handicap = null, used = [], games = [] } = {}) {
	query.mockImplementation(async (sql) => {
		if (sql.includes("FROM profiles")) {
			return Object.entries(ratings).map(([id, r]) => ({
				id,
				current_rating: r,
			}));
		}
		if (sql.includes("season_elo_standings")) {
			return handicap == null ? [] : [{ handicap: String(handicap) }];
		}
		if (sql.includes("FROM game_players")) return games;
		if (sql.includes("joker_player_id")) return used;
		return [];
	});
}

describe("chanceWithin", () => {
	it("accepts exactly the limit and rejects one thousandth above", () => {
		expect(chanceWithin(0.4, 0.4)).toBe(true);
		expect(chanceWithin(0.401, 0.4)).toBe(false);
		expect(chanceWithin(0.45, 0.4 + 0.05)).toBe(true);
	});
});

describe("getOdds — eligibility", () => {
	beforeEach(() => vi.clearAllMocks());

	it("offers the joker at exactly 0.400", async () => {
		// home duo 1500/1500 vs away duo 1572/1568 (side strength 1570.4)
		mockDb({ ratings: { a: 1500, b: 1500, c: 1572, d: 1568 } });

		const odds = await getOdds(["a", "b"], ["c", "d"], NOW);

		expect(odds.chance).toEqual({ home: 0.4, away: 0.6 });
		expect(odds.joker.side).toBe("home");
	});

	it("offers nothing at 0.401", async () => {
		mockDb({ ratings: { a: 1430, b: 1500 } });

		const odds = await getOdds(["a"], ["b"], NOW);

		expect(odds.chance).toEqual({ home: 0.401, away: 0.599 });
		expect(odds.joker.side).toBeNull();
		expect(odds.joker.preview).toBeNull();
	});

	it("offers the joker to the away side and previews its win and loss", async () => {
		mockDb({ ratings: { a: 1571, b: 1500 } });

		const odds = await getOdds(["a"], ["b"], NOW);

		expect(odds).toMatchObject({
			rated: true,
			mode: "1v1",
			joker: {
				threshold: 0.4,
				weeklyLimit: 2,
				week: "2026-W50",
				side: "away",
			},
		});
		const { win, loss, winWithJoker, lossWithJoker } = odds.joker.preview;
		expect(win).toBeGreaterThan(0);
		expect(loss).toBeLessThan(0);
		expect(winWithJoker).toBeGreaterThan(win);
		expect(lossWithJoker).toBeLessThan(loss);
		expect(Number.isInteger(win)).toBe(true);
	});

	it("uses the start rating for players without a profile and the stored handicap in 1v2", async () => {
		mockDb({ ratings: { a: 1500 }, handicap: 200 });

		const odds = await getOdds(["a"], ["b", "c"], NOW);

		expect(odds.mode).toBe("1v2");
		// duo (1500) + H 200 against solo 1500: the solo player is the underdog
		expect(odds.joker.side).toBe("home");
		expect(odds.chance.home).toBeLessThan(0.4);
	});

	it("falls back to the start handicap when no standings exist", async () => {
		mockDb({ ratings: {}, handicap: null });

		const withDefault = await getOdds(["a"], ["b", "c"], NOW);
		mockDb({ ratings: {}, handicap: 75 });
		const withStored = await getOdds(["a"], ["b", "c"], NOW);

		expect(withDefault.chance).toEqual(withStored.chance);
	});

	it("lowers the preview for a repeated pairing this week", async () => {
		const ratings = { a: 1571, b: 1500 };
		mockDb({ ratings });
		const first = await getOdds(["a"], ["b"], NOW);
		mockDb({
			ratings,
			games: [
				{ game_id: "g1", player_id: "a", team: "home" },
				{ game_id: "g1", player_id: "b", team: "away" },
			],
		});

		const repeat = await getOdds(["a"], ["b"], NOW);

		expect(repeat.joker.preview.winWithJoker).toBeLessThan(
			first.joker.preview.winWithJoker,
		);
	});
});

describe("getOdds — not rated and remaining counts", () => {
	beforeEach(() => vi.clearAllMocks());

	it.each([
		["an empty side", [], ["b"]],
		["both sides empty", [], []],
		["three on a side", ["a", "b", "c"], ["d"]],
		["a player on both sides", ["a"], ["a"]],
	])("returns rated:false for %s", async (_name, home, away) => {
		mockDb();

		const odds = await getOdds(home, away, NOW);

		expect(odds).toEqual({ rated: false, mode: null, chance: null, joker: null });
	});

	it("reports remaining jokers for every given player", async () => {
		mockDb({
			ratings: { a: 1500, b: 1500 },
			used: [
				{ joker_player_id: "a", used: 1 },
				{ joker_player_id: "b", used: 2 },
			],
		});

		const odds = await getOdds(["a"], ["b"], NOW);

		expect(odds.joker.remaining).toEqual({ a: 1, b: 0 });
	});
});

describe("getSideChances", () => {
	beforeEach(() => vi.clearAllMocks());

	it("is not rated for an empty side", async () => {
		expect(await getSideChances([], ["b"])).toEqual({ rated: false });
	});

	it("takes ratings and handicap from the caller when given", async () => {
		const chances = await getSideChances(["a"], ["b"], {
			ratings: new Map([
				["a", 1500],
				["b", 1500],
			]),
			handicap: 75,
		});

		expect(chances).toEqual({
			rated: true,
			mode: "1v1",
			chance: { home: 0.5, away: 0.5 },
		});
		expect(query).not.toHaveBeenCalled();
	});
});
