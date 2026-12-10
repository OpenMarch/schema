// Reading a show leniently: a prop, a track, a performer's track entry or a
// performer's exact paths that break a rule are skipped, and the rest of the
// show is read. Only the optional parts added since 0.3.0 (`exactPaths`,
// `props` and the performer tracks) are skipped this way; everything else
// still refuses the whole show when it breaks a rule, as before. (A reader
// that doesn't know `exactPaths`, such as the phone app before 0.5.0, drops
// the field and opens the show, so refusing it would lock out a file an older
// reader opens.)
//
// Writers check their output strictly instead (`validateOpenMarchData`), so a
// writer's mistake is still caught before the file leaves it.

import type { z } from "zod";
import { ExactPathEntrySchema, ExactPathListSchema } from "./exact-path/schema";
import { checkProp } from "./props/props";
import { PropCoordinateSchema, PropSchema } from "./props/schema";
import { PropColorSchema } from "./rgba";
import { safeParseShow } from "./show-checks";
import { PERFORMER_TRACKS } from "./tracks/registry";
import type { OpenMarchShowData } from "./types";

/** A part of the file a reader skipped because it broke a rule */
export interface SkippedPart {
	/** Where it was in the file, such as `["props", "items", 2]` */
	path: (string | number)[];
	/** Why, with the rule's id where there is one */
	message: string;
	/** The prop's id, or the performer's for a performer track entry */
	id?: string;
	/** The prop's label, so a reader can tell the user which prop is missing */
	label?: string;
}

export type ReadResult =
	| { success: true; data: OpenMarchShowData; skipped: SkippedPart[] }
	| { success: false; error: z.ZodError; skipped: SkippedPart[] };

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json =>
	typeof v === "object" && v !== null && !Array.isArray(v);

const why = (error: z.ZodError) =>
	error.issues
		.map((i) =>
			i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message,
		)
		.join("; ");

/** The optional parts of a prop a reader drops on their own, keeping the prop */
const OPTIONAL_PROP_PARTS = ["facing", "visible", "fillRgba"] as const;

/** A prop's id and label from raw data, where they are strings */
const nameOf = (raw: Json) => ({
	...(typeof raw.id === "string" && { id: raw.id }),
	...(typeof raw.label === "string" && { label: raw.label }),
});

function skipBrokenProps(
	props: unknown,
	pageIds: ReadonlySet<string> | undefined,
	skipped: SkippedPart[],
): Json | undefined {
	if (
		!isObject(props) ||
		!Array.isArray(props.items) ||
		!Array.isArray(props.coordinates)
	) {
		skipped.push({
			path: ["props"],
			message: "props needs `items` and `coordinates` lists",
		});
		return undefined;
	}
	/** Props kept so far, by id, with where they were */
	const kept = new Map<string, { item: Json; index: number }>();
	/** Ids of props this reader skipped: their coordinates and paths go silently */
	const dropped = new Set<string>();
	props.items.forEach((raw, i) => {
		const at = ["props", "items", i];
		if (!isObject(raw)) {
			skipped.push({ path: at, message: "a prop must be an object" });
			return;
		}
		const name = nameOf(raw);
		const item: Json = { ...raw };
		for (const part of OPTIONAL_PROP_PARTS) {
			if (!(part in item)) continue;
			const schema =
				part === "fillRgba" ? PropColorSchema : PropSchema.shape[part];
			const ok = schema.safeParse(item[part]);
			if (!ok.success) {
				skipped.push({ path: [...at, part], message: why(ok.error), ...name });
				delete item[part];
			}
		}
		const prop = PropSchema.safeParse(item);
		const problems = prop.success ? checkProp(prop.data) : [];
		if (!prop.success || problems.length) {
			skipped.push({
				path: at,
				message: prop.success
					? problems.map((p) => `${p.rule}: ${p.message}`).join("; ")
					: why(prop.error),
				...name,
			});
			if (name.id !== undefined && !kept.has(name.id)) dropped.add(name.id);
			return;
		}
		if (kept.has(prop.data.id)) {
			skipped.push({
				path: at,
				message: `PR-1: prop id ${prop.data.id} is used more than once; the first is kept`,
				...name,
			});
			return;
		}
		kept.set(prop.data.id, { item, index: i });
	});

	// Coordinates: one per prop per page, each naming a prop and a page
	const placed = new Map<string, Set<string>>();
	const coordinateOk = props.coordinates.map((raw, i) => {
		const at = ["props", "coordinates", i];
		const coordinate = PropCoordinateSchema.safeParse(raw);
		if (!coordinate.success) {
			skipped.push({ path: at, message: why(coordinate.error) });
			return false;
		}
		const { propId, pageId } = coordinate.data;
		if (!kept.has(propId)) {
			if (!dropped.has(propId))
				skipped.push({
					path: at,
					message: `PR-3: coordinate names prop ${propId}, which isn't in items`,
				});
			return false;
		}
		if (pageIds && !pageIds.has(pageId)) {
			skipped.push({
				path: at,
				message: `PR-3: coordinate names page ${pageId}, which isn't in pages`,
				id: propId,
			});
			return false;
		}
		const pages = placed.get(propId) ?? new Set<string>();
		if (pages.has(pageId)) {
			skipped.push({
				path: at,
				message: `PR-3: prop ${propId} has more than one coordinate on page ${pageId}; the first is kept`,
				id: propId,
			});
			return false;
		}
		pages.add(pageId);
		placed.set(propId, pages);
		return true;
	});
	// A prop without a coordinate on every page has nowhere to be: skip it
	if (pageIds)
		for (const [propId, { item, index }] of kept) {
			const missing = [...pageIds].filter(
				(page) => !placed.get(propId)?.has(page),
			);
			if (!missing.length) continue;
			skipped.push({
				path: ["props", "items", index],
				message: `PR-3: prop ${propId} has no coordinate on page${missing.length > 1 ? "s" : ""} ${missing.join(", ")}`,
				...nameOf(item),
			});
			kept.delete(propId);
			dropped.add(propId);
		}
	const coordinates = props.coordinates.filter(
		(raw, i) => coordinateOk[i] && kept.has((raw as { propId: string }).propId),
	);

	const out: Json = {
		...props,
		items: [...kept.values()]
			.sort((a, b) => a.index - b.index)
			.map((k) => k.item),
		coordinates,
	};
	if ("exactPaths" in props) {
		const paths = skipBrokenPropPaths(props.exactPaths, kept, dropped, skipped);
		if (paths === undefined) delete out.exactPaths;
		else out.exactPaths = paths;
	}
	return out;
}

/**
 * A prop's exact paths: an entry that breaks a rule is skipped on its own, and
 * of two that overlap in time (EP-P3) the later-starting one is skipped. The
 * rest keep their order.
 */
function skipBrokenPropPaths(
	paths: unknown,
	kept: ReadonlyMap<string, unknown>,
	dropped: ReadonlySet<string>,
	skipped: SkippedPart[],
): unknown[] | undefined {
	if (!Array.isArray(paths)) {
		skipped.push({
			path: ["props", "exactPaths"],
			message: "exactPaths must be a list",
		});
		return undefined;
	}
	type Ok = { index: number; marcherId: string; start: number; end: number };
	const ok: Ok[] = [];
	paths.forEach((raw, i) => {
		const at = ["props", "exactPaths", i];
		const entry = ExactPathEntrySchema.safeParse(raw);
		// EP-P1 and EP-P2 are list rules; check the entry as a list of one
		const alone = entry.success ? ExactPathListSchema.safeParse([raw]) : entry;
		if (!alone.success) {
			skipped.push({ path: at, message: why(alone.error) });
			return;
		}
		if (!entry.success) return;
		const { marcherId, startTick, endTick } = entry.data;
		if (!kept.has(marcherId)) {
			if (!dropped.has(marcherId))
				skipped.push({
					path: at,
					message: `PR-4: exact path names prop ${marcherId}, which isn't in items`,
				});
			return;
		}
		ok.push({ index: i, marcherId, start: startTick, end: endTick });
	});
	// EP-P3: within a prop, keep paths in start order, skipping one that overlaps
	const keep = new Set<number>();
	const lastEnd = new Map<string, number>();
	for (const path of [...ok].sort(
		(a, b) => a.start - b.start || a.index - b.index,
	)) {
		const end = lastEnd.get(path.marcherId) ?? Number.NEGATIVE_INFINITY;
		if (path.start < end) {
			skipped.push({
				path: ["props", "exactPaths", path.index],
				message: `EP-P3: prop ${path.marcherId}'s exact path overlaps the one before it in time`,
				id: path.marcherId,
			});
			continue;
		}
		keep.add(path.index);
		lastEnd.set(path.marcherId, path.end);
	}
	return paths.filter((_, i) => keep.has(i));
}

/**
 * The show's own exact paths: when one of a performer's paths breaks a rule
 * (its own rules, EP-P1, EP-P2, or EP-P3 against another of theirs), every
 * path of that performer is skipped, so they walk straight lines between
 * sets rather than standing still through the move that broke (EP-R2). Each
 * skipped entry is listed.
 */
function skipBrokenPerformerPaths(
	paths: unknown,
	skipped: SkippedPart[],
): unknown[] | undefined {
	if (!Array.isArray(paths)) {
		skipped.push({
			path: ["exactPaths"],
			message: "exactPaths must be a list",
		});
		return undefined;
	}
	const marcherOf = (raw: unknown) =>
		isObject(raw) && typeof raw.marcherId === "string"
			? raw.marcherId
			: undefined;
	/** Performers with a path that breaks a rule */
	const broken = new Set<string>();
	/** Why each entry is skipped, by index, for those that broke a rule themselves */
	const reasons = new Map<number, string>();
	type Ok = { index: number; marcherId: string; start: number; end: number };
	const ok: Ok[] = [];
	paths.forEach((raw, i) => {
		const entry = ExactPathEntrySchema.safeParse(raw);
		// EP-P1 and EP-P2 are list rules; check the entry as a list of one
		const alone = entry.success ? ExactPathListSchema.safeParse([raw]) : entry;
		if (!alone.success) {
			reasons.set(i, why(alone.error));
			const id = marcherOf(raw);
			if (id !== undefined) broken.add(id);
			return;
		}
		if (!entry.success) return;
		const { marcherId, startTick, endTick } = entry.data;
		ok.push({ index: i, marcherId, start: startTick, end: endTick });
	});
	// EP-P3: one performer's paths in start order, each against the furthest end so far
	const furthest = new Map<string, number>();
	for (const path of [...ok].sort(
		(a, b) => a.start - b.start || a.index - b.index,
	)) {
		const end = furthest.get(path.marcherId) ?? Number.NEGATIVE_INFINITY;
		if (path.start < end) {
			reasons.set(
				path.index,
				`EP-P3: marcher ${path.marcherId}'s exact path overlaps another of theirs in time`,
			);
			broken.add(path.marcherId);
		}
		if (path.end > end) furthest.set(path.marcherId, path.end);
	}
	return paths.filter((raw, i) => {
		const id = marcherOf(raw);
		const reason = reasons.get(i);
		if (reason === undefined && (id === undefined || !broken.has(id)))
			return true;
		skipped.push({
			path: ["exactPaths", i],
			message:
				reason ??
				`skipped with marcher ${id}'s exact path that breaks a rule: they walk straight lines`,
			...(id !== undefined && { id }),
		});
		return false;
	});
}

function skipBrokenPerformerTrack(
	name: string,
	list: unknown,
	skipped: SkippedPart[],
): unknown[] | undefined {
	if (!Array.isArray(list)) {
		skipped.push({ path: [name], message: `${name} must be a list` });
		return undefined;
	}
	const entry = PERFORMER_TRACKS[name as keyof typeof PERFORMER_TRACKS].element;
	const seen = new Set<string>();
	return list.filter((raw, i) => {
		const parsed = entry.safeParse(raw);
		if (!parsed.success) {
			const id =
				isObject(raw) && typeof raw.marcherId === "string"
					? { id: raw.marcherId }
					: {};
			skipped.push({ path: [name, i], message: why(parsed.error), ...id });
			return false;
		}
		if (seen.has(parsed.data.marcherId)) {
			skipped.push({
				path: [name, i],
				message: `TR-4: marcher ${parsed.data.marcherId} has more than one entry; the first is kept`,
				id: parsed.data.marcherId,
			});
			return false;
		}
		seen.add(parsed.data.marcherId);
		return true;
	});
}

/**
 * Drops the optional parts of a show that break a rule (a prop, a prop's
 * track, a prop's coordinate or exact paths, a performer's track entry, a
 * performer's exact paths), and lists them. Everything else is left for
 * validation.
 */
export function skipBrokenParts(input: unknown): {
	data: unknown;
	skipped: SkippedPart[];
} {
	const skipped: SkippedPart[] = [];
	if (!isObject(input)) return { data: input, skipped };
	const data: Json = { ...input };
	if ("props" in data) {
		const pageIds = Array.isArray(data.pages)
			? new Set(
					data.pages
						.map((p) => (isObject(p) ? p.id : undefined))
						.filter((id): id is string => typeof id === "string"),
				)
			: undefined;
		const props = skipBrokenProps(data.props, pageIds, skipped);
		if (props === undefined) delete data.props;
		else data.props = props;
	}
	if ("exactPaths" in data) {
		const paths = skipBrokenPerformerPaths(data.exactPaths, skipped);
		if (paths === undefined) delete data.exactPaths;
		else data.exactPaths = paths;
	}
	for (const name of Object.keys(PERFORMER_TRACKS)) {
		if (!(name in data)) continue;
		const list = skipBrokenPerformerTrack(name, data[name], skipped);
		if (list === undefined) delete data[name];
		else data[name] = list;
	}
	return { data, skipped };
}

/**
 * Reads a show as a reader should: a prop, track, performer track entry or
 * performer's exact paths that break a rule are skipped and listed in
 * `skipped`, and the rest of the show is read. Anything else that breaks a
 * rule fails the read, as before.
 */
export function readOpenMarchShow(input: unknown): ReadResult {
	const { data, skipped } = skipBrokenParts(input);
	const result = safeParseShow(data);
	return result.success
		? { success: true, data: result.data, skipped }
		: { success: false, error: result.error, skipped };
}
