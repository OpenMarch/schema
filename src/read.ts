// Reading a show leniently: a prop, a track, a performer's track entry, a
// performer's exact paths or a page's `counts` that break a rule are skipped,
// and the rest of the show is read. Only the optional parts added since 0.3.0
// (`exactPaths`, `props`, the performer tracks and `counts`) are skipped this way; everything else
// still refuses the whole show when it breaks a rule, as before. (A reader
// that doesn't know `exactPaths`, such as the phone app before 0.5.0, drops
// the field and opens the show, so refusing it would lock out a file an older
// reader opens.)
//
// Writers check their output strictly instead (`validateOpenMarchData`), so a
// writer's mistake is still caught before the file leaves it.

import type { z } from "zod";
import {
	checkExactPathPlacement,
	type ExactPathEntry,
	ExactPathEntrySchema,
} from "./exact-path/schema";
import { checkProp } from "./props/props";
import { PropCoordinateSchema, PropSchema } from "./props/schema";
import { PropColorSchema } from "./rgba";
import { OpenMarchSchema, PageSchema } from "./schema";
import { safeParseShow } from "./show-checks";
import { PERFORMER_TRACKS } from "./tracks/registry";
import type { OpenMarchShowData } from "./types";

/** A part of the file a reader skipped because it broke a rule */
export interface SkippedPart {
	/** Where it was in the file, such as `["props", "items", 2]` */
	path: (string | number)[];
	/** Why, with the rule's id where there is one */
	message: string;
	/**
	 * Whose part it was, where the part names one as a string: the prop's id
	 * for a part under `props` (a prop, its track or color, coordinate or exact
	 * path), the page's id for a page's `counts`, otherwise the performer's
	 * `marcherId` (an exact path or a track entry). Left out for a part that names no one, such as a list that isn't
	 * a list or an entry that isn't an object.
	 */
	id?: string;
	/**
	 * The prop's label, where the file gives one: for a skipped prop, its
	 * track or color, and for a coordinate or exact path of a prop the reader
	 * kept. So a reader can tell the user which prop is missing or changed.
	 */
	label?: string;
}

/**
 * What `readOpenMarchShow` read. `fileSchemaVersion` is the `omSchemaVersion`
 * the file itself carried, or `undefined` when it had none (or not a string);
 * `data.omSchemaVersion` is filled with the schema's default (`SCHEMA_VERSION`)
 * in that case, so use `fileSchemaVersion` for anything that depends on how old
 * the file is, such as how straight lines are timed (`showStateAt`).
 */
export type ReadResult =
	| {
			success: true;
			data: OpenMarchShowData;
			skipped: SkippedPart[];
			fileSchemaVersion: string | undefined;
	  }
	| {
			success: false;
			error: z.ZodError;
			skipped: SkippedPart[];
			fileSchemaVersion: string | undefined;
	  };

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

/** A string field of raw data as `{ id }`, or nothing */
const idFrom = (raw: unknown, field: string) =>
	isObject(raw) && typeof raw[field] === "string"
		? { id: raw[field] as string }
		: {};

/**
 * The `omSchemaVersion` a file carried, from the raw JSON: the string it
 * holds, or `undefined` when the file has none. Parsing fills a missing
 * version with the schema's default (`SCHEMA_VERSION`), so read the file's own
 * version from the raw JSON, or from `readOpenMarchShow`'s `fileSchemaVersion`.
 */
export function fileSchemaVersionOf(input: unknown): string | undefined {
	return isObject(input) && typeof input.omSchemaVersion === "string"
		? input.omSchemaVersion
		: undefined;
}

/**
 * One exact path entry, parsed once as a reader reads it: its own rules
 * (EP-1 to EP-6), then where it is placed (EP-P1, EP-P2). EP-P3 needs the
 * other entries and is checked by the caller.
 */
function readExactPathEntry(
	raw: unknown,
): { entry: ExactPathEntry } | { message: string } {
	const parsed = ExactPathEntrySchema.safeParse(raw);
	if (!parsed.success) return { message: why(parsed.error) };
	const problems = checkExactPathPlacement(parsed.data);
	if (problems.length)
		return {
			message: problems
				.map((p) => `${p.path.join(".")}: ${p.rule}: ${p.message}`)
				.join("; "),
		};
	return { entry: parsed.data };
}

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
			const id = idFrom(raw, "propId");
			const prop = id.id === undefined ? undefined : kept.get(id.id);
			skipped.push({
				path: at,
				message: why(coordinate.error),
				...(prop ? nameOf(prop.item) : id),
			});
			return false;
		}
		const { propId, pageId } = coordinate.data;
		const prop = kept.get(propId);
		if (!prop) {
			if (!dropped.has(propId))
				skipped.push({
					path: at,
					message: `PR-3: coordinate names prop ${propId}, which isn't in items`,
					id: propId,
				});
			return false;
		}
		if (pageIds && !pageIds.has(pageId)) {
			skipped.push({
				path: at,
				message: `PR-3: coordinate names page ${pageId}, which isn't in pages`,
				...nameOf(prop.item),
			});
			return false;
		}
		const pages = placed.get(propId) ?? new Set<string>();
		if (pages.has(pageId)) {
			skipped.push({
				path: at,
				message: `PR-3: prop ${propId} has more than one coordinate on page ${pageId}; the first is kept`,
				...nameOf(prop.item),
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
	kept: ReadonlyMap<string, { item: Json }>,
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
	/** The prop's id, and its label when the reader kept it */
	const whose = (id: string) => {
		const prop = kept.get(id);
		return prop ? { id, ...nameOf(prop.item) } : { id };
	};
	type Ok = { index: number; marcherId: string; start: number; end: number };
	const ok: Ok[] = [];
	paths.forEach((raw, i) => {
		const at = ["props", "exactPaths", i];
		const read = readExactPathEntry(raw);
		if ("message" in read) {
			const id = idFrom(raw, "marcherId").id;
			skipped.push({
				path: at,
				message: read.message,
				...(id !== undefined && whose(id)),
			});
			return;
		}
		const { marcherId, startTick, endTick } = read.entry;
		if (!kept.has(marcherId)) {
			if (!dropped.has(marcherId))
				skipped.push({
					path: at,
					message: `PR-4: exact path names prop ${marcherId}, which isn't in items`,
					id: marcherId,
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
				...whose(path.marcherId),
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
): { raw: unknown[]; parsed: ExactPathEntry[] } | undefined {
	if (!Array.isArray(paths)) {
		skipped.push({
			path: ["exactPaths"],
			message: "exactPaths must be a list",
		});
		return undefined;
	}
	/** Performers with a path that breaks a rule */
	const broken = new Set<string>();
	/** Why each entry is skipped, by index, for those that broke a rule themselves */
	const reasons = new Map<number, string>();
	/** Each entry that kept its own rules, parsed (once), by index */
	const read: (ExactPathEntry | undefined)[] = [];
	type Ok = { index: number; marcherId: string; start: number; end: number };
	const ok: Ok[] = [];
	paths.forEach((raw, i) => {
		const entry = readExactPathEntry(raw);
		if ("message" in entry) {
			reasons.set(i, entry.message);
			const id = idFrom(raw, "marcherId").id;
			if (id !== undefined) broken.add(id);
			return;
		}
		read[i] = entry.entry;
		const { marcherId, startTick, endTick } = entry.entry;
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
	const raw: unknown[] = [];
	const parsed: ExactPathEntry[] = [];
	paths.forEach((entry, i) => {
		const { id } = idFrom(entry, "marcherId");
		const reason = reasons.get(i);
		const done = read[i];
		if (reason === undefined && done && (id === undefined || !broken.has(id))) {
			raw.push(entry);
			parsed.push(done);
			return;
		}
		skipped.push({
			path: ["exactPaths", i],
			message:
				reason ??
				`skipped with marcher ${id}'s exact path that breaks a rule: they walk straight lines`,
			...(id !== undefined && { id }),
		});
	});
	return { raw, parsed };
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
 * A page's `counts` that isn't a whole number is dropped, keeping the page:
 * its walk is then timed as in a file without counts.
 */
function skipBrokenCounts(pages: unknown[], skipped: SkippedPart[]): unknown[] {
	const counts = PageSchema.shape.counts;
	return pages.map((page, i) => {
		if (!isObject(page) || !("counts" in page)) return page;
		const ok = counts.safeParse(page.counts);
		if (ok.success) return page;
		skipped.push({
			path: ["pages", i, "counts"],
			message: why(ok.error),
			...idFrom(page, "id"),
		});
		const { counts: _, ...rest } = page;
		return rest;
	});
}

/**
 * `skipBrokenParts`, plus the kept top-level exact paths already parsed, so
 * reading the show doesn't parse them again (`exactPaths` is the parsed list
 * when the file has a list; `data.exactPaths` is still the raw one).
 */
function skipBroken(input: unknown): {
	data: unknown;
	skipped: SkippedPart[];
	exactPaths?: ExactPathEntry[];
} {
	const skipped: SkippedPart[] = [];
	if (!isObject(input)) return { data: input, skipped };
	const data: Json = { ...input };
	let exactPaths: ExactPathEntry[] | undefined;
	if (Array.isArray(data.pages))
		data.pages = skipBrokenCounts(data.pages, skipped);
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
		else {
			data.exactPaths = paths.raw;
			exactPaths = paths.parsed;
		}
	}
	for (const name of Object.keys(PERFORMER_TRACKS)) {
		if (!(name in data)) continue;
		const list = skipBrokenPerformerTrack(name, data[name], skipped);
		if (list === undefined) delete data[name];
		else data[name] = list;
	}
	return { data, skipped, ...(exactPaths && { exactPaths }) };
}

/**
 * Drops the optional parts of a show that break a rule (a prop, a prop's
 * track, a prop's coordinate or exact paths, a performer's track entry, a
 * performer's exact paths, a page's `counts`), and lists them. Everything else is left for
 * validation.
 */
export function skipBrokenParts(input: unknown): {
	data: unknown;
	skipped: SkippedPart[];
} {
	const { data, skipped } = skipBroken(input);
	return { data, skipped };
}

/**
 * Reads a show leniently (`readOpenMarchShow` without `fileSchemaVersion`).
 * Each top-level exact path is parsed once: the kept ones, already checked
 * entry by entry and against each other (EP-P3), are put back after the rest
 * of the show is parsed, in the place `OpenMarchSchema` gives them.
 */
export function readShow(
	input: unknown,
):
	| { success: true; data: OpenMarchShowData; skipped: SkippedPart[] }
	| { success: false; error: z.ZodError; skipped: SkippedPart[] } {
	const { data, skipped, exactPaths } = skipBroken(input);
	if (!exactPaths || !isObject(data)) {
		const result = safeParseShow(data);
		return result.success
			? { success: true, data: result.data, skipped }
			: { success: false, error: result.error, skipped };
	}
	const { exactPaths: _, ...rest } = data;
	const result = safeParseShow(rest);
	if (!result.success) return { success: false, error: result.error, skipped };
	const parsed = result.data as Json;
	const show: Json = {};
	for (const key of Object.keys(OpenMarchSchema.shape)) {
		if (key === "exactPaths") show[key] = exactPaths;
		else if (key in parsed) show[key] = parsed[key];
	}
	return { success: true, data: show as OpenMarchShowData, skipped };
}

/**
 * Reads a show as a reader should: a prop, track, performer track entry or
 * performer's exact paths that break a rule are skipped and listed in
 * `skipped`, and the rest of the show is read. Anything else that breaks a
 * rule fails the read, as before. `fileSchemaVersion` is the version the file
 * carried (`undefined` when it had none), which `data.omSchemaVersion` fills
 * with the schema's default: pass it to `showStateAt`.
 */
export function readOpenMarchShow(input: unknown): ReadResult {
	return { ...readShow(input), fileSchemaVersion: fileSchemaVersionOf(input) };
}
