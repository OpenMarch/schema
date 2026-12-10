// What a reader draws at one moment of a show (the README's "Drawing a show"),
// worked out once here so every reader (OpenMarch's tests, the phone app, a
// web viewer) gets the same numbers. `fixtures/show-state/` holds the expected
// results for every example show.

import { createExactPathReader, type ExactPathReader } from "../exact-path";
import { TICKS_PER_BEAT } from "../exact-path/exactPath";
import { DEFAULT_PROP_FILL } from "../props/props";
import type { OpenMarchShowData } from "../types";
import {
	beatStartsMs,
	lastPageEndTick,
	linearTrackAt,
	pageIndexAt,
	placePropPoint,
	steppedTrackAt,
	straightLineAt,
} from "./maths";

/** The parts of a read show that `showStateAt` uses */
export type ShowStateSource = Pick<
	OpenMarchShowData,
	| "performers"
	| "pages"
	| "tempoSections"
	| "coordinates"
	| "exactPaths"
	| "props"
	| "facing"
	| "visible"
	| "performerAppearance"
>;

/** A performer at one moment */
export interface ShowStatePerformer {
	/** The performer's `id` */
	id: number;
	/** Steps from the center of the field, toward the audience's right */
	xSteps: number;
	/** Steps from the y-origin, toward the back of the field (y up) */
	ySteps: number;
	/** 0 front, 90 side 2, 180 back, anticlockwise seen from above; not wrapped */
	facingDegrees: number;
	/** False while hidden: draw nothing, or draw it faint */
	visible: boolean;
}

/** One ring of a prop, placed on the field */
export interface ShowStateRing {
	/** In steps, on the axes of `coordinates` (y up) */
	points: [number, number][];
	/** Whether the outline joins the last point back to the first; every ring is filled either way */
	closed: boolean;
}

/** A prop at one moment, placed on the field */
export interface ShowStateProp {
	id: string;
	label: string;
	/** `fillRgba`, or `DEFAULT_PROP_FILL` when it has none */
	fill: string;
	/** False while hidden: draw nothing, or draw it faint */
	visible: boolean;
	/** The prop's center, in steps on the axes of `coordinates` */
	xSteps: number;
	ySteps: number;
	/** Where its front points: 0 front, 90 side 2, anticlockwise seen from above */
	facingDegrees: number;
	widthSteps: number;
	depthSteps: number;
	/** Its rings scaled, turned and moved to its center, in `items` ring order */
	rings: ShowStateRing[];
}

/** A show at one moment: plain numbers, ready to draw */
export interface ShowState {
	/** Ticks from the start of the show, 480 per beat */
	tick: number;
	/** In the show's `performers` order */
	performers: ShowStatePerformer[];
	/** In `props.items` order, drawn under the performers, first at the bottom */
	props: ShowStateProp[];
}

/** Reads one show at many moments: the show is prepared once */
export interface ShowStateReader {
	stateAt(tick: number): ShowState;
}

/** A track as parallel lists, for the pure track readers */
type FlatTrack = { ticks: number[]; eases: number[]; values: number[] };

const flatTrack = <K extends { tick: number; easeTicks: number }>(
	keys: readonly K[] | undefined,
	value: (key: K) => number,
): FlatTrack => ({
	ticks: keys?.map((k) => k.tick) ?? [],
	eases: keys?.map((k) => k.easeTicks) ?? [],
	values: keys?.map(value) ?? [],
});

const linear = (track: FlatTrack, fallback: number, tick: number) =>
	linearTrackAt(
		track.ticks,
		track.eases,
		track.values,
		0,
		track.ticks.length,
		fallback,
		tick,
	);

const stepped = (track: FlatTrack, fallback: number, tick: number) =>
	steppedTrackAt(
		track.ticks,
		track.values,
		0,
		track.ticks.length,
		fallback,
		tick,
	);

/**
 * Each set's spot for one performer or prop, in page order. A page with no
 * coordinate keeps the spot of the page before it (or, before its first
 * coordinate, the first one); with none at all, the center front (0, 0).
 */
function spotsByPage(
	coordinates: ReadonlyMap<string, { xSteps: number; ySteps: number }>,
	pageIds: readonly string[],
): { xs: number[]; ys: number[] } {
	const xs: number[] = [];
	const ys: number[] = [];
	const first = pageIds
		.map((page) => coordinates.get(page))
		.find((c) => c !== undefined);
	let last = first ?? { xSteps: 0, ySteps: 0 };
	for (const page of pageIds) {
		last = coordinates.get(page) ?? last;
		xs.push(last.xSteps);
		ys.push(last.ySteps);
	}
	return { xs, ys };
}

/** Coordinates by owner id, then by page id; the first of two for one page is kept */
function coordinatesByOwner<C extends { pageId: string }>(
	coordinates: readonly C[],
	ownerOf: (c: C) => string,
): Map<string, Map<string, C>> {
	const byOwner = new Map<string, Map<string, C>>();
	for (const coordinate of coordinates) {
		const owner = ownerOf(coordinate);
		let pages = byOwner.get(owner);
		if (!pages) {
			pages = new Map();
			byOwner.set(owner, pages);
		}
		if (!pages.has(coordinate.pageId)) pages.set(coordinate.pageId, coordinate);
	}
	return byOwner;
}

/**
 * Whether the older per-page `performerAppearance` shows a performer on each
 * page (individual for the page, then its section's, then the default; shown
 * when none says). Only for performers without a `visible` track.
 */
function appearanceShown(
	show: ShowStateSource,
	performer: { id: number; section: string },
	pageIds: readonly string[],
): number[] {
	const appearance = show.performerAppearance;
	const id = String(performer.id);
	const section = appearance?.sections?.find(
		(s) => s.section === performer.section,
	);
	const base =
		section?.visible ?? appearance?.defaultAppearance?.visible ?? true;
	return pageIds.map((page) => {
		const own = appearance?.performers?.find(
			(a) => a.marcherId === id && a.pageId === page,
		);
		return (own?.visible ?? base) ? 1 : 0;
	});
}

/**
 * Get a show ready to read at many moments. Pass read data
 * (`readOpenMarchShow`): this checks nothing.
 */
export function createShowStateReader(show: ShowStateSource): ShowStateReader {
	// Pages in `startBeatIndex` order (ties keep the file's order), as every
	// reader takes them
	const pages = show.pages
		.map((page, index) => ({ page, index }))
		.sort(
			(a, b) =>
				a.page.startBeatIndex - b.page.startBeatIndex || a.index - b.index,
		)
		.map((p) => p.page);
	const pageIds = pages.map((p) => p.id);
	const pageStartTicks = pages.map((p) => p.startBeatIndex * TICKS_PER_BEAT);
	const beatMs = beatStartsMs(show.tempoSections);
	// Each page's walk ends where the next one starts; the last one after its duration
	const pageEndTicks = pageStartTicks.map((start, i) => {
		const next = pageStartTicks[i + 1];
		if (next !== undefined) return next;
		return lastPageEndTick(beatMs, start, pages[i]?.duration ?? 0);
	});

	const performerSpots = coordinatesByOwner(
		show.coordinates,
		(c) => c.marcherId,
	);
	const facingById = new Map(show.facing?.map((e) => [e.marcherId, e.keys]));
	const visibleById = new Map(show.visible?.map((e) => [e.marcherId, e.keys]));
	const performers = show.performers.map((performer) => {
		const id = String(performer.id);
		const visibleKeys = visibleById.get(id);
		return {
			id,
			performer,
			...spotsByPage(performerSpots.get(id) ?? new Map(), pageIds),
			facing: flatTrack(facingById.get(id), (k) => k.degrees),
			visible: visibleKeys
				? flatTrack(visibleKeys, (k) => (k.visible ? 1 : 0))
				: undefined,
			shownByPage: visibleKeys
				? undefined
				: appearanceShown(show, performer, pageIds),
		};
	});
	const performerPaths = createExactPathReader({
		pages: show.pages,
		exactPaths: show.exactPaths,
	});

	const propSpots = coordinatesByOwner(
		show.props?.coordinates ?? [],
		(c) => c.propId,
	);
	const props = (show.props?.items ?? []).map((prop) => ({
		prop,
		fill: prop.fillRgba ?? DEFAULT_PROP_FILL,
		...spotsByPage(propSpots.get(prop.id) ?? new Map(), pageIds),
		width: flatTrack(prop.size, (k) => k.widthSteps),
		depth: flatTrack(prop.size, (k) => k.depthSteps),
		facing: flatTrack(prop.facing, (k) => k.degrees),
		visible: flatTrack(prop.visible, (k) => (k.visible ? 1 : 0)),
	}));
	const propPaths: ExactPathReader = createExactPathReader({
		pages: show.pages,
		exactPaths: show.props?.exactPaths,
	});

	const at: number[] = [0, 0];
	/** Where a performer or prop is: its exact path, or a straight line */
	const spotAt = (
		paths: ExactPathReader,
		id: string,
		spots: { xs: number[]; ys: number[] },
		tick: number,
	): [number, number] => {
		const exact = paths.positionAt(id, tick);
		if (exact) return [exact[0], exact[1]];
		straightLineAt(
			pageStartTicks,
			pageEndTicks,
			spots.xs,
			spots.ys,
			0,
			tick,
			at,
		);
		return [at[0] as number, at[1] as number];
	};

	return {
		stateAt(tick) {
			// the page whose per-page appearance applies (the first before it starts)
			const page = Math.max(0, pageIndexAt(pageStartTicks, tick));
			return {
				tick,
				performers: performers.map((p) => {
					const [xSteps, ySteps] = spotAt(performerPaths, p.id, p, tick);
					return {
						id: p.performer.id,
						xSteps,
						ySteps,
						facingDegrees: linear(p.facing, 0, tick),
						visible: p.visible
							? stepped(p.visible, 1, tick) === 1
							: (p.shownByPage?.[page] ?? 1) === 1,
					};
				}),
				props: props.map((p) => {
					const [xSteps, ySteps] = spotAt(propPaths, p.prop.id, p, tick);
					const widthSteps = linear(p.width, Number.NaN, tick);
					const depthSteps = linear(p.depth, Number.NaN, tick);
					const facingDegrees = linear(p.facing, 0, tick);
					const radians = (facingDegrees * Math.PI) / 180;
					const cos = Math.cos(radians);
					const sin = Math.sin(radians);
					const point: number[] = [0, 0];
					return {
						id: p.prop.id,
						label: p.prop.label,
						fill: p.fill,
						visible: stepped(p.visible, 1, tick) === 1,
						xSteps,
						ySteps,
						facingDegrees,
						widthSteps,
						depthSteps,
						rings: p.prop.rings.map((ring) => ({
							points: ring.points.map(([px, py]): [number, number] => {
								placePropPoint(
									px,
									py,
									widthSteps,
									depthSteps,
									cos,
									sin,
									xSteps,
									ySteps,
									point,
									0,
								);
								return [point[0] as number, point[1] as number];
							}),
							closed: ring.closed,
						})),
					};
				}),
			};
		},
	};
}

/**
 * A show at one moment (`tick`, from the start of the show, 480 per beat,
 * fractional allowed), as plain numbers: every performer's spot, facing and
 * visibility, and every prop placed on the field. Hidden performers and props
 * are included with `visible: false`, for a reader to skip or draw faint.
 *
 * - **Where:** a performer or prop follows its exact path where
 *   `createExactPathReader` gives one, and otherwise walks a straight line
 *   from set to set at a steady speed in ticks. Page `p` (pages sorted by
 *   `startBeatIndex`) is the walk into set `p`: from the set before at the
 *   page's start to set `p` where the next page starts. The last page's walk
 *   lasts its `duration`, timed by `tempoSections`. Before the second page it
 *   stands on the first set, and after the last walk on the last set.
 * - **Facing and visible:** the `facing` and `visible` tracks, with their
 *   defaults (front, shown). A performer with no `visible` entry uses the
 *   older per-page `performerAppearance` visibility.
 * - **Props:** size, facing and visibility from the prop's tracks, as
 *   `propStateAt`; each ring scaled by width and depth, turned anticlockwise
 *   seen from above by the facing, and moved to the center.
 *
 * Pass read data (`readOpenMarchShow`): this checks nothing. To read one
 * show at many moments, `createShowStateReader` prepares it once.
 */
export function showStateAt(show: ShowStateSource, tick: number): ShowState {
	return createShowStateReader(show).stateAt(tick);
}
