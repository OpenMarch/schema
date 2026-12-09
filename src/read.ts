// Reading a show leniently: a prop, a track or a performer's track entry that
// breaks a rule is skipped, and the rest of the show is read. Only the parts
// added in 0.4.0 (`props` and the performer tracks) are skipped this way;
// everything else, `exactPaths` included, still refuses the whole show when it
// breaks a rule, as before.
//
// Writers check their output strictly instead (`validateOpenMarchData`), so a
// writer's mistake is still caught before the file leaves it.

import type { z } from "zod";
import { ExactPathEntrySchema, ExactPathListSchema } from "./exact-path/schema";
import { checkProp } from "./props/props";
import { PropCoordinateSchema, PropSchema } from "./props/schema";
import { OpenMarchSchema } from "./schema";
import { PERFORMER_TRACKS } from "./tracks/registry";
import type { OpenMarchShowData } from "./types";

/** A part of the file a reader skipped because it broke a rule */
export interface SkippedPart {
	/** Where it was in the file, such as `["props", "items", 2]` */
	path: (string | number)[];
	/** Why, with the rule's id where there is one */
	message: string;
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

/** The optional tracks on a prop a reader drops on their own, keeping the prop */
const OPTIONAL_PROP_TRACKS = ["facing", "visible"] as const;

function skipBrokenProps(
	props: unknown,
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
	const items: Json[] = [];
	const ids = new Set<string>();
	props.items.forEach((raw, i) => {
		const at = ["props", "items", i];
		if (!isObject(raw)) {
			skipped.push({ path: at, message: "a prop must be an object" });
			return;
		}
		const item: Json = { ...raw };
		for (const name of OPTIONAL_PROP_TRACKS) {
			if (!(name in item)) continue;
			const track = PropSchema.shape[name].safeParse(item[name]);
			if (!track.success) {
				skipped.push({ path: [...at, name], message: why(track.error) });
				delete item[name];
			}
		}
		const prop = PropSchema.safeParse(item);
		if (!prop.success) {
			skipped.push({ path: at, message: why(prop.error) });
			return;
		}
		const problems = checkProp(prop.data);
		if (problems.length) {
			skipped.push({
				path: at,
				message: problems.map((p) => `${p.rule}: ${p.message}`).join("; "),
			});
			return;
		}
		if (ids.has(prop.data.id)) {
			skipped.push({
				path: at,
				message: `PR-1: prop id ${prop.data.id} is used more than once; the first is kept`,
			});
			return;
		}
		ids.add(prop.data.id);
		items.push(item);
	});

	const placed = new Set<string>();
	const coordinates = props.coordinates.filter((raw, i) => {
		const at = ["props", "coordinates", i];
		const coordinate = PropCoordinateSchema.safeParse(raw);
		if (!coordinate.success) {
			skipped.push({ path: at, message: why(coordinate.error) });
			return false;
		}
		const { propId, pageId } = coordinate.data;
		// a coordinate for a skipped prop goes with it, silently
		if (!ids.has(propId)) return false;
		const key = JSON.stringify([propId, pageId]);
		if (placed.has(key)) {
			skipped.push({
				path: at,
				message: `PR-3: prop ${propId} has more than one coordinate on page ${pageId}; the first is kept`,
			});
			return false;
		}
		placed.add(key);
		return true;
	});

	const out: Json = { ...props, items, coordinates };
	if ("exactPaths" in props) {
		out.exactPaths = skipBrokenPropPaths(props.exactPaths, ids, skipped);
		if (out.exactPaths === undefined) delete out.exactPaths;
	}
	return out;
}

/**
 * A prop's exact paths: an entry that breaks a rule, or a prop whose paths
 * together break one (EP-P3), loses its paths and walks straight between sets.
 */
function skipBrokenPropPaths(
	paths: unknown,
	ids: Set<string>,
	skipped: SkippedPart[],
): unknown[] | undefined {
	if (!Array.isArray(paths)) {
		skipped.push({
			path: ["props", "exactPaths"],
			message: "exactPaths must be a list",
		});
		return undefined;
	}
	const byProp = new Map<string, { entry: unknown; index: number }[]>();
	paths.forEach((raw, i) => {
		const entry = ExactPathEntrySchema.safeParse(raw);
		if (!entry.success) {
			skipped.push({
				path: ["props", "exactPaths", i],
				message: why(entry.error),
			});
			return;
		}
		if (!ids.has(entry.data.marcherId)) return;
		const list = byProp.get(entry.data.marcherId) ?? [];
		list.push({ entry: raw, index: i });
		byProp.set(entry.data.marcherId, list);
	});
	const kept: unknown[] = [];
	for (const [propId, list] of byProp) {
		const together = ExactPathListSchema.safeParse(list.map((l) => l.entry));
		if (together.success) kept.push(...list.map((l) => l.entry));
		else
			skipped.push({
				path: ["props", "exactPaths"],
				message: `prop ${propId}'s exact paths: ${why(together.error)}`,
			});
	}
	return kept;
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
			skipped.push({ path: [name, i], message: why(parsed.error) });
			return false;
		}
		if (seen.has(parsed.data.marcherId)) {
			skipped.push({
				path: [name, i],
				message: `TR-4: marcher ${parsed.data.marcherId} has more than one entry; the first is kept`,
			});
			return false;
		}
		seen.add(parsed.data.marcherId);
		return true;
	});
}

/**
 * Drops the parts of a show added in 0.4.0 that break a rule (a prop, a
 * prop's track, a prop's coordinate or exact paths, a performer's track
 * entry), and lists them. Everything else is left for validation.
 */
export function skipBrokenParts(input: unknown): {
	data: unknown;
	skipped: SkippedPart[];
} {
	const skipped: SkippedPart[] = [];
	if (!isObject(input)) return { data: input, skipped };
	const data: Json = { ...input };
	if ("props" in data) {
		const props = skipBrokenProps(data.props, skipped);
		if (props === undefined) delete data.props;
		else data.props = props;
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
 * Reads a show as a reader should: a prop, track or performer track entry
 * that breaks a rule is skipped and listed in `skipped`, and the rest of the
 * show is read. Anything else that breaks a rule fails the read, as before.
 */
export function readOpenMarchShow(input: unknown): ReadResult {
	const { data, skipped } = skipBrokenParts(input);
	const result = OpenMarchSchema.safeParse(data);
	return result.success
		? { success: true, data: result.data, skipped }
		: { success: false, error: result.error, skipped };
}
