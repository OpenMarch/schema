// Visibility in `.om` files: whether a performer or prop is drawn, as a
// `step` track (see `src/tracks`). Default: shown.

import { steppedAt, type TimedKey } from "../tracks/tracks";

/** Whether the performer or prop is drawn from `tick` on */
export interface VisibleKey extends TimedKey {
	visible: boolean;
}

/** One performer's visibility through the show */
export interface VisibleEntry {
	marcherId: string;
	keys: readonly VisibleKey[];
}

/**
 * Whether a performer or prop is drawn at `tick`: shown before the first key,
 * and each key's value from its tick on. Pass a validated track.
 */
export function visibleAt(keys: readonly VisibleKey[], tick: number): boolean {
	return steppedAt(keys, tick, (k) => k.visible, true).value;
}
