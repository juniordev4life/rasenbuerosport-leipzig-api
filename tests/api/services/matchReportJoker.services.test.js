import { describe, expect, it, vi } from "vitest";

vi.mock("../../../src/config/anthropic.config.js", () => ({
	getAnthropicClient: vi.fn(),
}));
vi.mock("../../../src/api/helpers/database.helpers.js", () => ({
	query: vi.fn(),
	queryOne: vi.fn(),
}));

import { buildJokerContext } from "../../../src/api/services/matchReport.services.js";

const TEAMS = { home: "Heim FC", away: "Gast FC" };
const NAMES = new Map([["u1", "Lena"]]);

describe("buildJokerContext", () => {
	it("is null for a normal game", () => {
		expect(buildJokerContext({ joker_side: null }, TEAMS, NAMES)).toBeNull();
		expect(buildJokerContext({}, TEAMS, NAMES)).toBeNull();
	});

	it("reports a won joker with the player's name and the side's team", () => {
		const game = {
			joker_side: "away",
			joker_player_id: "u1",
			score_home: 1,
			score_away: 2,
		};

		expect(buildJokerContext(game, TEAMS, NAMES)).toEqual({
			pulled_by: "Lena",
			side: "away",
			team_name: "Gast FC",
			won: true,
		});
	});

	it("reports a lost joker", () => {
		const game = {
			joker_side: "home",
			joker_player_id: "u1",
			score_home: 0,
			score_away: 3,
		};

		expect(buildJokerContext(game, TEAMS, NAMES)).toMatchObject({
			side: "home",
			won: false,
		});
	});

	it("leaves the name empty when the player is unknown", () => {
		const game = { joker_side: "home", joker_player_id: "x", score_home: 1, score_away: 0 };

		expect(buildJokerContext(game, TEAMS, NAMES).pulled_by).toBeNull();
	});
});
