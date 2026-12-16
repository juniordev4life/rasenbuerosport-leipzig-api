// `nullable` rather than anyOf [string, null]: with Fastify's coerceTypes an
// anyOf turns "" into null, which would silently clear a credit.
const playerRef = { type: "string", nullable: true, minLength: 1 };

/**
 * PATCH /games/:gameId/goals: scorer and assist per goal. `index` is the
 * position in `score_timeline`; `null` clears a field, a missing field stays.
 */
export const updateGoalCreditsSchema = {
	params: {
		type: "object",
		required: ["gameId"],
		properties: {
			gameId: { type: "string", format: "uuid" },
		},
	},
	body: {
		type: "object",
		required: ["goals"],
		additionalProperties: false,
		properties: {
			goals: {
				type: "array",
				minItems: 1,
				maxItems: 100,
				items: {
					type: "object",
					required: ["index"],
					additionalProperties: false,
					// Not minProperties: it counts keys before removeAdditional strips
					// unknown ones, so { index, minute } would pass as an empty change.
					anyOf: [
						{ required: ["scored_by"], properties: { scored_by: playerRef } },
						{ required: ["assist_by"], properties: { assist_by: playerRef } },
					],
					properties: {
						index: { type: "integer", minimum: 0 },
						scored_by: playerRef,
						assist_by: playerRef,
					},
				},
			},
		},
	},
};
