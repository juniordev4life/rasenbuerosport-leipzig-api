import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/api/services/odds.services.js", () => ({
	getOdds: vi.fn(),
}));

import { getOddsController } from "../../../src/api/controllers/odds.controllers.js";
import { getOdds } from "../../../src/api/services/odds.services.js";
import { buildMockReply } from "../../test-utils.js";

describe("getOddsController", () => {
	beforeEach(() => vi.clearAllMocks());

	it("returns the odds in the standard envelope", async () => {
		const odds = { rated: false, mode: null, chance: null, joker: null };
		getOdds.mockResolvedValue(odds);
		const { reply, getStatus, getPayload } = buildMockReply();

		await getOddsController.handler(
			{ body: { home: [], away: ["b"] }, log: { error: vi.fn() } },
			reply,
		);

		expect(getOdds).toHaveBeenCalledWith([], ["b"]);
		expect(getStatus()).toBe(200);
		expect(getPayload()).toMatchObject({ code: 200, data: odds, error: [] });
	});

	it("answers 500 generically when the service fails", async () => {
		getOdds.mockRejectedValue(new Error("db down"));
		const { reply, getStatus, getPayload } = buildMockReply();

		await getOddsController.handler(
			{ body: { home: ["a"], away: ["b"] }, log: { error: vi.fn() } },
			reply,
		);

		expect(getStatus()).toBe(500);
		expect(getPayload().message).toBe("An unexpected error occurred");
	});
});
