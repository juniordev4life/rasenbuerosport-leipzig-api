/**
 * Route-level check of PATCH /games/:gameId/goals with the real Fastify
 * validation (Ajv options) and the real route module. The service is mocked;
 * auth is a programmable stand-in. The route is registered by hand because
 * @fastify/autoload imports route files outside Vitest's mocks.
 */
import Fastify from "fastify";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { updateGoalCredits } = vi.hoisted(() => ({ updateGoalCredits: vi.fn() }));

vi.mock("../../src/api/services/goalCredit.services.js", () => ({ updateGoalCredits }));
vi.mock("../../src/api/middlewares/auth.middlewares.js", () => ({
	requireAuth: vi.fn(async (request, reply) => {
		if (request.headers.authorization !== "Bearer ok") {
			return reply.status(401).send({ code: 401 });
		}
		request.user = { id: "u1" };
	}),
}));

import goalsRoute from "../../src/api/routes/v1/games/_gameId/goals/index.js";

const GAME_ID = "5d3c8f0e-4b0a-4f3e-9d6a-1c2b3a4d5e6f";
const AUTH = { authorization: "Bearer ok" };

async function buildApp() {
	const app = Fastify();
	await app.register(goalsRoute, { prefix: "/api/v1/games/:gameId/goals" });
	return app;
}

describe("PATCH /api/v1/games/:gameId/goals", () => {
	beforeEach(() => vi.clearAllMocks());
	const url = `/api/v1/games/${GAME_ID}/goals`;

	it("passes the validated changes of the signed-in user to the service", async () => {
		updateGoalCredits.mockResolvedValue({ id: GAME_ID });
		const app = await buildApp();

		const res = await app.inject({
			method: "PATCH",
			url,
			headers: AUTH,
			payload: { goals: [{ index: 2, scored_by: "a1", assist_by: null, minute: 9 }] },
		});

		expect(res.statusCode).toBe(200);
		expect(updateGoalCredits).toHaveBeenCalledWith(GAME_ID, "u1", [
			{ index: 2, scored_by: "a1", assist_by: null },
		]);
	});

	it("requires auth", async () => {
		const app = await buildApp();

		const res = await app.inject({ method: "PATCH", url, payload: { goals: [{ index: 0, scored_by: "a1" }] } });

		expect(res.statusCode).toBe(401);
		expect(updateGoalCredits).not.toHaveBeenCalled();
	});

	it.each([
		["a game id that is not a UUID", "/api/v1/games/nope/goals", { goals: [{ index: 0, scored_by: "a1" }] }],
		["a change whose only other field gets stripped", null, { goals: [{ index: 0, minute: 3 }] }],
		["an empty player id", null, { goals: [{ index: 0, scored_by: "" }] }],
	])("rejects %s with a 400", async (_name, path, payload) => {
		const app = await buildApp();

		const res = await app.inject({ method: "PATCH", url: path ?? url, headers: AUTH, payload });

		expect(res.statusCode).toBe(400);
		expect(updateGoalCredits).not.toHaveBeenCalled();
	});
});
