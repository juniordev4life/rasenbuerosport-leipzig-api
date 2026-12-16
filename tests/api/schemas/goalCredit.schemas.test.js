import Ajv from "ajv";
import addFormats from "ajv-formats";
import { describe, expect, it } from "vitest";
import { updateGoalCreditsSchema } from "../../../src/api/schemas/goalCredit.schemas.js";

/** Ajv with the options Fastify 5 uses by default (see games.schemas.test.js). */
function buildAjv() {
	const ajv = new Ajv({
		coerceTypes: "array",
		useDefaults: true,
		removeAdditional: true,
		allErrors: false,
		strict: true,
	});
	addFormats(ajv);
	return ajv;
}

describe("updateGoalCreditsSchema", () => {
	const validate = buildAjv().compile(updateGoalCreditsSchema.body);

	it("accepts scorer and assist, and null to clear", () => {
		expect(validate({ goals: [{ index: 0, scored_by: "uid-a", assist_by: null }] })).toBe(true);
	});

	it("rejects a change that names no field", () => {
		expect(validate({ goals: [{ index: 0 }] })).toBe(false);
	});

	it("rejects a change whose only other fields get stripped", () => {
		expect(validate({ goals: [{ index: 0, minute: 3 }] })).toBe(false);
	});

	it("rejects an empty player id instead of turning it into null", () => {
		const body = { goals: [{ index: 0, scored_by: "" }] };
		expect(validate(body)).toBe(false);
		expect(body.goals[0].scored_by).toBe("");
	});

	it("accepts clearing only the assist", () => {
		expect(validate({ goals: [{ index: 0, assist_by: null }] })).toBe(true);
	});

	it("rejects an empty list and a negative index", () => {
		expect(validate({ goals: [] })).toBe(false);
		expect(validate({ goals: [{ index: -1, scored_by: "uid-a" }] })).toBe(false);
	});

	it("strips other fields, so score and minute cannot be changed", () => {
		const body = { goals: [{ index: 0, scored_by: "uid-a", minute: 3, home: 9 }] };
		expect(validate(body)).toBe(true);
		expect(body.goals[0]).toEqual({ index: 0, scored_by: "uid-a" });
	});
});
