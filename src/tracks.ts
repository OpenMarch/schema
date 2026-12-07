// Tracks: lists of keys in tick order, shared by props and facing. A key's
// value is fully in place on its `tick` and is reached at an even speed over
// its `easeTicks`.

export interface TrackProblem {
	rule: string;
	message: string;
	path: (string | number)[];
}

export type TimedKey = { tick: number; easeTicks?: number };

/** PR-2 and PR-3 for one track */
export function checkTrack(
	keys: readonly TimedKey[],
	path: (string | number)[],
	problems: TrackProblem[],
	rules: { ticks: string; ease: string },
) {
	keys.forEach((key, i) => {
		const before = keys[i - 1];
		if (!Number.isInteger(key.tick) || key.tick < 0)
			problems.push({
				rule: rules.ticks,
				message: `tick ${key.tick} is not a whole number of ticks, 0 or more`,
				path: [...path, i, "tick"],
			});
		else if (before && key.tick <= before.tick)
			problems.push({
				rule: rules.ticks,
				message: `tick ${key.tick} is not after the key before it (${before.tick})`,
				path: [...path, i, "tick"],
			});
		const ease = key.easeTicks ?? 0;
		const room = before ? key.tick - before.tick : 0;
		if (!Number.isInteger(ease) || ease < 0)
			problems.push({
				rule: rules.ease,
				message: `easeTicks ${ease} is not a whole number of ticks, 0 or more`,
				path: [...path, i, "easeTicks"],
			});
		else if (ease > room)
			problems.push({
				rule: rules.ease,
				message: before
					? `easeTicks ${ease} starts before the key before it (${room} ticks away)`
					: `the first key has nothing to ease from, so its easeTicks must be 0`,
				path: [...path, i, "easeTicks"],
			});
	});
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
 * A track's numbers at `tick`: the last key's at or after its tick, and before
 * that a change at an even speed over the next key's `easeTicks`, ending on its
 * tick. Before the first key, the first key's.
 */
export function eased<K extends TimedKey>(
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
