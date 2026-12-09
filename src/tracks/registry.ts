import { FacingListSchema } from "../facing/schema";
import { VisibleListSchema } from "../visible/schema";

/**
 * Every top-level performer track in `.om`, by field name. Each is optional
 * on the show, and older readers drop the ones they don't know.
 *
 * To add a cue type (a look, equipment, visibility): write its key schema with
 * `trackKeySchema`, its list with `performerTracksSchema` and the right
 * interpolation, and add it here. The show schema and the JSON Schema both
 * take their fields from this list.
 */
export const PERFORMER_TRACKS = {
	facing: FacingListSchema,
	visible: VisibleListSchema,
} as const;

export type PerformerTrackName = keyof typeof PERFORMER_TRACKS;
