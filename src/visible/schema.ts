import { z } from "zod";
import { performerTracksSchema, trackKeySchema } from "../tracks/schema";
import type { VisibleEntry, VisibleKey } from "./visible";

export const VisibleKeySchema = trackKeySchema({
	visible: z.boolean().meta({
		description: "Whether it is drawn from this key's tick on",
	}),
});

/**
 * Whether each performer is drawn through the show (since schema 0.4.0): a
 * `step` track per performer. A performer without an entry is shown. Rules
 * TR-1 to TR-4 apply; see the README.
 */
export const VisibleListSchema = performerTracksSchema(
	VisibleKeySchema,
	"step",
	"Whether this performer is drawn over time.",
	true,
	"VisibleEntry",
);

type Assert<T extends true> = T;
type _KeyFits = Assert<
	z.output<typeof VisibleKeySchema> extends VisibleKey ? true : false
>;
type _EntryFits = Assert<
	z.output<typeof VisibleListSchema>[number] extends VisibleEntry ? true : false
>;
