import { z } from "zod";
import {
	checkFacing,
	type FacingEntry,
	type FacingKey,
	type FacingRule,
} from "./facing";

export const FacingKeySchema = z.object({
	tick: z.number().meta({
		type: "integer",
		minimum: 0,
		description:
			"When this facing is fully in place: whole ticks from the start of the show, 480 per beat (FC-2)",
	}),
	easeTicks: z.number().default(0).meta({
		type: "integer",
		minimum: 0,
		description:
			"How long the turn takes, in ticks: it runs at an even speed and ends on `tick`. 0 snaps on the tick. No longer than the gap to the key before (FC-3)",
	}),
	degrees: z.number({ error: "must be a finite number" }).meta({
		description:
			"Where the front points: 0 front, 90 side 2 (the audience's right), 180 back, 270 or -90 side 1, anticlockwise seen from above. Not wrapped: 350 then 370 turns 20 degrees",
	}),
});

export const FacingEntrySchema = z.object({
	marcherId: z.string().meta({
		description: "The performer: the same ids as coordinates",
	}),
	keys: z.array(FacingKeySchema).meta({ minItems: 1 }),
});

/**
 * Where each performer faces through the show (since schema 0.4.0), keyed by
 * tick, so a turn can start and land on any count. A performer without an
 * entry faces the front. Rules FC-1 to FC-3 apply; see the README.
 */
export const FacingListSchema = z
	.array(FacingEntrySchema)
	.superRefine((entries, ctx) => {
		for (const problem of checkFacing(entries))
			ctx.addIssue({
				code: "custom",
				message: `${problem.rule}: ${problem.message}`,
				path: problem.path,
				params: { rule: problem.rule satisfies FacingRule },
			});
	});

type Assert<T extends true> = T;
type _KeyFits = Assert<
	z.output<typeof FacingKeySchema> extends FacingKey ? true : false
>;
type _EntryFits = Assert<
	z.output<typeof FacingEntrySchema> extends FacingEntry ? true : false
>;
