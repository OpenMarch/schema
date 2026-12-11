import { z } from "zod";
import { performerTracksSchema, trackKeySchema } from "../tracks/schema";
import type { FacingEntry, FacingKey } from "./facing";

export const FacingKeySchema = trackKeySchema({
	degrees: z.number({ error: "must be a finite number" }).meta({
		description:
			"Where the front points: 0 front, 90 side 2 (the audience's right), 180 back, 270 or -90 side 1, anticlockwise seen from above. Not wrapped: 350 then 370 turns 20 degrees",
	}),
});

/**
 * Where each performer faces through the show (since schema 0.4.0): a
 * `linear` track per performer, keyed by tick, so a turn can start and land on
 * any count. A performer without an entry faces the front. Rules TR-1 to TR-4
 * apply; see the README.
 */
export const FacingListSchema = performerTracksSchema(
	FacingKeySchema,
	"linear",
	"Where this performer faces over time.",
	0,
	"FacingEntry",
);

type Assert<T extends true> = T;
type _KeyFits = Assert<
	z.output<typeof FacingKeySchema> extends FacingKey ? true : false
>;
type _EntryFits = Assert<
	z.output<typeof FacingListSchema>[number] extends FacingEntry ? true : false
>;
