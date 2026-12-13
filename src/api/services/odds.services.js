/**
 * Win chance before kick-off and the underdog-joker offer. Every number comes
 * from computeMatchV2 (side strength, handicap, repetition, joker doubling),
 * so the odds can never drift from what the engine rates.
 */

import { JOKER } from "../../constants/joker.constants.js";
import { query } from "../helpers/database.helpers.js";
import {
	computeMatchV2,
	LEAGUE_ELO_V2_DEFAULTS,
} from "./elo/leagueEloV2.services.js";
import { emptyStatsV2, pairingKey } from "./elo/leagueEloV2Input.services.js";
import { isoWeekBounds, remainingJokers } from "./jokerQuota.services.js";

const MAX_PER_SIDE = 2;
const round3 = (n) => Math.round(n * 1000) / 1000;
const SIDES = ["home", "away"];

/**
 * Handicap H the engine currently uses for 1v2: the end value of the open
 * season in the stored standings, the start value before any 1v2 game.
 *
 * @returns {Promise<number>}
 * @example
 * await currentHandicap(); // 75.4
 */
export async function currentHandicap() {
	const [row] = await query(
		`SELECT s.payload->>'handicap_end' AS handicap
		   FROM season_elo_standings s
		   JOIN league_seasons l ON l.id = s.season_id
		  WHERE l.ends_at IS NULL
		  LIMIT 1`,
	);
	const value = Number(row?.handicap);
	return Number.isFinite(value) ? value : LEAGUE_ELO_V2_DEFAULTS.handicapStart;
}

/**
 * Current ratings by player id; players without a profile row start at the
 * league start rating.
 *
 * @param {string[]} playerIds
 * @returns {Promise<Map<string, number>>}
 * @example
 * (await loadRatings(["uid-a"])).get("uid-a"); // 1532
 */
export async function loadRatings(playerIds) {
	const rows = await query(
		"SELECT id, current_rating FROM profiles WHERE id = ANY($1)",
		[playerIds],
	);
	const byId = new Map(rows.map((r) => [r.id, r.current_rating]));
	return new Map(
		playerIds.map((id) => [
			id,
			byId.get(id) ?? LEAGUE_ELO_V2_DEFAULTS.startRating,
		]),
	);
}

/** Lineups of a ratable game: 1-2 distinct players per side, nobody on both. */
function isRatable(home, away) {
	const all = new Set([...home, ...away]);
	return (
		home.length > 0 &&
		away.length > 0 &&
		home.length <= MAX_PER_SIDE &&
		away.length <= MAX_PER_SIDE &&
		all.size === home.length + away.length
	);
}

/** Engine run for a hypothetical result on empty stats. */
function simulate({ lineups, ratings, handicap, score, jokerSide, pairing }) {
	const sides = lineups.map((ids) =>
		ids.map((playerId) => ({
			playerId,
			rating: ratings.get(playerId),
			stats: emptyStatsV2(),
		})),
	);
	return computeMatchV2(
		{
			sides,
			score,
			shootoutWinner: null,
			pairingGameNumber: pairing,
			jokerSide,
		},
		handicap,
	);
}

/**
 * Win chance per side at the given ratings.
 *
 * @param {string[]} home
 * @param {string[]} away
 * @param {{ ratings?: Map<string, number>, handicap?: number }} [state] - Loaded when omitted
 * @returns {Promise<{ rated: false } | { rated: true, mode: string, chance: { home: number, away: number } }>}
 * @example
 * await getSideChances(["a"], ["b", "c"]); // { rated: true, mode: "1v2", chance: { home: 0.31, away: 0.69 } }
 */
export async function getSideChances(home, away, state = {}) {
	if (!isRatable(home, away)) return { rated: false };
	const ratings = state.ratings ?? (await loadRatings([...home, ...away]));
	const handicap = state.handicap ?? (await currentHandicap());
	const result = simulate({
		lineups: [home, away],
		ratings,
		handicap,
		score: [1, 0],
		jokerSide: null,
	});
	return {
		rated: true,
		mode: result.mode,
		chance: {
			home: round3(result.sideExpected[0]),
			away: round3(result.sideExpected[1]),
		},
	};
}

/**
 * Whether a side's chance is at most `limit` (compared in thousandths so
 * 0.4 itself is eligible and float noise cannot flip it).
 *
 * @param {number} chance
 * @param {number} limit
 * @returns {boolean}
 * @example
 * chanceWithin(0.4, 0.4); // true
 */
export function chanceWithin(chance, limit) {
	return Math.round(chance * 1000) <= Math.round(limit * 1000);
}

/** This week's n-th game of the exact lineup, as the replay would number it. */
async function pairingNumberThisWeek(home, away, at) {
	const { from } = isoWeekBounds(at);
	const rows = await query(
		`SELECT gp.game_id, gp.player_id, gp.team
		   FROM game_players gp
		   JOIN games g ON g.id = gp.game_id
		  WHERE NOT g.pending AND g.played_at >= $1 AND g.played_at < $2`,
		[from, at],
	);
	const byGame = new Map();
	for (const r of rows) {
		if (!byGame.has(r.game_id)) byGame.set(r.game_id, { home: [], away: [] });
		byGame.get(r.game_id)[r.team].push({ playerId: r.player_id });
	}
	const key = (h, a) => pairingKey({ sides: [h, a] });
	const target = key(
		home.map((playerId) => ({ playerId })),
		away.map((playerId) => ({ playerId })),
	);
	let earlier = 0;
	for (const g of byGame.values()) {
		if (isRatable(g.home, g.away) && key(g.home, g.away) === target) earlier++;
	}
	return earlier + 1;
}

/** Average integer delta per player of one side. */
function averageDelta(result, side) {
	const rows = result.rows.filter((r) => r.side === side);
	return Math.round(rows.reduce((t, r) => t + r.delta, 0) / rows.length);
}

/**
 * Effect of a 1:0 win / 0:1 loss of the joker side, without and with joker.
 *
 * @param {object} args - lineups, ratings, handicap, pairing and the joker side index
 * @returns {{ win: number, loss: number, winWithJoker: number, lossWithJoker: number }}
 * @example
 * jokerPreview({ lineups, ratings, handicap: 75, pairing: 1, side: 1 }); // { win: 16, loss: -8, winWithJoker: 31, lossWithJoker: -17 }
 */
function jokerPreview({ side, ...args }) {
	const win = side === 0 ? [1, 0] : [0, 1];
	const loss = side === 0 ? [0, 1] : [1, 0];
	const avg = (score, jokerSide) =>
		averageDelta(simulate({ ...args, score, jokerSide }), side);
	return {
		win: avg(win, null),
		loss: avg(loss, null),
		winWithJoker: avg(win, side),
		lossWithJoker: avg(loss, side),
	};
}

/**
 * Odds and joker offer for a line-up, as the odds endpoint returns them.
 *
 * @param {string[]} home - Profile ids
 * @param {string[]} away - Profile ids
 * @param {Date} [now]
 * @returns {Promise<object>} `{ rated: false, mode: null, chance: null, joker: null }` or the full offer
 * @example
 * const odds = await getOdds(["a", "b"], ["c", "d"]);
 * odds.joker.side; // "away" when away has at most 40 %
 */
export async function getOdds(home, away, now = new Date()) {
	if (!isRatable(home, away)) {
		return { rated: false, mode: null, chance: null, joker: null };
	}
	const ratings = await loadRatings([...home, ...away]);
	const handicap = await currentHandicap();
	const { mode, chance } = await getSideChances(home, away, {
		ratings,
		handicap,
	});
	const sideIndex = SIDES.findIndex((s) =>
		chanceWithin(chance[s], JOKER.threshold),
	);
	const jokerSide = sideIndex === -1 ? null : SIDES[sideIndex];
	const pairing = jokerSide ? await pairingNumberThisWeek(home, away, now) : 1;
	return {
		rated: true,
		mode,
		chance,
		joker: {
			threshold: JOKER.threshold,
			weeklyLimit: JOKER.weeklyLimit,
			week: isoWeekBounds(now).week,
			side: jokerSide,
			remaining: await remainingJokers([...home, ...away], now),
			preview: jokerSide
				? jokerPreview({
						lineups: [home, away],
						ratings,
						handicap,
						pairing,
						side: sideIndex,
					})
				: null,
		},
	};
}
