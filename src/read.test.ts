/**
 * Reading a show leniently: a broken prop, prop track, prop coordinate, prop
 * exact path or performer track entry is skipped and listed, and the rest of
 * the show is read. Everything else still refuses the show, and writers still
 * check strictly.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import {
	fromOpenMarchSchemaFile,
	OpenMarchSchema,
	parseOpenMarchSchema,
	readOpenMarchShow,
	safeParseOpenMarchSchema,
	safeValidateOpenMarchData,
	toOpenMarchFile,
} from "./index";

const example = JSON.parse(
	readFileSync(new URL("../examples/props.om", import.meta.url), "utf8"),
);

const changed = (change: (show: typeof example) => void) => {
	const show = structuredClone(example);
	change(show);
	return show;
};

const read = (show: unknown) => {
	const result = readOpenMarchShow(show);
	if (!result.success) throw new Error(JSON.stringify(result.error.issues));
	return result;
};

const labels = (show: { props?: { items: { label: string }[] } }) =>
	show.props?.items.map((p) => p.label);

describe("a show with nothing broken", () => {
	it("reads the same as strict validation, with nothing skipped", () => {
		const result = read(example);
		expect(result.skipped).toEqual([]);
		expect(result.data).toEqual(OpenMarchSchema.parse(example));
	});
});

describe("skipping a broken prop", () => {
	it("a point outside the box: that prop is skipped, the rest is read", () => {
		const result = read(
			changed((s) => {
				s.props.items[3].rings[0].points[0] = [0.502, 0.1];
			}),
		);
		expect(labels(result.data)).toEqual(["Tarp", "P1", "Backdrop"]);
		expect(result.data.performers).toHaveLength(example.performers.length);
		expect(result.skipped).toHaveLength(1);
		expect(result.skipped[0]?.path).toEqual(["props", "items", 3]);
		expect(result.skipped[0]?.message).toContain("PR-2");
	});

	it("its coordinates go with it", () => {
		const result = read(
			changed((s) => {
				s.props.items[0].size = [];
			}),
		);
		expect(labels(result.data)).not.toContain("Tarp");
		expect(result.data.props?.coordinates.some((c) => c.propId === "1")).toBe(
			false,
		);
	});

	it("a missing field or a wrong type skips the prop", () => {
		const result = read(
			changed((s) => {
				delete s.props.items[1].rings;
				s.props.items[2].fillRgba = "#2a5aa0";
			}),
		);
		expect(labels(result.data)).toEqual(["Tarp", "Marimba 1"]);
		expect(result.skipped.map((p) => p.path)).toEqual([
			["props", "items", 1],
			["props", "items", 2],
		]);
	});

	it("a second prop with the same id is skipped; the first is kept", () => {
		const result = read(
			changed((s) => {
				s.props.items[3].id = "1";
			}),
		);
		expect(labels(result.data)).toEqual(["Tarp", "P1", "Backdrop"]);
		expect(result.skipped[0]?.message).toContain("PR-1");
	});

	it("props that aren't an object are skipped as a whole", () => {
		const result = read(
			changed((s) => {
				s.props = [1, 2, 3];
			}),
		);
		expect(result.data.props).toBeUndefined();
		expect(result.skipped[0]?.path).toEqual(["props"]);
	});
});

describe("skipping a broken track, keeping the prop", () => {
	it("a facing track with ticks out of order is dropped; the prop faces front", () => {
		const result = read(
			changed((s) => {
				s.props.items[1].facing[1].tick = 0;
			}),
		);
		const platform = result.data.props?.items[1];
		expect(platform?.label).toBe("P1");
		expect(platform?.facing).toBeUndefined();
		expect(result.skipped[0]?.path).toEqual(["props", "items", 1, "facing"]);
		expect(result.skipped[0]?.message).toContain("TR-2");
	});

	it("a visible track of the wrong type is dropped; the prop is shown", () => {
		const result = read(
			changed((s) => {
				s.props.items[2].visible[0].visible = 1;
			}),
		);
		expect(result.data.props?.items[2]?.visible).toBeUndefined();
		expect(labels(result.data)).toContain("Backdrop");
	});

	it("a broken size track skips the prop, since size is required", () => {
		const result = read(
			changed((s) => {
				s.props.items[0].size[0].widthSteps = 0;
			}),
		);
		expect(labels(result.data)).not.toContain("Tarp");
	});
});

describe("skipping other prop parts", () => {
	it("a broken coordinate is skipped", () => {
		const result = read(
			changed((s) => {
				s.props.coordinates[0].xSteps = "far";
			}),
		);
		expect(result.data.props?.coordinates).toHaveLength(
			example.props.coordinates.length - 1,
		);
		expect(result.skipped[0]?.path).toEqual(["props", "coordinates", 0]);
	});

	it("a broken prop exact path is skipped; the prop walks straight", () => {
		const result = read(
			changed((s) => {
				s.props.exactPaths[0].endTick = 1;
			}),
		);
		expect(result.data.props?.exactPaths).toEqual([]);
		expect(labels(result.data)).toContain("P1");
		expect(result.skipped[0]?.message).toContain("EP-P2");
	});
});

describe("skipping a performer's track entry", () => {
	it("a broken entry is skipped; that performer faces front, the others keep theirs", () => {
		const result = read(
			changed((s) => {
				s.facing[0].keys[1].easeTicks = 99999;
			}),
		);
		expect(result.data.facing?.map((f) => f.marcherId)).toEqual(["2"]);
		expect(result.skipped[0]?.path).toEqual(["facing", 0]);
		expect(result.skipped[0]?.message).toContain("TR-3");
	});

	it("a second entry for one performer is skipped; the first is kept", () => {
		const result = read(
			changed((s) => {
				s.facing.push({ marcherId: "1", keys: [{ tick: 0, degrees: 45 }] });
			}),
		);
		expect(result.data.facing?.[0]?.keys).toHaveLength(
			example.facing[0].keys.length,
		);
		expect(result.skipped[0]?.message).toContain("TR-4");
	});
});

describe("what still refuses the whole show", () => {
	it("a broken top-level exact path", () => {
		const exact = JSON.parse(
			readFileSync(
				new URL("../examples/exact-paths.om", import.meta.url),
				"utf8",
			),
		);
		exact.exactPaths[0].endTick = 1;
		expect(readOpenMarchShow(exact).success).toBe(false);
	});

	it("a broken performer", () => {
		const show = changed((s) => {
			s.performers[0].label = 5;
		});
		expect(readOpenMarchShow(show).success).toBe(false);
	});
});

describe("readers and writers", () => {
	const broken = changed((s) => {
		s.props.items[3].rings[0].points[0] = [0.502, 0.1];
	});

	it("parseOpenMarchSchema and safeParseOpenMarchSchema read as a reader", () => {
		expect(labels(parseOpenMarchSchema(JSON.stringify(broken)))).toHaveLength(
			3,
		);
		const safe = safeParseOpenMarchSchema(JSON.stringify(broken));
		expect(safe.success && labels(safe.data)).toHaveLength(3);
	});

	it("fromOpenMarchSchemaFile reads as a reader", async () => {
		const bytes = new TextEncoder().encode(JSON.stringify(broken));
		const show = await fromOpenMarchSchemaFile(bytes.buffer as ArrayBuffer);
		expect(labels(show)).toHaveLength(3);
		// and a written file round-trips
		const written = await toOpenMarchFile(show, { compressed: true });
		const back = await fromOpenMarchSchemaFile(written.buffer as ArrayBuffer);
		expect(labels(back)).toHaveLength(3);
	});

	it("safeValidateOpenMarchData still refuses, so a writer catches its mistake", () => {
		expect(safeValidateOpenMarchData(broken).success).toBe(false);
	});
});
