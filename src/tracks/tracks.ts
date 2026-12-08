// Tracks: a value that changes through the show, as a list of keys in tick
// order. Every cue type in `.om` (a performer's facing, a prop's size, facing
// and visibility, and any added later) is a track, so they share one timing
// rule, one set of rules (TR-1 to TR-4) and one pair of readers (TR-R).
//
// A key is its result: its value is fully in place on its `tick`. Its
// `easeTicks` is how long the change into it takes, ending on the tick.

/** The id of a rule every track keeps. */
export type TrackRule = "TR-1" | "TR-2" | "TR-3" | "TR-4";

/**
 * How a track's value goes from one key to the next.
 *
 * - `linear`: numbers change at an even speed over the next key's
 *   `easeTicks`, landing on its tick.
 * - `step`: the value switches on the next key's tick. During that key's
 *   `easeTicks`, a reader that can show the change (a fade, a horn coming
 *   down) may use the progress {@link steppedAt} gives; one that can't shows
 *   the old value until the tick.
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
 * - TR-3: `easeTicks` is whole, 0 or more, and no longer than the gap to the
 *   key before it (0 on the first key).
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
		if (!tickOk)
			problems.push({
				rule: "TR-2",
				message: `tick ${key.tick} is not a whole number of ticks, 0 or more`,
				path: [i, "tick"],
			});
		else if (before && key.tick <= before.tick)
			problems.push({
				rule: "TR-2",
				message: `tick ${key.tick} is not after the key before it (${before.tick})`,
				path: [i, "tick"],
			});
		const ease = key.easeTicks;
		if (!Number.isInteger(ease) || ease < 0)
			problems.push({
				rule: "TR-3",
				message: `easeTicks ${ease} is not a whole number of ticks, 0 or more`,
				path: [i, "easeTicks"],
			});
		else if (!before && ease > 0)
			problems.push({
				rule: "TR-3",
				message:
					"the first key has nothing to ease from, so its easeTicks must be 0",
				path: [i, "easeTicks"],
			});
		else if (before && tickOk && key.tick > before.tick) {
			const room = key.tick - before.tick;
			if (ease > room)
				problems.push({
					rule: "TR-3",
					message: `easeTicks ${ease} starts before the key before it (${room} ticks away)`,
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

/**
 * A `linear` track's number at `tick` (TR-R; ticks from the start of the
 * show, 480 per beat, fractional allowed): the last key's at or after its
 * tick, and before the next key a change at an even speed over its
 * `easeTicks`, landing on its tick. Before the first key, the first key's.
 * Pass a validated track.
 */
export function linearAt<K extends TimedKey>(
	keys: readonly K[],
	tick: number,
	read: (key: K) => number,
): number {
	const i = Math.max(keyAt(keys, tick), 0);
	const from = read(keys[i] as K);
	const next = keys[i + 1];
	const ease = next?.easeTicks ?? 0;
	if (!next || ease === 0 || tick <= next.tick - ease) return from;
	const share = (tick - (next.tick - ease)) / ease;
	return from + (read(next) - from) * share;
}

/** A `step` track at one moment */
export interface Stepped<K> {
	/** The key in effect: the last at or before the tick (the first before it) */
	key: K;
	/** The key being changed to, while its `easeTicks` run */
	next?: K;
	/** How far through that change, 0 to 1; 0 when nothing is changing */
	progress: number;
}

/**
 * A `step` track at `tick` (TR-R): the key in effect, which switches on each
 * key's tick, and while the next key's `easeTicks` run, that key and how far
 * through the change it is. Pass a validated track.
 */
export function steppedAt<K extends TimedKey>(
	keys: readonly K[],
	tick: number,
): Stepped<K> {
	const i = Math.max(keyAt(keys, tick), 0);
	const key = keys[i] as K;
	const next = keys[i + 1];
	const ease = next?.easeTicks ?? 0;
	if (!next || ease === 0 || tick <= next.tick - ease)
		return { key, progress: 0 };
	return { key, next, progress: (tick - (next.tick - ease)) / ease };
}
