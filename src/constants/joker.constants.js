/**
 * Underdog joker rules. Change them here only; the app reads the values from
 * the odds endpoint.
 */
export const JOKER = Object.freeze({
	/** A side may pull a joker with at most this win chance. */
	threshold: 0.4,
	/** Extra chance points allowed when saving: ratings can move between kick-off and save. */
	tolerance: 0.05,
	/** Jokers per player and ISO week (Europe/Berlin). */
	weeklyLimit: 2,
	/** The whole match counts this many times. */
	factor: 2,
});

/** The only message a rejected joker produces; details stay in the server log. */
export const JOKER_NOT_ALLOWED = "Joker not allowed";
