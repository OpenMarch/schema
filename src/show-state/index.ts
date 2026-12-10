// Public API for a show at one moment: `showStateAt`, and the pure maths it
// uses, for a viewer to copy into a UI-thread worklet.
export {
	beatStartsMs,
	beatTimeAtTick,
	blend,
	DEFAULT_BEAT_MS,
	easeShareAt,
	keyIndexAt,
	lastPageEndTick,
	linearTrackAt,
	pageIndexAt,
	placePropPoint,
	STRAIGHT_LINES_IN_TICKS_SINCE,
	steppedTrackAt,
	straightLineAt,
	straightLineByTimeAt,
	straightLinesInTicks,
	tickAtBeatTime,
	timeWalkShare,
	walkShare,
} from "./maths";
export {
	createShowStateReader,
	type ShowState,
	type ShowStateOptions,
	type ShowStatePerformer,
	type ShowStateProp,
	type ShowStateReader,
	type ShowStateRing,
	type ShowStateSource,
	showStateAt,
} from "./showState";
