import { z } from "zod";
import {
	checkPerformerTracks,
	checkTrack,
	type Interpolation,
	type TimedKey,
	type TrackRule,
} from "./tracks";

// The Zod side of tracks. A cue type is a key schema (`trackKeySchema` with
// its value fields) plus how it interpolates; `trackSchema` and
// `performerTracksSchema` add the rules every track keeps, so a new type
// writes none of its own.

/**
 * A track's key: `tick`, `easeTicks` (default 0) and the type's own value
 * fields.
 */
export function trackKeySchema<S extends z.ZodRawShape>(value: S) {
	return z.object({
		tick: z.number().meta({
			type: "integer",
			minimum: 0,
			description:
				"When this key's value is fully in place: whole ticks from the start of the show, 480 per beat (TR-2)",
		}),
		easeTicks: z.number().default(0).meta({
			type: "integer",
			minimum: 0,
			description:
				"How long the change into this key takes, in ticks, ending on `tick`. 0 changes on the tick. No longer than the gap to the key before (TR-3)",
		}),
		...value,
	});
}

const addProblems = (
	ctx: z.RefinementCtx,
	problems: { rule: TrackRule; message: string; path: (string | number)[] }[],
) => {
	for (const problem of problems)
		ctx.addIssue({
			code: "custom",
			message: `${problem.rule}: ${problem.message}`,
			path: problem.path,
			params: { rule: problem.rule },
		});
};

/** One track: keys in tick order, checked by TR-1 to TR-3. */
export function trackSchema<K extends z.ZodType<TimedKey, unknown>>(
	key: K,
	interpolation: Interpolation,
	description: string,
) {
	return z
		.array(key)
		.meta({
			minItems: 1,
			description: `${description} Interpolation: ${interpolation} (see the README's Tracks section)`,
		})
		.superRefine((keys, ctx) => addProblems(ctx, checkTrack(keys)));
}

/**
 * A top-level list of performer tracks: one entry per marcher (TR-4), each
 * with a track (TR-1 to TR-3).
 */
export function performerTracksSchema<K extends z.ZodType<TimedKey, unknown>>(
	key: K,
	interpolation: Interpolation,
	description: string,
) {
	return z
		.array(
			z.object({
				marcherId: z.string().meta({
					description: "The performer: the same ids as coordinates",
				}),
				keys: trackSchema(key, interpolation, description),
			}),
		)
		.superRefine((entries, ctx) =>
			addProblems(ctx, checkPerformerTracks(entries)),
		);
}
