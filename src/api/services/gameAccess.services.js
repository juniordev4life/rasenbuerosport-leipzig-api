/**
 * Who may change a saved game: the players of that game and admins.
 */
import { ROLES } from "../../constants/roles.constants.js";
import { queryOne } from "../helpers/database.helpers.js";

/**
 * Throws a 403 unless the user played in the game or is an admin. Does not
 * check that the game exists; callers return their 404 first.
 *
 * @param {string} gameId - The game UUID
 * @param {string} userId - Authenticated user
 * @returns {Promise<void>}
 * @throws {Error} 403 `Not allowed`
 * @example
 * await assertPlayerOrAdmin(gameId, request.user.id);
 */
export async function assertPlayerOrAdmin(gameId, userId) {
	const allowed = await queryOne(
		`SELECT 1 FROM game_players WHERE game_id = $1 AND player_id = $2
		 UNION ALL
		 SELECT 1 FROM profiles WHERE id = $2 AND role = $3`,
		[gameId, userId, ROLES.ADMIN],
	);
	if (!allowed) {
		const err = new Error("Not allowed");
		err.statusCode = 403;
		throw err;
	}
}
