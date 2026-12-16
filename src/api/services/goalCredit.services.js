/**
 * Correcting who scored and who assisted after a game was saved.
 *
 * The capture pipeline credits 2v2 goals by controller colour and leaves a
 * goal open when the vision vote is not sure. This is the way to fill those
 * gaps or fix a wrong credit. Only `scored_by` and `assist_by` of goals in
 * regular or extra time change; score, minute and shootout kicks stay as
 * they are.
 */
import { ROLES } from "../../constants/roles.constants.js";
import { queryOne, withTransaction } from "../helpers/database.helpers.js";
import { isGoal } from "../helpers/timeline.helpers.js";
import { recomputeLeagueEloSafely } from "./elo/leagueEloV2Persistence.services.js";
import { getGameById } from "./gameDetail.services.js";
import { invalidateProfileCache } from "./playerProfile/playerProfile.services.js";

const CREDIT_FIELDS = ["scored_by", "assist_by"];

function fail(statusCode, message) {
	const err = new Error(message);
	err.statusCode = statusCode;
	return err;
}

/**
 * Side that scored each goal of a timeline, by array index. Uses `team` when
 * the entry carries it, otherwise the running score: the side whose count
 * went up. Shootout kicks (period "penalty") and non-goal events are left out.
 *
 * @param {object[]} timeline - `games.score_timeline`
 * @returns {Map<number, "home"|"away">} index -> side
 * @example
 * goalSides([{ home: 1, away: 0, period: "regular" }, { home: 1, away: 1, period: "regular" }]);
 * // → Map { 0 => "home", 1 => "away" }
 */
export function goalSides(timeline) {
	const sides = new Map();
	let home = 0;
	let away = 0;
	(timeline ?? []).forEach((entry, index) => {
		if (!isGoal(entry) || entry.period === "penalty") return;
		const side =
			entry.team === "home" || entry.team === "away"
				? entry.team
				: entry.home > home
					? "home"
					: "away";
		sides.set(index, side);
		home = entry.home ?? home;
		away = entry.away ?? away;
	});
	return sides;
}

/**
 * Applies credit changes to a timeline and returns the new timeline. A value
 * of `null` clears the field. The scorer and the assist must be players of
 * the scoring side, and nobody assists their own goal. Throws a 422 for an
 * index that is not a goal or a player who does not fit.
 *
 * @param {object[]} timeline - Current `games.score_timeline`
 * @param {{player_id: string, team: string}[]} players - `game_players` rows
 * @param {{index: number, scored_by?: string|null, assist_by?: string|null}[]} changes
 * @returns {object[]} New timeline (the input is not modified)
 * @example
 * applyGoalCredits(timeline, players, [{ index: 2, scored_by: "uid-a", assist_by: "uid-b" }]);
 */
export function applyGoalCredits(timeline, players, changes) {
	const sides = goalSides(timeline);
	const teamOf = new Map(players.map((p) => [p.player_id, p.team]));
	const next = timeline.map((entry) => ({ ...entry }));
	for (const change of changes) {
		const side = sides.get(change.index);
		if (!side) throw fail(422, "Goal not found");
		const entry = next[change.index];
		for (const field of CREDIT_FIELDS) {
			if (!(field in change)) continue;
			const value = change[field];
			if (value === null) {
				delete entry[field];
				delete entry[`${field}_name`];
				continue;
			}
			if (teamOf.get(value) !== side) {
				throw fail(422, "Player not on scoring side");
			}
			if (entry[field] !== value) delete entry[`${field}_name`];
			entry[field] = value;
		}
		if (entry.assist_by && entry.assist_by === entry.scored_by) {
			throw fail(422, "Scorer cannot assist own goal");
		}
	}
	return next;
}

async function assertMayEdit(gameId, userId) {
	const allowed = await queryOne(
		`SELECT 1 FROM game_players WHERE game_id = $1 AND player_id = $2
		 UNION ALL
		 SELECT 1 FROM profiles WHERE id = $2 AND role = $3`,
		[gameId, userId, ROLES.ADMIN],
	);
	if (!allowed) throw fail(403, "Not allowed");
}

/**
 * Corrects scorer and assist of goals of a saved game, then re-rates (goals
 * and assists feed League-ELO v2) and drops the profile caches of everyone
 * who played. Allowed for players of that game and admins. A pending game
 * has no goals yet and is refused with a 409.
 *
 * @param {string} gameId - The game UUID
 * @param {string} userId - Authenticated user
 * @param {{index: number, scored_by?: string|null, assist_by?: string|null}[]} changes
 * @returns {Promise<object|null>} The game detail, null when the game does not exist
 * @example
 * const game = await updateGoalCredits(gameId, request.user.id, [{ index: 0, scored_by: "uid-a" }]);
 */
export async function updateGoalCredits(gameId, userId, changes) {
	const exists = await queryOne("SELECT id FROM games WHERE id = $1", [gameId]);
	if (!exists) return null;
	await assertMayEdit(gameId, userId);

	await withTransaction(async (client) => {
		const {
			rows: [game],
		} = await client.query(
			"SELECT score_timeline, pending FROM games WHERE id = $1 FOR UPDATE",
			[gameId],
		);
		if (game.pending) throw fail(409, "Game is still pending");
		const { rows: players } = await client.query(
			"SELECT player_id, team FROM game_players WHERE game_id = $1",
			[gameId],
		);
		const timeline = applyGoalCredits(
			game.score_timeline ?? [],
			players,
			changes,
		);
		await client.query("UPDATE games SET score_timeline = $1 WHERE id = $2", [
			JSON.stringify(timeline),
			gameId,
		]);
		await invalidateProfileCache({
			client,
			playerIds: players.map((p) => p.player_id),
		});
	});

	await recomputeLeagueEloSafely({ reason: "goal_credits_updated", gameId });
	return getGameById(gameId);
}
