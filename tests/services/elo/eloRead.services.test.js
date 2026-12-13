import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/api/helpers/database.helpers.js", () => ({
	queryOne: vi.fn(),
}));

import { queryOne } from "../../../src/api/helpers/database.helpers.js";
import { getMatchElo } from "../../../src/api/services/elo/eloRead.services.js";

describe("getMatchElo", () => {
	beforeEach(() => vi.clearAllMocks());

	it("exposes joker_factor 2 for a joker snapshot", async () => {
		queryOne.mockResolvedValue({
			game_id: "g1",
			elo_snapshot: { matchMeta: { jokerFactor: 2 } },
		});

		expect((await getMatchElo("g1")).joker_factor).toBe(2);
	});

	it("falls back to 1 without joker or snapshot", async () => {
		queryOne.mockResolvedValueOnce({ game_id: "g1", elo_snapshot: { matchMeta: {} } });
		queryOne.mockResolvedValueOnce({ game_id: "g2", elo_snapshot: null });

		expect((await getMatchElo("g1")).joker_factor).toBe(1);
		expect((await getMatchElo("g2")).joker_factor).toBe(1);
	});

	it("returns null for an unknown game", async () => {
		queryOne.mockResolvedValue(null);

		expect(await getMatchElo("nope")).toBeNull();
	});
});
