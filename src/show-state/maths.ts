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

/** How early OTM moves on to the next walk, in ms (its `TIMESTAMP_EPSILON`) */
export const PAGE_SWITCH_EARLY_MS = 1;

/**
 * OTM's page clock, which times straight lines in a file older than 0.4.0
 * (`straightLineByTimeAt`): entry `p` is when the walk into set `p + 1`
 * starts, in ms of playback, which is where the walk into set `p` ends.
 * `durationsSeconds` are the pages' `duration`s, pages sorted by start.
 * Page 1's walk starts at 0 ms (the first counted beat), each walk lasts its
 * page's `duration`, and the first page's `duration` is not used, as OTM's
 * `getPageTimestamps` does it. Build this once per show.
 */
export function pageTimesMs(durationsSeconds: ArrayLike<number>): number[] {
	if (durationsSeconds.length === 0) return [];
	const out = [0];
	let seconds = 0;
	for (let p = 1; p < durationsSeconds.length; p++) {
		const end = seconds + (durationsSeconds[p] as number);
		out.push(end * 1000);
		seconds = end;
	}
	return out;
}

/**
 * The walk OTM draws at playback time `ms`: an index into `pageTimesMs`,
 * where entry `p` is the walk from set `p` to set `p + 1`. OTM moves on to
 * the next walk `PAGE_SWITCH_EARLY_MS` before it starts (standing on its
 * first set), and when several start together (pages with no duration) it
 * goes on to the last of them at their start. The same binary search as
 * OTM's `determineCurrentPosition`, kept as it is.
 */
export function pageAtTimeMs(pageMs: ArrayLike<number>, ms: number): number {
	const n = pageMs.length;
	if (n === 0) return 0;
	const t = Number.isFinite(ms) ? ms : 0;
	let low = 0;
	let high = n - 1;
	while (low <= high) {
		const mid = Math.floor((low + high) / 2);
		if (t < (pageMs[mid] as number)) high = mid - 1;
		else if (
			mid < n - 1 &&
			t >= (pageMs[mid + 1] as number) - PAGE_SWITCH_EARLY_MS
		)
			low = mid + 1;
		else return mid;
	}
	return Math.max(0, Math.min(low, n - 1));
}

/**
 * Where a performer or prop is at `tick` when it walks straight lines between
 * sets in a file older than 0.4.0 (see `straightLinesInTicks`), written to
 * `out[0]` (x) and `out[1]` (y), by the phones' (OTM's) own timing for these
 * files:
 *
 * - The tick is put on the music clock, `beatTimeAtTick(beatMs, tick)` with
 *   `beatMs` from `beatStartsMs(tempoSections)`: where OTM stands when stepped
 *   to that count.
 * - The walk and how far along it is come from that time and the page
 *   `duration`s (`pageTimesMs`), at a steady speed in playback time, not from
 *   the tick's page. When the durations add up to the tempo (as OpenMarch
 *   writes them), each walk runs from its page's start to the next page's
 *   start, and inside a move with a tempo change the slower counts cover more
 *   ground. When they don't, the walks follow the durations: a performer may
 *   still be walking into a set after the tick of its page has passed.
 * - After the last walk, on the last set.
 *
 * With durations that add up to the tempo this is what a phone draws at every
 * tick. With durations that don't, a phone stepped to a page's first count
 * with Next page jumps to that page's start on the durations' clock and
 * stands on the set before, while this follows the music clock there.
 *
 * `xs` and `ys` hold its spot on each set in page order, from index `from`.
 */
export function straightLineByTimeAt(
	pageMs: ArrayLike<number>,
	beatMs: ArrayLike<number>,
	xs: ArrayLike<number>,
	ys: ArrayLike<number>,
	from: number,
	tick: number,
	out: number[],
): void {
	const ms = beatTimeAtTick(beatMs, tick);
	const p = pageAtTimeMs(pageMs, ms);
	if (p >= pageMs.length - 1) {
		out[0] = xs[from + p] as number;
		out[1] = ys[from + p] as number;
		return;
	}
	const start = pageMs[p] as number;
	const span = (pageMs[p + 1] as number) - start;
	const raw = span > 0 ? (ms - start) / span : 0;
	const share = Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : 0;
	const a = from + p;
	out[0] = blend(xs[a] as number, xs[a + 1] as number, share);
	out[1] = blend(ys[a] as number, ys[a + 1] as number, share);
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
 * the last beat. Beat 0 is the first set and has no length. Older files list
 * it as a tempo-0 beat; OpenMarch's `.om` export leaves it out, as the README
 * now asks. Only beats with a positive tempo are timed, and they are beats
 * 1, 2, …. Build this once per show.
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
 * Where the last page's walk ends, in ticks. With the last page's `counts`
 * (files from 0.4.0 that carry it, as OpenMarch writes them) it is that many
 * counts after its start. Without it, its `duration` (seconds) of playback
 * after its start, beat by beat. Every other page's walk ends where the next
 * page starts. A last page with no counts and no duration ends where it starts.
 *
 * Without `counts`, nothing in a file says in how many counts OpenMarch walks
 * the last set: OpenMarch writes the last page's `duration` to the end of the
 * music, so a mover on the last page without an exact path walks until the
 * music ends, while its exact paths end where OpenMarch's last move does.
 */
export function lastPageEndTick(
	beatMs: ArrayLike<number>,
	startTick: number,
	durationSeconds: number,
	counts?: number,
): number {
	if (counts !== undefined && counts >= 0) return startTick + counts * 480;
	if (!(durationSeconds > 0)) return startTick;
	const end = tickAtBeatTime(
		beatMs,
		beatTimeAtTick(beatMs, startTick) + durationSeconds * 1000,
	);
	return end > startTick ? end : startTick;
}
