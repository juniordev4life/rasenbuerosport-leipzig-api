import Ajv from "ajv";
import addFormats from "ajv-formats";
import { describe, expect, it } from "vitest";
import {
	createGameSchema,
	patchGameSchema,
} from "../../../src/api/schemas/games.schemas.js";
import { getOddsSchema } from "../../../src/api/schemas/odds.schemas.js";

/** Same options Fastify 5 uses by default. */
const ajv = new Ajv({
	coerceTypes: "array",
	useDefaults: true,
	removeAdditional: true,
	allErrors: false,
	strict: true,
});
addFormats(ajv);

describe("getOddsSchema body", () => {
	const validate = ajv.compile(getOddsSchema.body);

	it("accepts empty sides and up to five ids each", () => {
		expect(validate({ home: [], away: [] })).toBe(true);
		expect(validate({ home: ["a", "b", "c", "d", "e"], away: ["f"] })).toBe(true);
	});

	it.each([
		["more than five ids", { home: ["a", "b", "c", "d", "e", "f"], away: [] }],
		["duplicate ids", { home: ["a", "a"], away: [] }],
		["a missing side", { home: ["a"] }],
		["an empty id", { home: [""], away: [] }],
	])("rejects %s", (_name, body) => {
		expect(validate(body)).toBe(false);
	});
});

describe("createGameSchema joker", () => {
	const validate = ajv.compile(createGameSchema.body);
	const base = {
		mode: "1v1",
		score_home: 0,
		score_away: 1,
		players: [
			{ id: "a", team: "home" },
			{ id: "b", team: "away" },
		],
	};

	it("accepts a joker with side and player_id", () => {
		expect(validate({ ...base, joker: { side: "away", player_id: "b" } })).toBe(true);
	});

	it.each([
		["a bad side", { side: "left", player_id: "b" }],
		["a missing player", { side: "away" }],
		["a null joker", null],
	])("rejects %s", (_name, joker) => {
		expect(validate({ ...base, joker })).toBe(false);
	});
});

describe("patchGameSchema body", () => {
	const validate = ajv.compile(patchGameSchema.body);

	it("accepts the agent's video update", () => {
		expect(validate({ video_status: "ready" })).toBe(true);
	});

	it("accepts joker: null as the removal", () => {
		expect(validate({ joker: null })).toBe(true);
	});

	it.each([
		["setting a joker", { joker: { side: "away", player_id: "b" } }],
		["an empty body", {}],
		["both at once", { joker: null, video_status: "ready" }],
		["a joker string", { joker: "away" }],
	])("rejects %s", (_name, body) => {
		expect(validate(body)).toBe(false);
	});
});
