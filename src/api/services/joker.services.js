/**
 * Underdog joker on a saved game: validation when a game is created and
 * removal as a correction. Setting a joker later is deliberately impossible.
 */

import { logger } from "../../config/logger.config.js";
import { JOKER, JOKER_NOT_ALLOWED } from "../../constants/joker.constants.js";
import { ROLES } from "../../constants/roles.constants.js";
import { queryOne } from "../helpers/database.helpers.js";
import { recomputeLeagueEloSafely } from "./elo/leagueEloV2Persistence.services.js";
import { countJokersUsed } from "./jokerQuota.services.js";
import { chanceWithin, getSideChances } from "./odds.services.js";

function rejectJoker(reason, details) {
	logger.warn({ reason, ...details }, "joker rejected");
	const err = new Error(JOKER_NOT_ALLOWED);
	err.statusCode = 422;
	return err;
}

/**
 * Throws a 422 `Joker not allowed` unless the joker is valid for the game
 * about to be saved: rated line-up, side chance at most threshold + tolerance
 * at today's ratings, the player on that side, and a free joker that week.
 * The client never learns which rule failed; the reason is logged.
 *
 * @param {{ side: "home"|"away", player_id: string }} joker
 * @param {Array<{ id: string, team: "home"|"away" }>} players - Line-up of the game
 * @param {string|Date} playedAt
 * @returns {Promise<void>}
 * @example
 * await assertJokerAllowed({ side: "away", player_id: "uid-c" }, players, new Date());
 */
export async function assertJokerAllowed(joker, players, playedAt) {
	const teamIds = (team) =>
		players.filter((p) => p.team === team).map((p) => p.id);
	const [home, away] = [teamIds("home"), teamIds("away")];
	const odds = await getSideChances(home, away);
	if (!odds.rated) throw rejectJoker("not_rated", { joker });
	const limit = JOKER.threshold + JOKER.tolerance;
	if (!chanceWithin(odds.chance[joker.side], limit)) {
		throw rejectJoker("chance_too_high", { joker, chance: odds.chance });
	}
	if (!(joker.side === "home" ? home : away).includes(joker.player_id)) {
		throw rejectJoker("player_not_on_side", { joker });
	}
	const used = await countJokersUsed([joker.player_id], playedAt);
	if ((used.get(joker.player_id) ?? 0) >= JOKER.weeklyLimit) {
		throw rejectJoker("weekly_limit", { joker });
	}
}

/**
 * Removes the joker of a game (correction) and re-rates everything. Allowed
 * for admins and for players of that game; anyone else gets a 403.
 *
 * @param {string} gameId
 * @param {string} userId - Authenticated user
 * @returns {Promise<object|null>} The updated game row, null when it does not exist
 * @example
 * const game = await removeJoker(gameId, request.user.id);
 * game.joker_side; // null
 */
export async function removeJoker(gameId, userId) {
	const game = await queryOne("SELECT id FROM games WHERE id = $1", [gameId]);
	if (!game) return null;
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
	await queryOne(
		`UPDATE games SET joker_side = NULL, joker_player_id = NULL
		  WHERE id = $1 RETURNING id`,
		[gameId],
	);
	await recomputeLeagueEloSafely({ reason: "joker_removed", gameId });
	// Re-read so the response carries the snapshot the replay just wrote.
	return queryOne("SELECT * FROM games WHERE id = $1", [gameId]);
}
