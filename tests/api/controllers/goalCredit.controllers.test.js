import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../src/api/services/goalCredit.services.js", () => ({
	updateGoalCredits: vi.fn(),
}));

import { updateGoalCreditsController } from "../../../src/api/controllers/goalCredit.controllers.js";
import { updateGoalCreditsSchema } from "../../../src/api/schemas/goalCredit.schemas.js";
import { updateGoalCredits } from "../../../src/api/services/goalCredit.services.js";
import { buildMockReply } from "../../test-utils.js";

const GOALS = [{ index: 2, scored_by: "a1", assist_by: null }];

const request = (body = { goals: GOALS }) => ({
	body,
	params: { gameId: "g1" },
	user: { id: "u1" },
	log: { error: vi.fn() },
});

describe("updateGoalCreditsController", () => {
	beforeEach(() => vi.clearAllMocks());

	it("exposes the goal credit schema", () => {
		expect(updateGoalCreditsController.schema).toBe(updateGoalCreditsSchema);
	});

	it("passes game, user and goals to the service and answers 200 with the game", async () => {
		// Arrange
		updateGoalCredits.mockResolvedValue({ id: "g1", detail: true });
		const { reply, getStatus, getPayload } = buildMockReply();

		// Act
		await updateGoalCreditsController.handler(request(), reply);

		// Assert
		expect(updateGoalCredits).toHaveBeenCalledWith("g1", "u1", GOALS);
		expect(getStatus()).toBe(200);
		expect(getPayload().data).toEqual({ id: "g1", detail: true });
	});

	it("answers 404 when the service finds no game", async () => {
		// Arrange
		updateGoalCredits.mockResolvedValue(null);
		const { reply, getStatus, getPayload } = buildMockReply();

		// Act
		await updateGoalCreditsController.handler(request(), reply);

		// Assert
		expect(getStatus()).toBe(404);
		expect(getPayload().data ?? null).toBeNull();
	});

	it.each([
		[403, "Not allowed"],
		[409, "Game is still pending"],
		[422, "Player not on scoring side"],
	])("maps a %i service error to that status with its message", async (statusCode, message) => {
		// Arrange
		updateGoalCredits.mockRejectedValue(Object.assign(new Error(message), { statusCode }));
		const { reply, getStatus, getPayload } = buildMockReply();

		// Act
		await updateGoalCreditsController.handler(request(), reply);

		// Assert
		expect(getStatus()).toBe(statusCode);
		expect(JSON.stringify(getPayload())).toContain(message);
	});

	it("hides the detail of an unexpected error behind a 500", async () => {
		// Arrange
		updateGoalCredits.mockRejectedValue(new Error("connection to db-internal:5432 refused"));
		const { reply, getStatus, getPayload } = buildMockReply();

		// Act
		await updateGoalCreditsController.handler(request(), reply);

		// Assert
		expect(getStatus()).toBe(500);
		expect(JSON.stringify(getPayload())).not.toContain("db-internal");
	});
});
