// Props in `.om` files: the types, the rules a shape can't express (PR-1 to
// PR-6) and how to read a prop's outline at a tick (PR-R). Positions are not
// here: a prop moves as a marcher does, through `props.coordinates` and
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

export type PropShape =
	| { kind: "rectangle" }
	| { kind: "ellipse" }
	| { kind: "points"; points: readonly PropPoint[]; closed: boolean };

/** The prop's shape and size from `tick` on, reached over `easeTicks` */
export interface PropOutlineKey {
	tick: number;
	easeTicks: number;
	shape: PropShape;
	widthSteps: number;
	depthSteps: number;
	heightSteps: number;
}

/** Whether the prop is drawn from `tick` on */
export interface PropVisibleKey {
	tick: number;
	visible: boolean;
}

export interface Prop {
	id: string;
	label: string;
	kind: "prop" | "equipment";
	surface?: "floor" | "platform" | "obstacle" | undefined;
	fillRgba?: string | undefined;
	outline: readonly PropOutlineKey[];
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

/** A prop's outline at one moment (PR-R) */
export interface PropState {
	/** False while a `visible` key hides the prop: keep its place, draw nothing */
	visible: boolean;
	shape: PropShape;
	widthSteps: number;
	depthSteps: number;
	heightSteps: number;
	/** Where its front points: 0 front, 90 side 2, anticlockwise seen from above */
	facingDegrees: number;
}

/** Room for the rounding of a writer that divides by the box size (PR-4) */
const POINT_SLACK = 1e-9;

function checkShape(
	shape: PropShape,
	path: (string | number)[],
	problems: PropProblem[],
) {
	if (shape.kind !== "points") return;
	const least = shape.closed ? 3 : 2;
	if (shape.points.length < least)
		problems.push({
			rule: "PR-4",
			message: `${shape.closed ? "a closed" : "an open"} shape needs at least ${least} points`,
			path: [...path, "points"],
		});
	shape.points.forEach((point, i) => {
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
 * - PR-2: a track's ticks are whole, 0 or more, and strictly increase.
 * - PR-3: `easeTicks` is whole, 0 or more, and no longer than the gap to the
 *   key before it (0 on a track's first key).
 * - PR-4: a `points` shape has at least 3 points when closed and 2 when open,
 *   each within -0.5 to 0.5 (a rounding error over is let through).
 * - PR-5: every coordinate names a prop in `items`, with at most one per prop
 *   per page.
 * - PR-6: every exact path's `marcherId` names a prop in `items`.
 */
const TRACK_RULES = { ticks: "PR-2", ease: "PR-3" } as const;

export function checkProps(props: PropsData): PropProblem[] {
	const problems: PropProblem[] = [];
	// the track checks name their rule as a string; both are PropRules here
	const found = problems as TrackProblem[];
	const ids = new Set<string>();
	props.items.forEach((prop, i) => {
		if (ids.has(prop.id))
			problems.push({
				rule: "PR-1",
				message: `prop id ${prop.id} is used more than once`,
				path: ["items", i, "id"],
			});
		ids.add(prop.id);
		checkTrack(prop.outline, ["items", i, "outline"], found, TRACK_RULES);
		prop.outline.forEach((key, k) => {
			checkShape(key.shape, ["items", i, "outline", k, "shape"], problems);
		});
		if (prop.facing?.length === 0)
			problems.push({
				rule: "PR-2",
				message: "a facing track needs at least one key: leave it out instead",
				path: ["items", i, "facing"],
			});
		if (prop.facing)
			checkTrack(prop.facing, ["items", i, "facing"], found, TRACK_RULES);
		if (prop.visible)
			checkTrack(prop.visible, ["items", i, "visible"], found, TRACK_RULES);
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
 * A prop's outline at `tick` (PR-R; ticks from the start of the show, 480 per
 * beat, fractional allowed), or `undefined` before its first outline key: the
 * prop isn't on the field yet.
 *
 * Sizes and the turn change at an even speed over a key's `easeTicks`, landing
 * on its tick. The shape switches when a key's ease starts (on its tick when it has none). The facing is not wrapped:
 * 350 to 370 turns 20 degrees. Pass validated data.
 */
export function propStateAt(prop: Prop, tick: number): PropState | undefined {
	const index = keyAt(prop.outline, tick);
	if (index < 0) return undefined;
	const shown = prop.visible?.[keyAt(prop.visible, tick)];
	// the next key's shape takes over as soon as its ease starts
	const next = prop.outline[index + 1];
	const easing = next && tick > next.tick - next.easeTicks;
	const key = easing ? next : (prop.outline[index] as PropOutlineKey);
	return {
		visible: shown?.visible ?? true,
		shape: key.shape,
		widthSteps: eased(prop.outline, tick, (k) => k.widthSteps),
		depthSteps: eased(prop.outline, tick, (k) => k.depthSteps),
		heightSteps: eased(prop.outline, tick, (k) => k.heightSteps),
		facingDegrees: prop.facing?.length
			? eased(prop.facing, tick, (k) => k.degrees)
			: 0,
	};
}
