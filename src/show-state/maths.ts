// The maths of `showStateAt`, as small pure functions over plain numbers and
// arrays: no Zod, no closures, no Maps, no objects built per call. A viewer can
// copy them into a UI-thread worklet (add the "worklet" directive) and check
// its copy against `fixtures/show-state/`.
//
// Ticks count from the start of the show, 480 per beat (`TICKS_PER_BEAT`),
// on the `startBeatIndex` beat scale; fractional ticks are fine. Positions are
// steps on the axes of `coordinates`: x toward the audience's right, y toward
// the back of the field (y up, the opposite of a screen).

/**
 * The last page starting at or before `tick`: its index in `pageStartTicks`
 * (sorted, in ticks), or -1 before the first page.
 */
export function pageIndexAt(
	pageStartTicks: ArrayLike<number>,
	tick: number,
): number {
	let lo = 0;
	let hi = pageStartTicks.length;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if ((pageStartTicks[mid] as number) <= tick) lo = mid + 1;
		else hi = mid;
	}
	return lo - 1;
}

/**
 * How far through a walk from `startTick` to `endTick` the tick is, 0 to 1,
 * at a steady speed in ticks. A walk with no length is done on its first tick.
 */
export function walkShare(
	startTick: number,
	endTick: number,
	tick: number,
): number {
	if (tick <= startTick) return endTick > startTick ? 0 : 1;
	if (tick >= endTick) return 1;
	return (tick - startTick) / (endTick - startTick);
}

/** `from` blended toward `to` by `share` (0 to 1) */
export function blend(from: number, to: number, share: number): number {
	return from + (to - from) * share;
}

/**
 * Where a performer or prop is at `tick` when it walks straight lines between
 * sets, written to `out[0]` (x) and `out[1]` (y). Page `p` (sorted by start)
 * is the walk into set `p`: from set `p − 1` at `pageStartTicks[p]` to set `p`
 * at `pageEndTicks[p]`, at a steady speed in ticks. Before the second page
 * starts it stands on the first set, and after the last page's walk on the
 * last set.
 *
 * `xs` and `ys` hold its spot on each set in page order, from index `from`
 * (so many performers can share flat arrays, `pageCount` values each).
 */
export function straightLineAt(
	pageStartTicks: ArrayLike<number>,
	pageEndTicks: ArrayLike<number>,
	xs: ArrayLike<number>,
	ys: ArrayLike<number>,
	from: number,
	tick: number,
	out: number[],
): void {
	const p = pageIndexAt(pageStartTicks, tick);
	if (p <= 0) {
		out[0] = xs[from] as number;
		out[1] = ys[from] as number;
		return;
	}
	const share = walkShare(
		pageStartTicks[p] as number,
		pageEndTicks[p] as number,
		tick,
	);
	const a = from + p - 1;
	out[0] = blend(xs[a] as number, xs[a + 1] as number, share);
	out[1] = blend(ys[a] as number, ys[a + 1] as number, share);
}

/**
 * Where a performer or prop is at `tick` when it walks straight lines between
 * sets in a file older than 0.4.0 (see `straightLinesInTicks`), written to
 * `out[0]` (x) and `out[1]` (y): the same walks as `straightLineAt`, but at a
 * steady speed in **playback time**, as phones drew them before 0.4.0. Inside
 * a move with a tempo change, the slower counts cover more ground per count.
 * `beatMs` is `beatStartsMs(tempoSections)`. A walk the tempo gives no time
 * to goes at a steady speed in ticks instead.
 */
export function straightLineByTimeAt(
	pageStartTicks: ArrayLike<number>,
	pageEndTicks: ArrayLike<number>,
	beatMs: ArrayLike<number>,
	xs: ArrayLike<number>,
	ys: ArrayLike<number>,
	from: number,
	tick: number,
	out: number[],
): void {
	const p = pageIndexAt(pageStartTicks, tick);
	if (p <= 0) {
		out[0] = xs[from] as number;
		out[1] = ys[from] as number;
		return;
	}
	const share = timeWalkShare(
		beatMs,
		pageStartTicks[p] as number,
		pageEndTicks[p] as number,
		tick,
	);
	const a = from + p - 1;
	out[0] = blend(xs[a] as number, xs[a + 1] as number, share);
	out[1] = blend(ys[a] as number, ys[a + 1] as number, share);
}

/**
 * How far through a walk from `startTick` to `endTick` the tick is, 0 to 1,
 * at a steady speed in playback time (`beatMs` from `beatStartsMs`). A walk
 * the tempo gives no time to goes at a steady speed in ticks
 * (`walkShare`).
 */
export function timeWalkShare(
	beatMs: ArrayLike<number>,
	startTick: number,
	endTick: number,
	tick: number,
): number {
	if (tick <= startTick) return endTick > startTick ? 0 : 1;
	if (tick >= endTick) return 1;
	const from = beatTimeAtTick(beatMs, startTick);
	const to = beatTimeAtTick(beatMs, endTick);
	if (!(to > from)) return walkShare(startTick, endTick, tick);
	const share = (beatTimeAtTick(beatMs, tick) - from) / (to - from);
	return share < 0 ? 0 : share > 1 ? 1 : share;
}

/** The first `omSchemaVersion` whose straight lines go at a steady speed in ticks */
export const STRAIGHT_LINES_IN_TICKS_SINCE = "0.4.0";

/**
 * Whether a file walks its straight lines at a steady speed in ticks
 * (`straightLineAt`, as OpenMarch plays them) rather than in playback time
 * (`straightLineByTimeAt`, as phones drew files before 0.4.0): true from
 * `omSchemaVersion` 0.4.0 on. A version that isn't `major.minor.patch`
 * (with any suffix), or none, counts as older. Work it out once per show.
 */
export function straightLinesInTicks(
	omSchemaVersion: string | undefined,
): boolean {
	const match =
		typeof omSchemaVersion === "string"
			? /^(\d+)\.(\d+)\.(\d+)/.exec(omSchemaVersion.trim())
			: null;
	if (!match) return false;
	const major = Number(match[1]);
	const minor = Number(match[2]);
	return major > 0 || minor >= 4;
}

/**
 * How far through a key's ease `tick` is: 0 until it starts, 1 on the key's
 * tick. An ease of 0 changes on the tick.
 */
export function easeShareAt(
	keyTick: number,
	easeTicks: number,
	tick: number,
): number {
	if (easeTicks <= 0) return tick >= keyTick ? 1 : 0;
	const start = keyTick - easeTicks;
	if (tick <= start) return 0;
	if (tick >= keyTick) return 1;
	return (tick - start) / easeTicks;
}

/**
 * The last key at or before `tick` in a track's `keyTicks` (increasing), or
 * -1 before the first key.
 */
export function keyIndexAt(keyTicks: ArrayLike<number>, tick: number): number {
	return pageIndexAt(keyTicks, tick);
}

/**
 * A `linear` track's number at `tick`, from its keys as parallel lists (the
 * same as `linearAt`). Keys `from` to `from + count - 1` of the lists are the
 * track, so many tracks can share flat arrays. `fallback` is the type's
 * default before the first key, easing into it; NaN for a type with no
 * default (a prop's size), which holds the first key's value instead. A track
 * with no keys gives `fallback`.
 */
export function linearTrackAt(
	keyTicks: ArrayLike<number>,
	easeTicks: ArrayLike<number>,
	values: ArrayLike<number>,
	from: number,
	count: number,
	fallback: number,
	tick: number,
): number {
	if (count <= 0) return fallback;
	// the last key at or before the tick
	let lo = from;
	let hi = from + count;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if ((keyTicks[mid] as number) <= tick) lo = mid + 1;
		else hi = mid;
	}
	const i = lo - 1;
	if (i < from) {
		const first = values[from] as number;
		if (Number.isNaN(fallback)) return first;
		const share = easeShareAt(
			keyTicks[from] as number,
			easeTicks[from] as number,
			tick,
		);
		return fallback * (1 - share) + first * share;
	}
	const value = values[i] as number;
	if (i + 1 >= from + count) return value;
	const share = easeShareAt(
		keyTicks[i + 1] as number,
		easeTicks[i + 1] as number,
		tick,
	);
	return value * (1 - share) + (values[i + 1] as number) * share;
}

/**
 * A `step` track's value at `tick` (the value `steppedAt` gives), from its
 * keys as parallel lists, `from` to `from + count - 1`: each key's value from
 * its tick on, and `fallback` before the first key or with no keys. Values are
 * numbers, so a visibility track is 1 (shown) and 0 (hidden).
 */
export function steppedTrackAt(
	keyTicks: ArrayLike<number>,
	values: ArrayLike<number>,
	from: number,
	count: number,
	fallback: number,
	tick: number,
): number {
	let lo = from;
	let hi = from + count;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if ((keyTicks[mid] as number) <= tick) lo = mid + 1;
		else hi = mid;
	}
	return lo - 1 < from ? fallback : (values[lo - 1] as number);
}

/**
 * One point of a prop's ring placed on the field, written to `out[at]` and
 * `out[at + 1]`: the point `(px, py)` in the prop's own frame (a share of its
 * width and depth, -0.5 to 0.5) scaled by `widthSteps` and `depthSteps`,
 * turned anticlockwise seen from above by the facing whose cosine and sine
 * are `cos` and `sin`, and moved to the centre `(cx, cy)`. With y up the
 * field, `(x, y)` turns to `(x cos − y sin, x sin + y cos)`; work the cosine
 * and sine out once per prop.
 */
export function placePropPoint(
	px: number,
	py: number,
	widthSteps: number,
	depthSteps: number,
	cos: number,
	sin: number,
	cx: number,
	cy: number,
	out: number[],
	at: number,
): void {
	const x = px * widthSteps;
	const y = py * depthSteps;
	out[at] = cx + x * cos - y * sin;
	out[at + 1] = cy + x * sin + y * cos;
}

/** A beat's length when the tempo gives none: 120 bpm */
export const DEFAULT_BEAT_MS = 500;

/**
 * When each beat starts, in ms from the first counted beat, as playback
 * times them: entry `b` is beat `b`'s start, and the last entry is the end of
 * the last beat. Beat 0 is the first set and has no length. Some files list
 * it as a tempo-0 beat (as the README asks), others leave it out (OpenMarch's
 * own `.om` export), so only beats with a positive tempo are timed, and they
 * are beats 1, 2, …. Build this once per show.
 */
export function beatStartsMs(
	tempoSections: readonly { tempo: number; numberOfBeats: number }[],
): number[] {
	const beats = [0, 0];
	for (const section of tempoSections) {
		if (!(section.tempo > 0)) continue;
		const ms = 60000 / section.tempo;
		for (let i = 0; i < section.numberOfBeats; i++)
			beats.push((beats[beats.length - 1] as number) + ms);
	}
	return beats;
}

/** The last beat's length in ms, which beats past the end keep */
function lastBeatMs(beatMs: ArrayLike<number>): number {
	const n = beatMs.length;
	const length =
		n >= 2 ? (beatMs[n - 1] as number) - (beatMs[n - 2] as number) : 0;
	return length > 0 ? length : DEFAULT_BEAT_MS;
}

/** The playback time (ms from the first counted beat) of `tick` */
export function beatTimeAtTick(
	beatMs: ArrayLike<number>,
	tick: number,
): number {
	const beats = beatMs.length - 1;
	const beat = tick / 480;
	if (beat >= beats)
		return (beatMs[beats] as number) + (beat - beats) * lastBeatMs(beatMs);
	if (beat <= 0) return 0;
	const b = Math.floor(beat);
	const start = beatMs[b] as number;
	return start + (beat - b) * ((beatMs[b + 1] as number) - start);
}

/** The tick at playback time `ms` (ms from the first counted beat); a beat with no length is skipped */
export function tickAtBeatTime(beatMs: ArrayLike<number>, ms: number): number {
	const beats = beatMs.length - 1;
	const end = beatMs[beats] as number;
	if (ms >= end) return 480 * (beats + (ms - end) / lastBeatMs(beatMs));
	// the last beat starting at or before `ms`
	let lo = 0;
	let hi = beats;
	while (hi - lo > 1) {
		const mid = (lo + hi) >> 1;
		if ((beatMs[mid] as number) <= ms) lo = mid;
		else hi = mid;
	}
	const start = beatMs[lo] as number;
	const length = (beatMs[lo + 1] as number) - start;
	return 480 * (lo + (length > 0 ? (ms - start) / length : 1));
}

/**
 * Where the last page's walk ends, in ticks: its `duration` (seconds) of
 * playback after its start, beat by beat. Every other page's walk ends where
 * the next page starts. A last page with no duration ends where it starts.
 *
 * The same in every file version: nothing in a file says in how many counts
 * OpenMarch walks the last set. OpenMarch writes the last page's `duration`
 * to the end of the music, so a mover on the last page without an exact path
 * walks until the music ends, while its exact paths end where OpenMarch's
 * last move does.
 */
export function lastPageEndTick(
	beatMs: ArrayLike<number>,
	startTick: number,
	durationSeconds: number,
): number {
	if (!(durationSeconds > 0)) return startTick;
	const end = tickAtBeatTime(
		beatMs,
		beatTimeAtTick(beatMs, startTick) + durationSeconds * 1000,
	);
	return end > startTick ? end : startTick;
}
