/**
 * Phones already in the store read files with an older package: 0.4.2 (the
 * store app) and 0.5.0. They refuse a whole show when a part they know breaks
 * one of their rules, so every example must still parse with them, and the
 * parts they read (performers, pages, coordinates, tempo, measures, metadata,
 * appearance) must come through exactly as this package reads them. A rule
 * loosened here without care would show up as a failure in this file.
 */
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import * as schema042 from "schema-042";
import * as schema050 from "schema-050";
import { parseOpenMarchSchema } from "./index";

const examplesDir = new URL("../examples/", import.meta.url);
const examples = readdirSync(examplesDir)
	.filter((name) => name.endsWith(".om"))
	.sort();

/** The parts every phone reads; omSchemaVersion is checked on its own */
const PERFORMER_SIDE = [
	"metadata",
	"performers",
	"pages",
	"coordinates",
	"tempoSections",
	"measures",
	"performerAppearance",
] as const;

/** Parts an old reader doesn't know and leaves out */
const NEW_PARTS = ["props", "facing", "visible"] as const;

/** A page's `counts`, which an old reader doesn't know and leaves out */
const withoutCounts = (show: Record<string, unknown>) => ({
	...show,
	pages: (show.pages as Record<string, unknown>[]).map(
		({ counts: _, ...page }) => page,
	),
});

const readers = [
	{ name: "0.4.2", reader: schema042, knowsExactPaths: false },
	{ name: "0.5.0", reader: schema050, knowsExactPaths: true },
];

it("finds the examples", () => {
	expect(examples.length).toBeGreaterThan(0);
});

for (const { name, reader, knowsExactPaths } of readers) {
	describe(`the published ${name} reader`, () => {
		for (const file of examples) {
			const text = readFileSync(new URL(file, examplesDir), "utf8");
			const raw = JSON.parse(text);

			it(`reads ${file}`, async () => {
				const old = reader.parseOpenMarchSchema(text) as Record<
					string,
					unknown
				>;
				const read = parseOpenMarchSchema(text) as Record<string, unknown>;
				const current = withoutCounts(read);
				for (const page of old.pages as Record<string, unknown>[])
					expect(page.counts).toBeUndefined();

				for (const key of PERFORMER_SIDE) {
					expect({ [key]: old[key] }).toEqual({ [key]: current[key] });
				}
				if (raw.omSchemaVersion !== undefined) {
					expect(old.omSchemaVersion).toBe(raw.omSchemaVersion);
				}
				for (const key of NEW_PARTS) expect(old[key]).toBeUndefined();
				if (knowsExactPaths) {
					expect(old.exactPaths).toEqual(current.exactPaths);
				} else {
					expect(old.exactPaths).toBeUndefined();
				}

				// The file route, from bytes, reads the same
				const bytes = new TextEncoder().encode(text);
				const fromFile = await reader.fromOpenMarchSchemaFile(bytes.buffer);
				expect(fromFile.performers).toEqual(old.performers as never);
				expect(fromFile.coordinates).toEqual(old.coordinates as never);
			});
		}
	});
}
