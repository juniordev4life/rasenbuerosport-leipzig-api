const lineupSchema = {
	type: "array",
	items: { type: "string", minLength: 1 },
	maxItems: 5,
	uniqueItems: true,
};

const nullable = (schema) => ({ ...schema, type: [schema.type, "null"] });

const chanceSchema = nullable({
	type: "object",
	properties: { home: { type: "number" }, away: { type: "number" } },
});

const jokerOfferSchema = nullable({
	type: "object",
	properties: {
		threshold: { type: "number" },
		weeklyLimit: { type: "integer" },
		week: { type: "string" },
		side: { type: ["string", "null"], enum: ["home", "away", null] },
		remaining: { type: "object", additionalProperties: { type: "integer" } },
		preview: nullable({
			type: "object",
			properties: {
				win: { type: "integer" },
				loss: { type: "integer" },
				winWithJoker: { type: "integer" },
				lossWithJoker: { type: "integer" },
			},
		}),
	},
});

export const getOddsSchema = {
	body: {
		type: "object",
		required: ["home", "away"],
		properties: { home: lineupSchema, away: lineupSchema },
	},
	response: {
		200: {
			type: "object",
			properties: {
				code: { type: "integer" },
				title: { type: "string" },
				message: { type: "string" },
				data: {
					type: "object",
					properties: {
						rated: { type: "boolean" },
						mode: { type: ["string", "null"] },
						chance: chanceSchema,
						joker: jokerOfferSchema,
					},
				},
				error: { type: "array" },
			},
		},
	},
};
