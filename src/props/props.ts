// Props in `.om` files: the types, the rules a shape can't express (PR-1 to
// PR-6) and how to read a prop at a tick (PR-R). Positions are not here: a
// prop moves as a marcher does, through `props.coordinates` and
// `props.exactPaths`.

import type { ExactPathEntry } from "../exact-path";
import type { FacingKey } from "../facing/facing";
import { checkTrack, eased, keyAt, type TrackProblem } from "../tracks";

/** The id of a rule the `props` field must keep. */
export type PropRule = "PR-1" | "PR-2" | "PR-3" | "PR-4" | "PR-5" | "PR-6";

export interface PropProblem {
	rule: PropRule;
	message: string;
	/** Where in the `props` object */
	path: (string | number)[];
}

/** A point in the prop's own frame: a share of its width (x) and depth (y), -0.5 to 0.5 */
export type PropPoint = readonly [number, number];

/** Straight lines through points: one piece of a prop's footprint */
export interface PropRing {
	points: readonly PropPoint[];
	/** True joins the last point to the first */
	closed: boolean;
}

/** The prop's size from `tick` on, reached over `easeTicks` */
export interface PropSizeKey {
	tick: number;
	easeTicks: number;
	widthSteps: number;
	depthSteps: number;
}

/** Whether the prop is drawn from `tick` on */
export interface PropVisibleKey {
	tick: number;
	visible: boolean;
}

export interface Prop {
	id: string;
	label: string;
	fillRgba?: string | undefined;
	underPerformers: boolean;
	rings: readonly PropRing[];
	size: readonly PropSizeKey[];
	facing?: readonly FacingKey[] | undefined;
	visible?: readonly PropVisibleKey[] | undefined;
}

export interface PropCoordinate {
	propId: string;
	pageId: string;
	xSteps: number;
	ySteps: number;
}

export interface PropsData {
	items: readonly Prop[];
	coordinates: readonly PropCoordinate[];
	exactPaths?: readonly ExactPathEntry[] | undefined;
}

/** A prop at one moment (PR-R) */
export interface PropState {
	/** False while a `visible` key hides the prop: draw nothing */
	visible: boolean;
	widthSteps: number;
	depthSteps: number;
	/** Where its front points: 0 front, 90 side 2, anticlockwise seen from above */
	facingDegrees: number;
}

/** Room for the rounding of a writer that divides by the box size (PR-4) */
const POINT_SLACK = 1e-9;

const TRACK_RULES = { ticks: "PR-2", ease: "PR-3" } as const;

function checkRing(
	ring: PropRing,
	path: (string | number)[],
	problems: PropProblem[],
) {
	const least = ring.closed ? 3 : 2;
	if (ring.points.length < least)
		problems.push({
			rule: "PR-4",
			message: `${ring.closed ? "a closed" : "an open"} ring needs at least ${least} points`,
			path: [...path, "points"],
		});
	ring.points.forEach((point, i) => {
		if (point.some((n) => !(Math.abs(n) <= 0.5 + POINT_SLACK)))
			problems.push({
				rule: "PR-4",
				message: `point [${point.join(", ")}] is outside -0.5 to 0.5`,
				path: [...path, "points", i],
			});
	});
}

/**
 * The problems in a `props` object that its shape alone doesn't catch:
 *
 * - PR-1: prop ids are unique.
 * - PR-2: a track has at least one key (`size` is required; `facing` and
 *   `visible` are left out when empty), and its ticks are whole, 0 or more,
 *   and strictly increase.
 * - PR-3: `easeTicks` is whole, 0 or more, and no longer than the gap to the
 *   key before it (0 on a track's first key).
 * - PR-4: a prop has at least one ring; a ring has at least 3 points when
 *   closed and 2 when open, each within -0.5 to 0.5 (a rounding error over
 *   is let through).
 * - PR-5: every coordinate names a prop in `items`, with at most one per prop
 *   per page.
 * - PR-6: every exact path's `marcherId` names a prop in `items`.
 */
export function checkProps(props: PropsData): PropProblem[] {
	const problems: PropProblem[] = [];
	// the track checks name their rule as a string; both are PropRules here
	const found = problems as TrackProblem[];
	const ids = new Set<string>();
	props.items.forEach((prop, i) => {
		const at = ["items", i];
		if (ids.has(prop.id))
			problems.push({
				rule: "PR-1",
				message: `prop id ${prop.id} is used more than once`,
				path: [...at, "id"],
			});
		ids.add(prop.id);
		if (prop.rings.length === 0)
			problems.push({
				rule: "PR-4",
				message: "a prop needs at least one ring",
				path: [...at, "rings"],
			});
		prop.rings.forEach((ring, r) => {
			checkRing(ring, [...at, "rings", r], problems);
		});
		const tracks = {
			size: prop.size,
			facing: prop.facing,
			visible: prop.visible,
		};
		for (const [name, keys] of Object.entries(tracks)) {
			if (!keys) continue;
			if (keys.length === 0)
				problems.push({
					rule: "PR-2",
					message:
						name === "size"
							? "a prop needs at least one size key"
							: `an empty ${name} track: leave it out instead`,
					path: [...at, name],
				});
			checkTrack(keys, [...at, name], found, TRACK_RULES);
		}
	});
	const placed = new Set<string>();
	props.coordinates.forEach((coordinate, i) => {
		if (!ids.has(coordinate.propId))
			problems.push({
				rule: "PR-5",
				message: `coordinate names prop ${coordinate.propId}, which isn't in items`,
				path: ["coordinates", i, "propId"],
			});
		const key = JSON.stringify([coordinate.propId, coordinate.pageId]);
		if (placed.has(key))
			problems.push({
				rule: "PR-5",
				message: `prop ${coordinate.propId} has more than one coordinate on page ${coordinate.pageId}`,
				path: ["coordinates", i],
			});
		placed.add(key);
	});
	props.exactPaths?.forEach((entry, i) => {
		if (!ids.has(entry.marcherId))
			problems.push({
				rule: "PR-6",
				message: `exact path names prop ${entry.marcherId}, which isn't in items`,
				path: ["exactPaths", i, "marcherId"],
			});
	});
	return problems;
}

/**
 * A prop at `tick` (PR-R; ticks from the start of the show, 480 per beat,
 * fractional allowed): whether it is drawn, its size and its facing.
 *
 * The size and the facing change at an even speed over a key's `easeTicks`,
 * landing on its tick; before a track's first key they are the first key's.
 * The facing is not wrapped: 350 to 370 turns 20 degrees. `visible` switches
 * on its key's tick; without the track, and before its first key, the prop is
 * shown. Pass validated data.
 */
export function propStateAt(prop: Prop, tick: number): PropState {
	const shown = prop.visible?.[keyAt(prop.visible, tick)];
	return {
		visible: shown?.visible ?? true,
		widthSteps: eased(prop.size, tick, (k) => k.widthSteps),
		depthSteps: eased(prop.size, tick, (k) => k.depthSteps),
		facingDegrees: prop.facing?.length
			? eased(prop.facing, tick, (k) => k.degrees)
			: 0,
	};
}
