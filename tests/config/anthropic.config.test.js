import { describe, expect, it } from "vitest";
import { FALLBACK_BETA, getAnthropicClient } from "../../src/config/anthropic.config.js";
import { AI_FAST, AI_LIGHT, AI_THOROUGH, CLAUDE_MODEL } from "../../src/constants/ai.constants.js";

const PRESETS = { AI_FAST, AI_LIGHT, AI_THOROUGH };

describe("AI presets", () => {
	it.each(Object.entries(PRESETS))("%s targets Sonnet 5.5 with refusal fallbacks", (_, preset) => {
		expect(preset.model).toBe("claude-sonnet-5-5");
		expect(preset.model).toBe(CLAUDE_MODEL);
		expect(preset.fallbacks).toBe("default");
	});

	it("turns thinking off with between_tools, which Sonnet 5.5 accepts", () => {
		// Sonnet 5.5 rejects { type: "disabled" } with a 400, and between_tools
		// takes no other field and no effort above high.
		expect(AI_FAST.thinking).toEqual({ type: "between_tools" });
		expect(AI_FAST.output_config).toBeUndefined();
	});

	it("never uses the disabled thinking mode", () => {
		for (const preset of Object.values(PRESETS)) {
			expect(preset.thinking.type).not.toBe("disabled");
		}
	});
});

describe("getAnthropicClient", () => {
	it("sends the fallback beta header and passes fallbacks through in the body", async () => {
		const client = getAnthropicClient();
		let seen;
		const fakeFetch = async (url, init) => {
			seen = { url: String(url), headers: new Headers(init.headers), body: JSON.parse(init.body) };
			return new Response(
				JSON.stringify({
					id: "msg_1",
					type: "message",
					role: "assistant",
					model: CLAUDE_MODEL,
					content: [{ type: "text", text: "ok" }],
					stop_reason: "end_turn",
					stop_sequence: null,
					usage: { input_tokens: 1, output_tokens: 1 },
				}),
				{ status: 200, headers: { "content-type": "application/json" } },
			);
		};
		await client
			.withOptions({ fetch: fakeFetch, apiKey: "test-key-not-real", maxRetries: 0 })
			.messages.create({ ...AI_FAST, max_tokens: 10, messages: [{ role: "user", content: "hi" }] });

		expect(seen.url).toContain("/v1/messages");
		expect(seen.headers.get("anthropic-beta")).toContain(FALLBACK_BETA);
		expect(seen.body.fallbacks).toBe("default");
		expect(seen.body.thinking).toEqual({ type: "between_tools" });
	});
});
