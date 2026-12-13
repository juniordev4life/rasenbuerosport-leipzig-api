import { handleErrorResponse } from "../helpers/error.helpers.js";
import { setGeneralResponse } from "../helpers/response.helpers.js";
import { getGameDetailSchema } from "../schemas/gameDetail.schemas.js";
import { patchGameSchema } from "../schemas/games.schemas.js";
import { getGameById } from "../services/gameDetail.services.js";
import { deleteGame } from "../services/games.services.js";
import { removeJoker } from "../services/joker.services.js";
import { updateGameVideoController } from "./recording.controllers.js";

export const getGameDetailController = {
	schema: getGameDetailSchema,
	handler: async (request, reply) => {
		try {
			const game = await getGameById(request.params.gameId);

			if (!game) {
				return setGeneralResponse(
					reply,
					404,
					"Not Found",
					"Game not found",
					null,
				);
			}

			return setGeneralResponse(reply, 200, "Success", "Game retrieved", game);
		} catch (error) {
			return handleErrorResponse(reply, error, request);
		}
	},
};

export const deleteGameController = {
	schema: {
		params: {
			type: "object",
			properties: {
				gameId: { type: "string", format: "uuid" },
			},
			required: ["gameId"],
		},
	},
	handler: async (request, reply) => {
		try {
			await deleteGame(request.params.gameId);
			return setGeneralResponse(reply, 200, "Success", "Game deleted");
		} catch (error) {
			return handleErrorResponse(reply, error, request);
		}
	},
};

/**
 * PATCH /games/:gameId: `joker: null` removes the joker (user), anything else
 * is the recording agent's video update.
 */
export const patchGameController = {
	schema: patchGameSchema,
	handler: async (request, reply) => {
		if (request.body.joker !== null) {
			return updateGameVideoController.handler(request, reply);
		}
		try {
			const game = await removeJoker(request.params.gameId, request.user.id);
			if (!game) {
				return setGeneralResponse(reply, 404, "Not Found", "Game not found");
			}
			return setGeneralResponse(reply, 200, "Success", "Joker removed", game);
		} catch (error) {
			return handleErrorResponse(reply, error, request);
		}
	},
};
