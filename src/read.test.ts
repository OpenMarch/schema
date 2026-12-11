/**
 * Reading a show leniently: a broken prop, prop track, prop coordinate, prop
 * exact path, performer track entry or performer's exact paths is skipped and
 * listed, and the rest of the show is read. Everything else still refuses the show, and writers still
 * check strictly.
 */
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import {
	fromOpenMarchSchemaFile,
	OpenMarchSchema,
	parseOpenMarchSchema,
	readOpenMarchShow,
	safeParseOpenMarchSchema,
	safeValidateOpenMarchData,
	skipBrokenParts,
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
		expect(result.fileSchemaVersion).toBe("0.4.0");
	});

	it("every example reads exactly as parsing the whole show (exact paths parsed once)", () => {
		const dir = new URL("../examples/", import.meta.url);
		for (const name of readdirSync(dir).filter((f) => f.endsWith(".om"))) {
			const raw = JSON.parse(readFileSync(new URL(name, dir), "utf8"));
			const whole = OpenMarchSchema.parse(skipBrokenParts(raw).data);
			// same values and the same key order, as JSON
			expect(JSON.stringify(read(raw).data), name).toBe(JSON.stringify(whole));
		}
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

	it("a missing field skips the prop, and the skip names it", () => {
		const result = read(
			changed((s) => {
				delete s.props.items[1].rings;
			}),
		);
		expect(labels(result.data)).toEqual(["Tarp", "Backdrop", "Marimba 1"]);
		expect(result.skipped).toHaveLength(1);
		expect(result.skipped[0]).toMatchObject({
			path: ["props", "items", 1],
			id: "2",
			label: "P1",
		});
	});

	it("a color it can't read is dropped; the prop is kept", () => {
		const result = read(
			changed((s) => {
				s.props.items[2].fillRgba = "#2a5aa0";
			}),
		);
		expect(labels(result.data)).toContain("Backdrop");
		expect(result.data.props?.items[2]?.fillRgba).toBeUndefined();
		expect(result.skipped[0]?.path).toEqual(["props", "items", 2, "fillRgba"]);
	});

	it("a color with spaces, as OpenMarch writes it, is read", () => {
		const result = read(example);
		expect(result.data.props?.items[0]?.fillRgba).toBe(
			"rgba(40, 90, 160, 0.6)",
		);
	});

	it("a prop missing a page's coordinate is skipped (PR-3)", () => {
		const result = read(
			changed((s) => {
				s.props.coordinates = s.props.coordinates.filter(
					(c: { propId: string; pageId: string }) =>
						!(c.propId === "4" && c.pageId === "2"),
				);
			}),
		);
		expect(labels(result.data)).not.toContain("Marimba 1");
		expect(result.skipped[0]).toMatchObject({
			label: "Marimba 1",
			message: expect.stringContaining("PR-3"),
		});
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
	it("a broken coordinate is skipped, and its prop then lacks that page", () => {
		const result = read(
			changed((s) => {
				s.props.coordinates[0].xSteps = "far";
			}),
		);
		expect(result.skipped.map((p) => p.path)).toEqual([
			["props", "coordinates", 0],
			["props", "items", 0],
		]);
		expect(labels(result.data)).not.toContain("Tarp");
	});

	it("a coordinate for a prop that isn't in the file is listed", () => {
		const result = read(
			changed((s) => {
				s.props.coordinates.push({
					propId: "99",
					pageId: "1",
					xSteps: 0,
					ySteps: 0,
				});
			}),
		);
		expect(result.skipped).toHaveLength(1);
		expect(result.skipped[0]?.message).toContain("PR-3");
	});

	it("a coordinate on a page that isn't in the show is listed", () => {
		const result = read(
			changed((s) => {
				s.props.coordinates.push({
					propId: "1",
					pageId: "9",
					xSteps: 0,
					ySteps: 0,
				});
			}),
		);
		expect(labels(result.data)).toContain("Tarp");
		expect(result.skipped[0]?.message).toContain("page 9");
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
		// it names the prop, so a reader can say whose path is gone
		expect(result.skipped[0]).toMatchObject({ id: "2", label: "P1" });
	});

	it("a broken coordinate names its prop", () => {
		const result = read(
			changed((s) => {
				s.props.coordinates[0].xSteps = "far";
			}),
		);
		const propId = example.props.coordinates[0].propId;
		expect(result.skipped[0]).toMatchObject({
			path: ["props", "coordinates", 0],
			id: propId,
		});
	});
});

describe("a prop's exact paths", () => {
	const twoPaths = (change: (paths: unknown[]) => void) =>
		changed((s) => {
			const first = s.props.exactPaths[0];
			const second = structuredClone(first);
			second.startTick = 8160;
			second.endTick = 12000;
			second.path.from = [8, 10];
			second.path.shapes = [{ kind: "points", points: [[8, 12]] }];
			s.props.exactPaths = [first, second];
			change(s.props.exactPaths);
		});

	it("one broken entry is skipped; the prop's other paths are kept", () => {
		const result = read(
			twoPaths((paths) => {
				(paths[0] as { endTick: number }).endTick = 1;
			}),
		);
		expect(result.data.props?.exactPaths).toHaveLength(1);
		expect(result.data.props?.exactPaths?.[0]?.startTick).toBe(8160);
		expect(result.skipped[0]?.path).toEqual(["props", "exactPaths", 0]);
	});

	it("of two that overlap, the later one is skipped", () => {
		const result = read(
			twoPaths((paths) => {
				const second = paths[1] as { startTick: number; endTick: number };
				second.startTick = 6000;
				second.endTick = 9840;
			}),
		);
		expect(result.data.props?.exactPaths).toHaveLength(1);
		expect(result.skipped[0]?.message).toContain("EP-P3");
	});

	it("keeps the paths in their order", () => {
		const show = twoPaths((paths) => paths.reverse());
		expect(read(show).data.props?.exactPaths?.map((p) => p.startTick)).toEqual([
			8160, 4320,
		]);
	});

	it("a path for a prop that isn't in the file is listed", () => {
		const result = read(
			changed((s) => {
				s.props.exactPaths[0].marcherId = "99";
			}),
		);
		expect(result.skipped[0]?.message).toContain("PR-4");
		expect(result.skipped[0]?.id).toBe("99");
		expect(result.skipped[0]?.label).toBeUndefined();
	});

	it("a skipped path names its prop and label", () => {
		const result = read(
			twoPaths((paths) => {
				const second = paths[1] as { startTick: number; endTick: number };
				second.startTick = 6000;
				second.endTick = 9840;
			}),
		);
		expect(result.skipped[0]).toMatchObject({ id: "2", label: "P1" });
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

describe("performer visibility", () => {
	it("a broken visible entry is skipped; that performer is shown", () => {
		const result = read(
			changed((s) => {
				s.visible[0].keys[0].visible = "no";
			}),
		);
		expect(result.data.visible).toEqual([]);
		expect(result.skipped[0]).toMatchObject({ path: ["visible", 0], id: "3" });
	});
});

describe("a performer's exact paths", () => {
	const exactPaths = () =>
		JSON.parse(
			readFileSync(
				new URL("../examples/exact-paths.om", import.meta.url),
				"utf8",
			),
		);
	const ids = (show: { exactPaths?: { marcherId: string }[] }) =>
		show.exactPaths?.map((e) => e.marcherId);

	it("one that breaks a rule skips every path of that performer, and the show is read", () => {
		const raw = exactPaths();
		const before = ids(raw);
		expect(before?.filter((id: string) => id === "1")).toHaveLength(2);
		raw.exactPaths[0].endTick = 1; // EP-P2, marcher 1's first path
		const result = read(raw);
		// marcher 1 walks straight lines; marcher 2 keeps both paths
		expect(ids(result.data)).toEqual(
			before?.filter((id: string) => id !== "1"),
		);
		expect(result.skipped).toHaveLength(2);
		expect(result.skipped[0]).toMatchObject({
			path: ["exactPaths", 0],
			id: "1",
		});
		expect(result.skipped[0]?.message).toContain("EP-P2");
		expect(result.skipped[1]?.id).toBe("1");
		// strict validation still refuses it, so a writer catches its mistake
		expect(safeValidateOpenMarchData(raw).success).toBe(false);
		// and the readers that don't list what they skip read it too
		expect(ids(parseOpenMarchSchema(JSON.stringify(raw)))).toEqual(
			ids(result.data),
		);
	});

	it("two of one performer's paths that overlap in time skip that performer's paths", () => {
		const raw = exactPaths();
		const second = raw.exactPaths.find(
			(e: { marcherId: string }) => e.marcherId === "2",
		);
		raw.exactPaths.push({
			...structuredClone(second),
			startTick: second.startTick + 480,
			endTick: second.endTick + 480,
		});
		const result = read(raw);
		expect(ids(result.data)).not.toContain("2");
		expect(result.skipped.some((p) => p.message.includes("EP-P3"))).toBe(true);
		expect(result.skipped.every((p) => p.id === "2")).toBe(true);
	});

	it("an unknown shape kind or a path that isn't an object is skipped", () => {
		const raw = exactPaths();
		raw.exactPaths[0].path.shapes[0].kind = "spline";
		raw.exactPaths.push(7);
		const result = read(raw);
		expect(ids(result.data)).not.toContain("1");
		expect(result.skipped.at(-1)).toMatchObject({ path: ["exactPaths", 4] });
	});

	it("a field that isn't a list is dropped", () => {
		const raw = exactPaths();
		raw.exactPaths = { not: "a list" };
		const result = read(raw);
		expect(result.data.exactPaths).toBeUndefined();
		expect(result.skipped).toEqual([
			{ path: ["exactPaths"], message: "exactPaths must be a list" },
		]);
	});
});

describe("a page's counts", () => {
	it("a broken one is skipped, keeping the page", () => {
		const show = changed((s) => {
			s.pages[1].counts = 8;
			s.pages[2].counts = -1;
		});
		const result = read(show);
		expect(result.data.pages[1]?.counts).toBe(8);
		expect(result.data.pages[2]).not.toHaveProperty("counts");
		expect(result.skipped).toEqual([
			{ path: ["pages", 2, "counts"], id: "3", message: expect.any(String) },
		]);
		// a writer refuses it
		expect(safeValidateOpenMarchData(show).success).toBe(false);
	});

	it("one that isn't a whole number is skipped", () => {
		for (const counts of [2.5, "8", null]) {
			const show = changed((s) => {
				s.pages[2].counts = counts;
			});
			const result = read(show);
			expect(result.data.pages[2]).not.toHaveProperty("counts");
			expect(result.skipped).toHaveLength(1);
		}
	});
});

describe("what still refuses the whole show", () => {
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
