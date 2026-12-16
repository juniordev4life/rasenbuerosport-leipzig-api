import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/api/helpers/database.helpers.js", () => ({ queryOne: vi.fn() }));

import { queryOne } from "../../../src/api/helpers/database.helpers.js";
import { assertPlayerOrAdmin } from "../../../src/api/services/gameAccess.services.js";

describe("assertPlayerOrAdmin", () => {
	beforeEach(() => vi.clearAllMocks());

	it("lets a player of the game or an admin through", async () => {
		queryOne.mockResolvedValueOnce({ "?column?": 1 });

		await expect(assertPlayerOrAdmin("g1", "u1")).resolves.toBeUndefined();
		expect(queryOne.mock.calls[0][1]).toEqual(["g1", "u1", "admin"]);
	});

	it("refuses everyone else with a 403", async () => {
		queryOne.mockResolvedValueOnce(null);

		await expect(assertPlayerOrAdmin("g1", "u1")).rejects.toMatchObject({
			statusCode: 403,
			message: "Not allowed",
		});
	});
});
