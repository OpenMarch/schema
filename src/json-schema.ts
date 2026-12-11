import { z } from "zod";
import { OpenMarchPlaybackShapeSchema } from "./playback/schema";
import { SUPPORTED_PLAYBACK_VERSION_PATTERN } from "./playback/version";
import { OpenMarchSchema, OpenMarchTempoDataSchema } from "./schema";
import { PERFORMER_TRACKS } from "./tracks/registry";

type JsonObjectSchema = {
	additionalProperties?: unknown;
	properties?: Record<string, unknown>;
};

/**
 * Allow fields this version doesn't know on an object of a generated schema,
 * as this package's own reader does (it drops them). Without this, a JSON
 * Schema validator refuses files written by a newer version.
 */
function allowUnknownFields(schema: unknown) {
	if (schema && typeof schema === "object")
		delete (schema as JsonObjectSchema).additionalProperties;
}

/**
 * Make a generated subtree describe a file as a writer may leave it, for the
 * fields added in 0.4.0 (`props` and every performer track): a key with a default may be left
 * out, and keys this version doesn't know are allowed, as this package's own
 * reader fills in the first and drops the second. The generated schema
 * otherwise describes parsed data, where defaults are always present.
 * `skip` names properties to leave as they are.
 */
function loosenForWriters(node: unknown, skip: readonly string[] = []) {
	if (!node || typeof node !== "object") return;
	if (Array.isArray(node)) {
		for (const item of node) loosenForWriters(item);
		return;
	}
	const schema = node as JsonObjectSchema & {
		required?: string[];
		[key: string]: unknown;
	};
	const properties = schema.properties;
	if (properties) {
		delete schema.additionalProperties;
		if (schema.required)
			schema.required = schema.required.filter(
				(name) =>
					!(
						properties[name] &&
						typeof properties[name] === "object" &&
						"default" in (properties[name] as object)
					),
			);
		for (const [name, child] of Object.entries(properties))
			if (!skip.includes(name)) loosenForWriters(child);
	}
	for (const key of ["items", "anyOf", "oneOf", "allOf", "prefixItems"])
		loosenForWriters(schema[key]);
}

/**
 * Get the JSON Schema representation of the OpenMarch schema.
 * This can be used for validation in other languages or tools.
 *
 * Unknown top-level fields are allowed: new versions add optional fields
 * there (such as `exactPaths` in 0.3.0), and files carry a `schema` key.
 *
 * A prop, a prop coordinate and each performer track entry are named in
 * `$defs` (`Prop`, `PropCoordinate`, `FacingEntry`, `VisibleEntry`), so a
 * reader in another language can check them one at a time and skip only the
 * broken ones, as this package's reader does.
 */
export function getJsonSchema() {
	const schema = z.toJSONSchema(OpenMarchSchema);
	allowUnknownFields(schema);
	const top = (schema as JsonObjectSchema).properties ?? {};
	for (const name of Object.keys(PERFORMER_TRACKS)) loosenForWriters(top[name]);
	loosenForWriters(top.props, ["exactPaths"]);
	// The named definitions (a prop, a prop coordinate, a performer track
	// entry) all belong to those fields; a reader checks one at a time with
	// `#/$defs/<name>` to skip just the broken one
	const defs = (schema as { $defs?: Record<string, unknown> }).$defs ?? {};
	for (const def of Object.values(defs)) {
		loosenForWriters(def);
		// Zod copies the `.meta({ id })` naming the definition into it, and
		// JSON Schema 2020-12 validators refuse `id` (it was `$id`); the name
		// is already the definition's key
		if (def && typeof def === "object") delete (def as { id?: unknown }).id;
	}
	return schema;
}

/**
 * Get the JSON Schema as a formatted string.
 */
export function getJsonSchemaString(indent = 2): string {
	return JSON.stringify(getJsonSchema(), null, indent);
}

/**
 * Get the JSON Schema representation of the OpenMarch Tempo (.omt) schema.
 * This can be used for validation in other languages or tools.
 *
 * Unknown fields are allowed at the top level and in `metadata`, as for the
 * full show. In `metadata` this keeps older tempo files valid: they carried a
 * `performanceArea`, which the tempo schema no longer has.
 */
export function getOpenMarchTempoDataJsonSchema() {
	const schema = z.toJSONSchema(OpenMarchTempoDataSchema);
	allowUnknownFields(schema);
	allowUnknownFields((schema as JsonObjectSchema).properties?.metadata);
	return schema;
}

/**
 * Get the OpenMarch Tempo JSON Schema as a formatted string.
 */
export function getOpenMarchTempoDataJsonSchemaString(indent = 2): string {
	return JSON.stringify(getOpenMarchTempoDataJsonSchema(), null, indent);
}

/**
 * Get the JSON Schema representation of the OpenMarch playback (.ompb) schema.
 *
 * It describes the file's shape only: the checker's rules (coverage,
 * continuity, page points, drawing ends, references) can't be written in JSON
 * Schema, so validate with this package to apply them. Unknown fields are
 * allowed, since readers must ignore fields they don't know.
 */
export function getOpenMarchPlaybackJsonSchema() {
	const schema = z.toJSONSchema(OpenMarchPlaybackShapeSchema, { io: "input" });
	// The version check is a refinement, which JSON Schema can't see; add it as
	// a pattern so readers in other languages refuse versions they can't read.
	const version = schema.properties?.ompbVersion;
	if (version && typeof version === "object") {
		version.pattern = SUPPORTED_PLAYBACK_VERSION_PATTERN;
	}
	return schema;
}

/**
 * Get the OpenMarch playback JSON Schema as a formatted string.
 */
export function getOpenMarchPlaybackJsonSchemaString(indent = 2): string {
	return JSON.stringify(getOpenMarchPlaybackJsonSchema(), null, indent);
}
