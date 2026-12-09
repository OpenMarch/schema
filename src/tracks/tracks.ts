// Tracks: a value that changes through the show, as a list of keys in tick
// order. Every cue type in `.om` (a performer's facing and visibility, a
// prop's size, facing and visibility, and any added later) is a track, so they
// share one timing rule, one set of rules (TR-1 to TR-4) and one pair of
// readers (TR-R).
//
// A key is its result: its value is fully in place on its `tick`. Its
// `easeTicks` is how long the change into it takes, ending on the tick. Before
// the first key a track has its type's default (front, shown), and the first
// key eases in from that default; a track type with no default (a prop's size)
// has its first key's value instead.

/** The id of a rule every track keeps. */
export type TrackRule = "TR-1" | "TR-2" | "TR-3" | "TR-4";

/**
 * How a track's value goes from one key to the next.
 *
 * - `linear`: numbers change at an even speed over the next key's
 *   `easeTicks`, landing on its tick.
 * - `step`: the value switches on the next key's tick. During that key's
 *   `easeTicks`, a reader that can show the change (a fade, a horn coming
 *   down) may, using the progress {@link steppedAt} gives; one that can't
 *   shows the old value until the tick.
 */
export type Interpolation = "linear" | "step";

export interface TrackProblem {
	rule: TrackRule;
	message: string;
	/** Where in the track (or the list of performer tracks) */
	path: (string | number)[];
}

export interface TimedKey {
	tick: number;
	easeTicks: number;
}

/**
 * The problems in one track:
 *
 * - TR-1: it has at least one key.
 * - TR-2: its ticks are whole, 0 or more, and strictly increase.
 * - TR-3: `easeTicks` is whole, 0 or more, and fits: no longer than the gap
 *   to the key before it, or for the first key, than its tick (an ease never
 *   starts before the show does).
 */
export function checkTrack(keys: readonly TimedKey[]): TrackProblem[] {
	const problems: TrackProblem[] = [];
	if (keys.length === 0)
		problems.push({
			rule: "TR-1",
			message: "a track needs at least one key: leave it out instead",
			path: [],
		});
	keys.forEach((key, i) => {
		const before = keys[i - 1];
		const tickOk = Number.isInteger(key.tick) && key.tick >= 0;
		const ordered = !before || key.tick > before.tick;
		if (!tickOk)
			problems.push({
				rule: "TR-2",
				message: `tick ${key.tick} is not a whole number of ticks, 0 or more`,
				path: [i, "tick"],
			});
		else if (!ordered)
			problems.push({
				rule: "TR-2",
				message: `tick ${key.tick} is not after the key before it (${before?.tick})`,
				path: [i, "tick"],
			});
		const ease = key.easeTicks;
		if (!Number.isInteger(ease) || ease < 0)
			problems.push({
				rule: "TR-3",
				message: `easeTicks ${ease} is not a whole number of ticks, 0 or more`,
				path: [i, "easeTicks"],
			});
		else if (tickOk && ordered) {
			const room = before ? key.tick - before.tick : key.tick;
			if (ease > room)
				problems.push({
					rule: "TR-3",
					message: before
						? `easeTicks ${ease} starts before the key before it (${room} ticks away)`
						: `easeTicks ${ease} starts before the show does (the key is on tick ${key.tick})`,
					path: [i, "easeTicks"],
				});
		}
	});
	return problems;
}

/**
 * TR-4 for a list of performer tracks: at most one entry per marcher. Each
 * entry's track is checked on its own (TR-1 to TR-3).
 */
export function checkPerformerTracks(
	entries: readonly { marcherId: string }[],
): TrackProblem[] {
	const problems: TrackProblem[] = [];
	const seen = new Set<string>();
	entries.forEach((entry, i) => {
		if (seen.has(entry.marcherId))
			problems.push({
				rule: "TR-4",
				message: `marcher ${entry.marcherId} has more than one entry`,
				path: [i, "marcherId"],
			});
		seen.add(entry.marcherId);
	});
	return problems;
}

/** The last key at or before `tick`, or -1 */
export function keyAt(keys: readonly TimedKey[], tick: number): number {
	let lo = 0;
	let hi = keys.length;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if ((keys[mid] as TimedKey).tick <= tick) lo = mid + 1;
		else hi = mid;
	}
	return lo - 1;
}

/** How far through a key's ease `tick` is: 0 before it starts, 1 on the key's tick */
function easeShare(key: TimedKey, tick: number): number {
	if (key.easeTicks === 0) return tick >= key.tick ? 1 : 0;
	const start = key.tick - key.easeTicks;
	if (tick <= start) return 0;
	if (tick >= key.tick) return 1;
	return (tick - start) / key.easeTicks;
}

const blend = (from: number, to: number, share: number) =>
	from * (1 - share) + to * share;

/**
 * A `linear` track's number at `tick` (TR-R; ticks from the start of the
 * show, 480 per beat, fractional allowed). On and after a key's tick, that
 * key's value; before the next key, a change at an even speed over its
 * `easeTicks`, landing on its tick. Before the first key, `fallback` (the
 * type's default), easing into the first key over its `easeTicks`; a type
 * with no default passes none and gets the first key's value. Pass a
 * validated track.
 */
export function linearAt<K extends TimedKey>(
	keys: readonly K[],
	tick: number,
	read: (key: K) => number,
	fallback?: number,
): number {
	const i = keyAt(keys, tick);
	const next = keys[i + 1];
	if (i < 0) {
		const first = keys[0] as K;
		if (fallback === undefined) return read(first);
		return blend(fallback, read(first), easeShare(first, tick));
	}
	const from = read(keys[i] as K);
	if (!next) return from;
	return blend(from, read(next), easeShare(next, tick));
}

/** A `step` track at one moment */
export interface Stepped<V> {
	/** The value in effect: the last key's at or before the tick, or the default before the first */
	value: V;
	/** The value being changed to, while the next key's `easeTicks` run */
	next?: V;
	/** How far through that change, 0 to 1; 0 when nothing is changing */
	progress: number;
}

/**
 * A `step` track at `tick` (TR-R): the value in effect, which switches on
 * each key's tick, and while the next key's `easeTicks` run, its value and how
 * far through the change it is. Before the first key, `fallback` (the type's
 * default). Pass a validated track.
 */
export function steppedAt<K extends TimedKey, V>(
	keys: readonly K[],
	tick: number,
	read: (key: K) => V,
	fallback: V,
): Stepped<V> {
	const i = keyAt(keys, tick);
	const value = i < 0 ? fallback : read(keys[i] as K);
	const next = keys[i + 1];
	if (!next || next.easeTicks === 0 || tick <= next.tick - next.easeTicks)
		return { value, progress: 0 };
	return { value, next: read(next), progress: easeShare(next, tick) };
}
