import Anthropic from "@anthropic-ai/sdk";

/**
 * Beta header for server-side refusal fallbacks (`fallbacks: "default"` in
 * every preset of `src/constants/ai.constants.js`).
 */
export const FALLBACK_BETA = "server-side-fallback-2026-07-01";

let client = null;

/**
 * Returns the Anthropic client singleton
 * @returns {Anthropic}
 */
export function getAnthropicClient() {
	if (!client) {
		client = new Anthropic({
			apiKey: process.env.ANTHROPIC_API_KEY,
			defaultHeaders: { "anthropic-beta": FALLBACK_BETA },
		});
	}
	return client;
}
