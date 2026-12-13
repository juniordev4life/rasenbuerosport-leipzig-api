import { handleErrorResponse } from "../helpers/error.helpers.js";
import { setGeneralResponse } from "../helpers/response.helpers.js";
import { getOddsSchema } from "../schemas/odds.schemas.js";
import { getOdds } from "../services/odds.services.js";

export const getOddsController = {
	schema: getOddsSchema,
	handler: async (request, reply) => {
		try {
			const { home, away } = request.body;
			const data = await getOdds(home, away);
			return setGeneralResponse(reply, 200, "Success", "Odds computed", data);
		} catch (error) {
			return handleErrorResponse(reply, error, request);
		}
	},
};
