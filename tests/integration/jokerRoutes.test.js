/**
 * Route-level check of the joker endpoints with the real Fastify validation
 * (Ajv options, response serialisation) and the real route modules. Services
 * are mocked; auth is a programmable stand-in. Routes are registered by hand
 * because @fastify/autoload imports route files outside Vitest's mocks.
 */
import Fastify from "fastify";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getOdds, removeJoker } = vi.hoisted(() => ({
	getOdds: vi.fn(),
	removeJoker: vi.fn(),
}));

vi.mock("../../src/api/services/odds.services.js", () => ({ getOdds }));
vi.mock("../../src/api/services/joker.services.js", () => ({ removeJoker }));
vi.mock("../../src/api/services/gameDetail.services.js", () => ({ getGameById: vi.fn() }));
vi.mock("../../src/api/services/games.services.js", () => ({ deleteGame: vi.fn(), finalizeGame: vi.fn() }));
vi.mock("../../src/api/controllers/recording.controllers.js", () => ({
	updateGameVideoController: {
		handler: vi.fn(async (_req, reply) => reply.status(200).send({ agent: true })),
	},
}));
vi.mock("../../src/api/middlewares/auth.middlewares.js", () => ({
	requireAuth: vi.fn(async (request, reply) => {
		if (request.headers.authorization !== "Bearer ok") {
			return reply.status(401).send({ code: 401 });
		}
		request.user = { id: "u1" };
	}),
	requireAdmin: vi.fn(),
}));
vi.mock("../../src/api/middlewares/agentAuth.middlewares.js", () => ({
	requireAgentSecret: vi.fn(async (request, reply) => {
		if (request.headers["x-agent-secret"] !== "secret") {
			return reply.status(401).send({ code: 401 });
		}
	}),
}));

import gameIdRoute from "../../src/api/routes/v1/games/_gameId/index.js";
import oddsRoute from "../../src/api/routes/v1/games/odds/index.js";

const GAME_ID = "5d3c8f0e-4b0a-4f3e-9d6a-1c2b3a4d5e6f";

async function buildApp() {
	const app = Fastify();
	await app.register(oddsRoute, { prefix: "/api/v1/games/odds" });
	await app.register(gameIdRoute, { prefix: "/api/v1/games/:gameId" });
	return app;
}

const OFFER = {
	rated: true,
	mode: "2v2",
	chance: { home: 0.652, away: 0.348 },
	joker: {
		threshold: 0.4,
		weeklyLimit: 2,
		week: "2026-W50",
		side: "away",
		remaining: { a: 2, b: 1, c: 2, d: 0 },
		preview: { win: 16, loss: -8, winWithJoker: 31, lossWithJoker: -17 },
		internal: "must be stripped",
	},
};

describe("POST /api/v1/games/odds", () => {
	beforeEach(() => vi.clearAllMocks());

	it("serialises the contract shape and strips unknown fields", async () => {
		getOdds.mockResolvedValue(OFFER);
		const app = await buildApp();

		const res = await app.inject({
			method: "POST",
			url: "/api/v1/games/odds",
			headers: { authorization: "Bearer ok" },
			payload: { home: ["a", "b"], away: ["c", "d"] },
		});

		expect(res.statusCode).toBe(200);
		const { data } = res.json();
		expect(data.joker.remaining).toEqual({ a: 2, b: 1, c: 2, d: 0 });
		expect(data.joker.preview).toEqual(OFFER.joker.preview);
		expect(data.joker).not.toHaveProperty("internal");
		expect(data.chance).toEqual({ home: 0.652, away: 0.348 });
	});

	it("serialises an unrated line-up as nulls", async () => {
		getOdds.mockResolvedValue({ rated: false, mode: null, chance: null, joker: null });
		const app = await buildApp();

		const res = await app.inject({
			method: "POST",
			url: "/api/v1/games/odds",
			headers: { authorization: "Bearer ok" },
			payload: { home: [], away: ["c"] },
		});

		expect(res.json().data).toEqual({ rated: false, mode: null, chance: null, joker: null });
	});

	it("requires auth and a valid body", async () => {
		const app = await buildApp();

		const anon = await app.inject({ method: "POST", url: "/api/v1/games/odds", payload: { home: [], away: [] } });
		const dup = await app.inject({
			method: "POST",
			url: "/api/v1/games/odds",
			headers: { authorization: "Bearer ok" },
			payload: { home: ["a", "a"], away: [] },
		});

		expect(anon.statusCode).toBe(401);
		expect(dup.statusCode).toBe(400);
	});
});

describe("PATCH /api/v1/games/:gameId", () => {
	beforeEach(() => vi.clearAllMocks());
	const url = `/api/v1/games/${GAME_ID}`;

	it("removes a joker for a signed-in user, not for the agent secret", async () => {
		removeJoker.mockResolvedValue({ id: GAME_ID, joker_side: null, joker_player_id: null });
		const app = await buildApp();

		const user = await app.inject({ method: "PATCH", url, headers: { authorization: "Bearer ok" }, payload: { joker: null } });
		const agent = await app.inject({ method: "PATCH", url, headers: { "x-agent-secret": "secret" }, payload: { joker: null } });

		expect(user.statusCode).toBe(200);
		expect(removeJoker).toHaveBeenCalledTimes(1);
		expect(agent.statusCode).toBe(401);
	});

	it("keeps the agent video update on the agent secret", async () => {
		const app = await buildApp();

		const agent = await app.inject({ method: "PATCH", url, headers: { "x-agent-secret": "secret" }, payload: { video_status: "ready" } });
		const user = await app.inject({ method: "PATCH", url, headers: { authorization: "Bearer ok" }, payload: { video_status: "ready" } });

		expect(agent.json()).toEqual({ agent: true });
		expect(user.statusCode).toBe(401);
	});

	it("rejects setting a joker through PATCH", async () => {
		const app = await buildApp();

		const res = await app.inject({
			method: "PATCH",
			url,
			headers: { authorization: "Bearer ok", "x-agent-secret": "secret" },
			payload: { joker: { side: "away", player_id: "c" } },
		});

		expect(res.statusCode).toBe(400);
		expect(removeJoker).not.toHaveBeenCalled();
	});
});
