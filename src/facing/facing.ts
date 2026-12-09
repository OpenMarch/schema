// Facing in `.om` files: where a performer or prop faces over time, as a
// `linear` track (see `src/tracks`).

import { linearAt, type TimedKey } from "../tracks/tracks";

/**
 * A facing that is fully in place on `tick`, reached by turning at an even
 * speed over the `easeTicks` before it. 0 faces the front, 90 side 2 (the
 * audience's right), 180 the back, 270 or -90 side 1: anticlockwise seen from
 * above. Not wrapped: 350 then 370 turns 20 degrees, and 0 then 360 is a full
 * spin.
 */
export interface FacingKey extends TimedKey {
	degrees: number;
}

/** One performer's facing through the show */
export interface FacingEntry {
	marcherId: string;
	keys: readonly FacingKey[];
}

/**
 * The facing at `tick` (ticks from the start of the show, 480 per beat,
 * fractional allowed), in unwrapped degrees. Before the first key, front (0),
 * turning into the first key over its `easeTicks`. Pass a validated track.
 */
export function facingAt(keys: readonly FacingKey[], tick: number): number {
	return linearAt(keys, tick, (k) => k.degrees, 0);
}
