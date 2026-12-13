/**
 * Weekly joker quota: how many jokers a player has pulled in an ISO week
 * (Monday to Sunday, Europe/Berlin). Pending games count too.
 */

import { JOKER } from "../../constants/joker.constants.js";
import { query } from "../helpers/database.helpers.js";
import { isoWeekKey } from "./elo/leagueEloV2Input.services.js";

const DAY_MS = 86400000;
const berlinParts = new Intl.DateTimeFormat("en-CA", {
	timeZone: "Europe/Berlin",
	year: "numeric",
	month: "2-digit",
	day: "2-digit",
	hour: "2-digit",
	minute: "2-digit",
	second: "2-digit",
	hourCycle: "h23",
});

/** Berlin wall-clock time of an instant, read as if it were UTC. */
function berlinWallMs(instantMs) {
	const get = (type) =>
		Number(
			berlinParts
				.formatToParts(new Date(instantMs))
				.find((p) => p.type === type).value,
		);
	return Date.UTC(
		get("year"),
		get("month") - 1,
		get("day"),
		get("hour"),
		get("minute"),
		get("second"),
	);
}

/** UTC instant of 00:00 Berlin on the given calendar day (given as UTC midnight). */
function berlinMidnightUtc(dayMs) {
	// Midnight is never inside a DST gap (shifts happen at 02:00/03:00), so one correction is exact.
	return dayMs - (berlinWallMs(dayMs) - dayMs);
}

/**
 * ISO week of a timestamp in Berlin time as half-open UTC bounds.
 *
 * @param {string|Date} at
 * @returns {{ week: string, from: Date, to: Date }} `from` inclusive, `to` exclusive
 * @example
 * isoWeekBounds("2026-12-13T22:30:00Z"); // Sunday 23:30 Berlin: week 2026-W50, from 2026-12-06T23:00Z, to 2026-12-13T23:00Z
 */
export function isoWeekBounds(at) {
	const wall = new Date(berlinWallMs(new Date(at).getTime()));
	const day = Date.UTC(
		wall.getUTCFullYear(),
		wall.getUTCMonth(),
		wall.getUTCDate(),
	);
	const monday = day - ((wall.getUTCDay() + 6) % 7) * DAY_MS;
	return {
		week: isoWeekKey(at),
		from: new Date(berlinMidnightUtc(monday)),
		// +7 calendar days, not +168 h: a DST week is an hour longer or shorter.
		to: new Date(berlinMidnightUtc(monday + 7 * DAY_MS)),
	};
}

/**
 * Jokers each player has already pulled in the week of `at`.
 *
 * @param {string[]} playerIds
 * @param {string|Date} at
 * @param {{ excludeGameId?: string }} [options] - Ignore one game (e.g. when re-checking it)
 * @returns {Promise<Map<string, number>>} Only players with at least one joker
 * @example
 * (await countJokersUsed(["uid-a"], new Date())).get("uid-a"); // 1
 */
export async function countJokersUsed(playerIds, at, { excludeGameId } = {}) {
	if (playerIds.length === 0) return new Map();
	const { from, to } = isoWeekBounds(at);
	const rows = await query(
		`SELECT joker_player_id, count(*)::int AS used
		   FROM games
		  WHERE joker_player_id = ANY($1)
		    AND played_at >= $2 AND played_at < $3
		    AND ($4::uuid IS NULL OR id <> $4)
		  GROUP BY joker_player_id`,
		[playerIds, from, to, excludeGameId ?? null],
	);
	return new Map(rows.map((r) => [r.joker_player_id, r.used]));
}

/**
 * Jokers each player may still pull in the week of `at`.
 *
 * @param {string[]} playerIds
 * @param {string|Date} at
 * @param {{ excludeGameId?: string }} [options]
 * @returns {Promise<Record<string, number>>} Player id to remaining jokers, never below 0
 * @example
 * await remainingJokers(["uid-a", "uid-b"], new Date()); // { "uid-a": 1, "uid-b": 2 }
 */
export async function remainingJokers(playerIds, at, options) {
	const used = await countJokersUsed(playerIds, at, options);
	return Object.fromEntries(
		playerIds.map((id) => [
			id,
			Math.max(0, JOKER.weeklyLimit - (used.get(id) ?? 0)),
		]),
	);
}
