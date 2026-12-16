import { handleErrorResponse } from "../helpers/error.helpers.js";
import { setGeneralResponse } from "../helpers/response.helpers.js";
import { updateGoalCreditsSchema } from "../schemas/goalCredit.schemas.js";
import { updateGoalCredits } from "../services/goalCredit.services.js";

/**
 * PATCH /games/:gameId/goals: corrects scorer and assist of saved goals.
 * Players of the game and admins only (403 otherwise).
 */
export const updateGoalCreditsController = {
	schema: updateGoalCreditsSchema,
	handler: async (request, reply) => {
		try {
			const game = await updateGoalCredits(
				request.params.gameId,
				request.user.id,
				request.body.goals,
			);
			if (!game) {
				return setGeneralResponse(reply, 404, "Not Found", "Game not found");
			}
			return setGeneralResponse(reply, 200, "Success", "Goals updated", game);
		} catch (error) {
			return handleErrorResponse(reply, error, request);
		}
	},
};
