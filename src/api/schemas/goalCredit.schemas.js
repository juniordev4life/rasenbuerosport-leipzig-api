const playerRef = {
	anyOf: [{ type: "string", minLength: 1 }, { type: "null" }],
};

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
					minProperties: 2,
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
