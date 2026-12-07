// Facing in `.om` files: where a performer or prop faces over time, by tick,
// not by page. The rules a shape can't express (FC-1 to FC-3) and how to read
// a facing at a tick (FC-R).

import { checkTrack, eased, type TrackProblem } from "../tracks";

/** The id of a rule the `facing` field must keep. */
export type FacingRule = "FC-1" | "FC-2" | "FC-3";

export interface FacingProblem {
	rule: FacingRule;
	message: string;
	/** Where in the `facing` list */
	path: (string | number)[];
}

/**
 * A facing that is fully in place on `tick`, reached by turning at an even
 * speed over the `easeTicks` before it. 0 faces the front, 90 side 2 (the
 * audience's right), 180 the back, 270 or -90 side 1: anticlockwise seen from
 * above. Not wrapped: 350 then 370 turns 20 degrees, and 0 then 360 is a full
 * spin.
 */
export interface FacingKey {
	tick: number;
	easeTicks: number;
	degrees: number;
}

/** One performer's facing through the show */
export interface FacingEntry {
	marcherId: string;
	keys: readonly FacingKey[];
}

const RULES = { ticks: "FC-2", ease: "FC-3" } as const;

/**
 * The problems in a `facing` list that its shape alone doesn't catch:
 *
 * - FC-1: at most one entry per marcher, with at least one key.
 * - FC-2: ticks are whole, 0 or more, and strictly increase.
 * - FC-3: `easeTicks` is whole, 0 or more, and no longer than the gap to the
 *   key before it (0 on the first key).
 */
export function checkFacing(entries: readonly FacingEntry[]): FacingProblem[] {
	const problems: FacingProblem[] = [];
	const seen = new Set<string>();
	entries.forEach((entry, i) => {
		if (seen.has(entry.marcherId))
			problems.push({
				rule: "FC-1",
				message: `marcher ${entry.marcherId} has more than one facing entry`,
				path: [i, "marcherId"],
			});
		seen.add(entry.marcherId);
		if (entry.keys.length === 0)
			problems.push({
				rule: "FC-1",
				message: "a facing entry needs at least one key",
				path: [i, "keys"],
			});
		checkTrack(entry.keys, [i, "keys"], problems as TrackProblem[], RULES);
	});
	return problems;
}

/**
 * The facing at `tick` (FC-R; ticks from the start of the show, 480 per beat,
 * fractional allowed), in unwrapped degrees. Before the first key it is the
 * first key's facing. Pass validated keys, at least one.
 */
export function facingAt(keys: readonly FacingKey[], tick: number): number {
	return eased(keys, tick, (k) => k.degrees);
}
