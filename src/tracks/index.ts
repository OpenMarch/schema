// Public API for tracks: the key shape every cue type shares, its rules
// (TR-1 to TR-4) and the readers (TR-R).
export {
	PERFORMER_TRACKS,
	type PerformerTrackName,
} from "./registry";
export {
	performerTracksSchema,
	trackKeySchema,
	trackSchema,
} from "./schema";
export {
	checkPerformerTracks,
	checkTrack,
	type Interpolation,
	keyAt,
	linearAt,
	type Stepped,
	steppedAt,
	type TimedKey,
	type TrackProblem,
	type TrackRule,
} from "./tracks";
