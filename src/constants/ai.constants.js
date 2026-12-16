/**
 * The Claude model every AI feature uses, and the three request presets.
 *
 * Claude Sonnet 5.5 thinks adaptively unless told otherwise, so every call
 * spreads one preset instead of passing `model` alone:
 *  - AI_FAST: thinking off — short structured answers where latency matters
 *    (live voice commands, the profile bio). Sonnet 5.5 rejects
 *    `{ type: "disabled" }` with a 400; `between_tools` is its way to turn
 *    thinking off (no other thinking field, effort `high` or below).
 *  - AI_LIGHT: adaptive thinking at low effort — short texts (prediction,
 *    weekly recap, match of the week, season summary).
 *  - AI_THOROUGH: adaptive thinking at medium effort — match reports,
 *    talk-show scripts, screenshot extraction.
 *
 * Every preset sets `fallbacks: "default"`: when Sonnet 5.5 declines a
 * request, the API retries it on a fallback model chosen by the refusal
 * category instead of returning `stop_reason: "refusal"`. It needs the
 * beta header the client sends (`src/config/anthropic.config.js`).
 *
 * Sonnet 5.5 rejects temperature/top_p/top_k, assistant prefills and a
 * forced `tool_choice`, and a response may start with a thinking block:
 * read the answer with `firstTextOf()` from ai.helpers.js, never
 * `content[0].text`. Size `max_tokens` with room for thinking.
 */

/** Model id of every Claude call. */
export const CLAUDE_MODEL = "claude-sonnet-5-5";

/** Thinking off, for fast short answers. */
export const AI_FAST = Object.freeze({
	model: CLAUDE_MODEL,
	thinking: { type: "between_tools" },
	fallbacks: "default",
});

/** Adaptive thinking at low effort, for short texts. */
export const AI_LIGHT = Object.freeze({
	model: CLAUDE_MODEL,
	thinking: { type: "adaptive" },
	output_config: { effort: "low" },
	fallbacks: "default",
});

/** Adaptive thinking at medium effort, for long texts and image extraction. */
export const AI_THOROUGH = Object.freeze({
	model: CLAUDE_MODEL,
	thinking: { type: "adaptive" },
	output_config: { effort: "medium" },
	fallbacks: "default",
});
