// Props in `.om` files: the types, the rules a shape can't express (PR-1 to
// PR-4) and how to read a prop at a tick (PR-R). Positions are not here: a
// prop moves as a marcher does, through `props.coordinates` and
// `props.exactPaths`. Its size, facing and visibility are tracks, which keep
// the track rules (TR-1 to TR-3) on their own.

import type { ExactPathEntry } from "../exact-path";
import { type FacingKey, facingAt } from "../facing/facing";
import { linearAt, type TimedKey } from "../tracks/tracks";
import { type VisibleKey, visibleAt } from "../visible/visible";

/** The id of a rule the `props` field must keep. */
export type PropRule = "PR-1" | "PR-2" | "PR-3" | "PR-4";

export interface PropProblem {
	rule: PropRule;
	message: string;
	/** Where in the `props` object */
	path: (string | number)[];
}

/** A point in the prop's own frame: a share of its width (x) and depth (y), -0.5 to 0.5 */
export type PropPoint = readonly [number, number];

/**
 * Straight lines through points: one piece of a prop's footprint. Every ring
 * is filled on its own; `closed` only says whether its outline joins the last
 * point back to the first.
 */
export interface PropRing {
	points: readonly PropPoint[];
	closed: boolean;
}

/** The color a prop with no `fillRgba` is drawn in */
export const DEFAULT_PROP_FILL = "rgba(128,128,128,0.6)";

/** The prop's size from `tick` on, reached over `easeTicks` */
export interface PropSizeKey extends TimedKey {
	widthSteps: number;
	depthSteps: number;
}

/** Whether the prop is drawn from `tick` on */
export type PropVisibleKey = VisibleKey;

export interface Prop {
	id: string;
	label: string;
	fillRgba?: string | undefined;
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

/** Room for the rounding of a writer that divides by the box size (PR-2) */
const POINT_SLACK = 1e-9;

function checkRing(
	ring: PropRing,
	path: (string | number)[],
	problems: PropProblem[],
) {
	const least = ring.closed ? 3 : 2;
	if (ring.points.length < least)
		problems.push({
			rule: "PR-2",
			message: `${ring.closed ? "a closed" : "an open"} ring needs at least ${least} points`,
			path: [...path, "points"],
		});
	ring.points.forEach((point, i) => {
		if (point.some((n) => !(Math.abs(n) <= 0.5 + POINT_SLACK)))
			problems.push({
				rule: "PR-2",
				message: `point [${point.join(", ")}] is outside -0.5 to 0.5`,
				path: [...path, "points", i],
			});
	});
}

/** PR-2 for one prop: its rings. Paths are within the prop. */
export function checkProp(prop: Pick<Prop, "rings">): PropProblem[] {
	const problems: PropProblem[] = [];
	if (prop.rings.length === 0)
		problems.push({
			rule: "PR-2",
			message: "a prop needs at least one ring",
			path: ["rings"],
		});
	prop.rings.forEach((ring, r) => {
		checkRing(ring, ["rings", r], problems);
	});
	return problems;
}

/**
 * The problems in a `props` object that its shape alone doesn't catch. Its
 * tracks (`size`, `facing`, `visible`) keep the track rules on their own.
 *
 * - PR-1: prop ids are unique.
 * - PR-2: a prop has at least one ring; a ring has at least 3 points when
 *   closed and 2 when open, each within -0.5 to 0.5 (a rounding error over
 *   is let through).
 * - PR-3: every coordinate names a prop in `items`, with at most one per prop
 *   per page (and, against the show's pages, `checkPropPages`: one on every
 *   page, each naming a page).
 * - PR-4: every exact path's `marcherId` names a prop in `items`.
 */
export function checkProps(props: PropsData): PropProblem[] {
	const problems: PropProblem[] = [];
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
		for (const problem of checkProp(prop))
			problems.push({ ...problem, path: [...at, ...problem.path] });
	});
	const placed = new Set<string>();
	props.coordinates.forEach((coordinate, i) => {
		if (!ids.has(coordinate.propId))
			problems.push({
				rule: "PR-3",
				message: `coordinate names prop ${coordinate.propId}, which isn't in items`,
				path: ["coordinates", i, "propId"],
			});
		const key = JSON.stringify([coordinate.propId, coordinate.pageId]);
		if (placed.has(key))
			problems.push({
				rule: "PR-3",
				message: `prop ${coordinate.propId} has more than one coordinate on page ${coordinate.pageId}`,
				path: ["coordinates", i],
			});
		placed.add(key);
	});
	props.exactPaths?.forEach((entry, i) => {
		if (!ids.has(entry.marcherId))
			problems.push({
				rule: "PR-4",
				message: `exact path names prop ${entry.marcherId}, which isn't in items`,
				path: ["exactPaths", i, "marcherId"],
			});
	});
	return problems;
}

/**
 * PR-3 against the show's pages: every coordinate names a page, and every prop
 * has a coordinate on every page.
 */
export function checkPropPages(
	props: Pick<PropsData, "items" | "coordinates">,
	pageIds: readonly string[],
): PropProblem[] {
	const problems: PropProblem[] = [];
	const pages = new Set(pageIds);
	const placed = new Set<string>();
	props.coordinates.forEach((coordinate, i) => {
		if (!pages.has(coordinate.pageId))
			problems.push({
				rule: "PR-3",
				message: `coordinate names page ${coordinate.pageId}, which isn't in pages`,
				path: ["coordinates", i, "pageId"],
			});
		placed.add(JSON.stringify([coordinate.propId, coordinate.pageId]));
	});
	props.items.forEach((prop, i) => {
		const missing = pageIds.filter(
			(page) => !placed.has(JSON.stringify([prop.id, page])),
		);
		if (missing.length)
			problems.push({
				rule: "PR-3",
				message: `prop ${prop.id} has no coordinate on page${missing.length > 1 ? "s" : ""} ${missing.join(", ")}`,
				path: ["items", i],
			});
	});
	return problems;
}

/**
 * A prop at `tick` (PR-R; ticks from the start of the show, 480 per beat,
 * fractional allowed): whether it is drawn, its size and its facing.
 *
 * `size` and `facing` are `linear` tracks and `visible` a `step` track (see
 * the README's Tracks section). Before its first key a track has its default:
 * facing front and shown, easing into the first key; `size` has no default
 * and holds its first key's value. A prop with no `facing` track faces front,
 * and one with no `visible` track is shown. To fade a prop in or out over a
 * `visible` key's `easeTicks`, read the track with `steppedAt`. Pass
 * validated data.
 */
export function propStateAt(prop: Prop, tick: number): PropState {
	return {
		visible: prop.visible ? visibleAt(prop.visible, tick) : true,
		widthSteps: linearAt(prop.size, tick, (k) => k.widthSteps),
		depthSteps: linearAt(prop.size, tick, (k) => k.depthSteps),
		facingDegrees: prop.facing ? facingAt(prop.facing, tick) : 0,
	};
}
