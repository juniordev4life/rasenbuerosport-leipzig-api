import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/api/helpers/database.helpers.js", () => ({
	query: vi.fn(async () => []),
}));

import { query } from "../../../src/api/helpers/database.helpers.js";
import {
	countJokersUsed,
	isoWeekBounds,
	remainingJokers,
} from "../../../src/api/services/jokerQuota.services.js";

describe("isoWeekBounds", () => {
	it("keeps Sunday 23:30 Berlin in the old week", () => {
		// 2026-12-13 is a Sunday; 23:30 CET = 22:30Z
		const { week, from, to } = isoWeekBounds("2026-12-13T22:30:00Z");

		expect(week).toBe("2026-W50");
		expect(from.toISOString()).toBe("2026-12-06T23:00:00.000Z");
		expect(to.toISOString()).toBe("2026-12-13T23:00:00.000Z");
	});

	it("starts the new week at Monday 00:00 Berlin", () => {
		// Monday 00:30 CET = Sunday 23:30Z
		const { week, from, to } = isoWeekBounds("2026-12-13T23:30:00Z");

		expect(week).toBe("2026-W51");
		expect(from.toISOString()).toBe("2026-12-13T23:00:00.000Z");
		expect(to.toISOString()).toBe("2026-12-20T23:00:00.000Z");
	});

	it("uses the summer offset in CEST", () => {
		const { week, from, to } = isoWeekBounds("2026-07-01T10:00:00Z");

		expect(week).toBe("2026-W27");
		expect(from.toISOString()).toBe("2026-06-28T22:00:00.000Z");
		expect(to.toISOString()).toBe("2026-07-05T22:00:00.000Z");
	});

	it("handles the week in which the clocks go back (169 hours)", () => {
		const { from, to } = isoWeekBounds("2026-10-22T10:00:00Z");

		expect(from.toISOString()).toBe("2026-10-18T22:00:00.000Z");
		expect(to.toISOString()).toBe("2026-10-25T23:00:00.000Z");
	});

	it("agrees with isoWeekKey at the year boundary", () => {
		// Thursday 2026-12-31 belongs to 2026-W53
		expect(isoWeekBounds("2026-12-31T12:00:00Z").week).toBe("2026-W53");
	});
});

describe("countJokersUsed / remainingJokers", () => {
	beforeEach(() => vi.clearAllMocks());

	it("queries the week bounds with parameters, excluding one game on request", async () => {
		query.mockResolvedValueOnce([{ joker_player_id: "a", used: 2 }]);

		const used = await countJokersUsed(["a", "b"], "2026-12-13T22:30:00Z", {
			excludeGameId: "g-1",
		});

		const [sql, params] = query.mock.calls[0];
		expect(sql).toContain("joker_player_id = ANY($1)");
		expect(params[0]).toEqual(["a", "b"]);
		expect(params[1].toISOString()).toBe("2026-12-06T23:00:00.000Z");
		expect(params[2].toISOString()).toBe("2026-12-13T23:00:00.000Z");
		expect(params[3]).toBe("g-1");
		expect(used.get("a")).toBe(2);
	});

	it("skips the query without players", async () => {
		expect((await countJokersUsed([], new Date())).size).toBe(0);
		expect(query).not.toHaveBeenCalled();
	});

	it("derives remaining jokers from the weekly limit and never goes negative", async () => {
		query.mockResolvedValueOnce([
			{ joker_player_id: "a", used: 1 },
			{ joker_player_id: "b", used: 3 },
		]);

		const remaining = await remainingJokers(["a", "b", "c"], new Date());

		expect(remaining).toEqual({ a: 1, b: 0, c: 2 });
	});
});
