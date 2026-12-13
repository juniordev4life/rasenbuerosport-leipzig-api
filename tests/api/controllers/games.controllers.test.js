import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/api/services/games.services.js", () => ({
	createGame: vi.fn(),
	getUserGames: vi.fn(),
}));

import { createGameController } from "../../../src/api/controllers/games.controllers.js";
import { createGame } from "../../../src/api/services/games.services.js";
import { buildMockReply } from "../../test-utils.js";

const request = () => ({
	body: {
		mode: "1v1",
		score_home: 0,
		score_away: 1,
		players: [],
		joker: { side: "away", player_id: "b" },
	},
	user: { id: "u1" },
	log: { error: vi.fn() },
});

describe("createGameController — joker", () => {
	beforeEach(() => vi.clearAllMocks());

	it("passes the joker through to the service", async () => {
		createGame.mockResolvedValue({ id: "g1", joker_side: "away" });
		const { reply, getStatus } = buildMockReply();

		await createGameController.handler(request(), reply);

		expect(createGame).toHaveBeenCalledWith(
			expect.objectContaining({
				joker: { side: "away", player_id: "b" },
				created_by: "u1",
			}),
		);
		expect(getStatus()).toBe(201);
	});

	it("answers 422 with the exact generic message", async () => {
		createGame.mockRejectedValue(
			Object.assign(new Error("Joker not allowed"), { statusCode: 422 }),
		);
		const { reply, getStatus, getPayload } = buildMockReply();

		await createGameController.handler(request(), reply);

		expect(getStatus()).toBe(422);
		expect(getPayload().message).toBe("Joker not allowed");
	});
});
