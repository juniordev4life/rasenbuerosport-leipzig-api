import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/api/services/joker.services.js", () => ({
	removeJoker: vi.fn(),
}));
vi.mock("../../../src/api/services/gameDetail.services.js", () => ({
	getGameById: vi.fn(),
}));
vi.mock("../../../src/api/services/games.services.js", () => ({
	deleteGame: vi.fn(),
}));
vi.mock("../../../src/api/controllers/recording.controllers.js", () => ({
	updateGameVideoController: { handler: vi.fn(async () => "agent-handled") },
}));

import { patchGameController } from "../../../src/api/controllers/gameDetail.controllers.js";
import { updateGameVideoController } from "../../../src/api/controllers/recording.controllers.js";
import { removeJoker } from "../../../src/api/services/joker.services.js";
import { buildMockReply } from "../../test-utils.js";

const request = (body) => ({
	body,
	params: { gameId: "g1" },
	user: { id: "u1" },
	log: { error: vi.fn() },
});

describe("patchGameController", () => {
	beforeEach(() => vi.clearAllMocks());

	it("removes the joker for joker: null and returns the game", async () => {
		removeJoker.mockResolvedValue({ id: "g1", joker_side: null });
		const { reply, getStatus, getPayload } = buildMockReply();

		await patchGameController.handler(request({ joker: null }), reply);

		expect(removeJoker).toHaveBeenCalledWith("g1", "u1");
		expect(getStatus()).toBe(200);
		expect(getPayload().data).toEqual({ id: "g1", joker_side: null });
	});

	it("answers 404 for an unknown game", async () => {
		removeJoker.mockResolvedValue(null);
		const { reply, getStatus } = buildMockReply();

		await patchGameController.handler(request({ joker: null }), reply);

		expect(getStatus()).toBe(404);
	});

	it("passes a 403 from the service through", async () => {
		removeJoker.mockRejectedValue(
			Object.assign(new Error("Not allowed"), { statusCode: 403 }),
		);
		const { reply, getStatus } = buildMockReply();

		await patchGameController.handler(request({ joker: null }), reply);

		expect(getStatus()).toBe(403);
	});

	it("leaves the agent's video update to the recording controller", async () => {
		const { reply } = buildMockReply();
		const req = request({ video_status: "ready" });

		await patchGameController.handler(req, reply);

		expect(updateGameVideoController.handler).toHaveBeenCalledWith(req, reply);
		expect(removeJoker).not.toHaveBeenCalled();
	});
});
