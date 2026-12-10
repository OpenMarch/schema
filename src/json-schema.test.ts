import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020";
import {
	getJsonSchema,
	getOpenMarchPlaybackJsonSchema,
	getOpenMarchTempoDataJsonSchema,
} from "./json-schema";
import { toOpenMarchJson, toOpenMarchTempoDataJson } from "./lib/utils";
import { OpenMarchSchema } from "./schema";

const committed = (name: string) =>
	JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), "utf8"));

describe("committed JSON Schemas", () => {
	test("match the Zod schemas (run `bun run generate-schema` after a change)", () => {
		expect(committed("schema.json")).toEqual(
			JSON.parse(JSON.stringify(getJsonSchema())),
		);
		expect(committed("schema-tempo.json")).toEqual(
			JSON.parse(JSON.stringify(getOpenMarchTempoDataJsonSchema())),
		);
		expect(committed("schema-playback.json")).toEqual(
			JSON.parse(JSON.stringify(getOpenMarchPlaybackJsonSchema())),
		);
	});

	test("carry the exact-path limits a JSON Schema can express", () => {
		const entry = committed("schema.json").properties.exactPaths.items;
		const path = entry.properties.path;
		expect(entry.properties.startTick).toMatchObject({
			type: "integer",
			minimum: 0,
		});
		expect(path.properties.v).toMatchObject({ const: 1 });
		expect(path.properties.shapes.minItems).toBe(1);
		expect(path.properties.keys.minItems).toBe(2);
		expect(path.properties.from).toMatchObject({ minItems: 2, maxItems: 2 });
		const arc = path.properties.shapes.items.oneOf.find(
			(s: { properties: { kind: { const: string } } }) =>
				s.properties.kind.const === "arc",
		);
		expect(arc.properties.bend).toMatchObject({
			minimum: -0.5,
			maximum: 0.5,
			not: { const: 0 },
		});
		expect(arc.properties.bend.description).toContain("negate bend");
	});
});

/** A validator with Ajv's default settings (strict mode on), as most users make one */
const newAjv = () => new Ajv2020({ allErrors: true });

describe("Ajv's default settings", () => {
	test("compile every committed JSON Schema, without a warning", () => {
		const warnings: unknown[] = [];
		const logger = {
			log: () => {},
			warn: (...args: unknown[]) => warnings.push(args),
			error: (...args: unknown[]) => warnings.push(args),
		};
		for (const name of [
			"schema.json",
			"schema-tempo.json",
			"schema-playback.json",
		])
			expect(
				() => new Ajv2020({ logger }).compile(committed(name)),
				name,
			).not.toThrow();
		expect(warnings).toEqual([]);
	});
});

describe("validating files with the committed JSON Schemas", () => {
	const ajv = newAjv();
	const show = ajv.compile(committed("schema.json"));
	const tempo = ajv.compile(committed("schema-tempo.json"));
	const example = JSON.parse(
		readFileSync(
			new URL("../examples/exact-paths.om", import.meta.url),
			"utf8",
		),
	);
	const { exactPaths: _, ...withoutPaths } = example;
	const tempoOf = (s: typeof example) => ({
		omSchemaVersion: s.omSchemaVersion,
		metadata: { createdAtUtc: s.metadata.createdAtUtc },
		pages: s.pages,
		tempoSections: s.tempoSections,
	});
	const ok = (validate: typeof show, data: unknown) => {
		const valid = validate(data);
		if (!valid) throw new Error(JSON.stringify(validate.errors, null, 1));
		return valid;
	};

	test("a show with exact paths, and one without, are valid", () => {
		expect(ok(show, example)).toBe(true);
		expect(ok(show, withoutPaths)).toBe(true);
	});

	test("a file as this package writes it (with its `schema` key) is valid", () => {
		const written = JSON.parse(toOpenMarchJson(OpenMarchSchema.parse(example)));
		expect(written.schema).toBeDefined();
		expect(ok(show, written)).toBe(true);
	});

	test("unknown top-level fields from a newer version are allowed", () => {
		expect(ok(show, { ...example, someFutureField: [1, 2, 3] })).toBe(true);
	});

	test("unknown fields inside known objects are still refused", () => {
		const coordinates = [
			{ ...example.coordinates[0], typo: true },
			...example.coordinates.slice(1),
		];
		expect(show({ ...example, coordinates })).toBe(false);
	});

	const props = JSON.parse(
		readFileSync(new URL("../examples/props.om", import.meta.url), "utf8"),
	);

	test("a show with props and facing is valid, with its defaults left out", () => {
		expect(props.props.items[0].size[0].easeTicks).toBeUndefined();
		expect(props.props.items[1].underPerformers).toBeUndefined();
		expect(props.props.items[0].rings[0].closed).toBeUndefined();
		expect(props.facing[0].keys[0].easeTicks).toBeUndefined();
		expect(ok(show, props)).toBe(true);
		// and as this package writes it back, with the defaults filled in
		const written = JSON.parse(toOpenMarchJson(OpenMarchSchema.parse(props)));
		expect(ok(show, written)).toBe(true);
	});

	test("keys a later version adds to a prop, a ring or a key are allowed", () => {
		const later = structuredClone(props);
		later.props.items[0].heightSteps = 2;
		later.props.items[0].rings[0].curve = "later";
		later.props.items[0].size[0].liftSteps = 1;
		later.facing[0].keys[0].tilt = 5;
		expect(ok(show, later)).toBe(true);
	});

	test("props still need what has no default, and exact paths stay strict", () => {
		const noSize = structuredClone(props);
		delete noSize.props.items[0].size;
		expect(show(noSize)).toBe(false);
		const noDegrees = structuredClone(props);
		delete noDegrees.facing[0].keys[0].degrees;
		expect(show(noDegrees)).toBe(false);
		const emptyTrack = structuredClone(props);
		emptyTrack.props.items[0].visible = [];
		expect(show(emptyTrack)).toBe(false);
		const path = structuredClone(props);
		path.props.exactPaths[0].path.typo = true;
		expect(show(path)).toBe(false);
	});

	test("schema.json refuses a closed ring of 2 points and a point outside the box", () => {
		const twoPoints = structuredClone(props);
		twoPoints.props.items[0].rings[0].points = [
			[0, 0],
			[0.5, 0.5],
		];
		expect(show(twoPoints)).toBe(false);
		const open = structuredClone(twoPoints);
		open.props.items[0].rings[0].closed = false;
		expect(ok(show, open)).toBe(true);
		const outside = structuredClone(props);
		outside.props.items[0].rings[0].points[0] = [0.6, 0];
		expect(show(outside)).toBe(false);
	});

	test("a reader in another language can check one prop or track entry at a time", () => {
		const ajv2 = newAjv();
		ajv2.addSchema(committed("schema.json"), "om");
		const prop = ajv2.getSchema("om#/$defs/Prop");
		const facingEntry = ajv2.getSchema("om#/$defs/FacingEntry");
		const visibleEntry = ajv2.getSchema("om#/$defs/VisibleEntry");
		const coordinate = ajv2.getSchema("om#/$defs/PropCoordinate");
		expect(prop && facingEntry && visibleEntry && coordinate).toBeTruthy();
		expect(prop?.(props.props.items[1])).toBe(true);
		expect(prop?.({ ...props.props.items[1], rings: "nope" })).toBe(false);
		expect(facingEntry?.(props.facing[0])).toBe(true);
		expect(visibleEntry?.(props.visible[0])).toBe(true);
		expect(coordinate?.(props.props.coordinates[0])).toBe(true);
	});

	test("each track says how it interpolates and its default, in its description", () => {
		const defs = committed("schema.json").$defs;
		const facingKeys = defs.FacingEntry.properties.keys.description;
		expect(facingKeys).toContain("Interpolation: linear");
		expect(facingKeys).toContain("Before the first key: 0,");
		const visibleKeys = defs.VisibleEntry.properties.keys.description;
		expect(visibleKeys).toContain("Interpolation: step");
		expect(visibleKeys).toContain("Before the first key: true,");
		const size = defs.Prop.properties.size.description;
		expect(size).toContain("Interpolation: linear");
		expect(size).toContain("Before the first key: the first key's value.");
	});

	test("a tempo file with an old performanceArea, and one without, are valid", () => {
		const t = tempoOf(example);
		expect(ok(tempo, t)).toBe(true);
		const old = {
			...t,
			metadata: {
				...t.metadata,
				performanceArea: example.metadata.performanceArea,
			},
		};
		expect(ok(tempo, old)).toBe(true);
		expect(ok(tempo, JSON.parse(toOpenMarchTempoDataJson(t)))).toBe(true);
		expect(ok(tempo, { ...t, someFutureField: true })).toBe(true);
	});
});
