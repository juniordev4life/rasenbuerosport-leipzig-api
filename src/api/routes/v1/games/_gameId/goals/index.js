import { updateGoalCreditsController } from "../../../../../controllers/goalCredit.controllers.js";
import { requireAuth } from "../../../../../middlewares/auth.middlewares.js";

/** @param {import('fastify').FastifyInstance} fastify */
export default async function (fastify) {
	fastify.addHook("preHandler", requireAuth);

	fastify.patch("/", {
		schema: updateGoalCreditsController.schema,
		handler: updateGoalCreditsController.handler,
	});
}
