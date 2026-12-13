import {
	deleteGameController,
	getGameDetailController,
	patchGameController,
} from "../../../../controllers/gameDetail.controllers.js";
import { requireAgentSecret } from "../../../../middlewares/agentAuth.middlewares.js";
import {
	requireAdmin,
	requireAuth,
} from "../../../../middlewares/auth.middlewares.js";

/** Picks the auth by caller: a joker removal is a user action, the rest is the agent. */
async function requireUserOrAgent(request, reply) {
	return request.body?.joker === null
		? requireAuth(request, reply)
		: requireAgentSecret(request, reply);
}

/**
 * Auth is attached per route here (no plugin-wide hook): GET and DELETE
 * are Firebase-user routes. PATCH has two callers: the office recording agent
 * reporting video status (machine auth via X-Agent-Secret) and a user removing
 * a joker (`joker: null`, Firebase auth).
 *
 * @param {import('fastify').FastifyInstance} fastify
 */
export default async function (fastify) {
	fastify.get("/", {
		schema: getGameDetailController.schema,
		preHandler: [requireAuth],
		handler: getGameDetailController.handler,
	});

	fastify.delete("/", {
		schema: deleteGameController.schema,
		preHandler: [requireAuth, requireAdmin],
		handler: deleteGameController.handler,
	});

	fastify.patch("/", {
		schema: patchGameController.schema,
		preHandler: [requireUserOrAgent],
		handler: patchGameController.handler,
	});
}
