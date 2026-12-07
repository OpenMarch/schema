/**
 * Props in a `.om` show: the optional `props` field, its rules (PR-1 to PR-6),
 * old files and old readers, reading a prop at a tick (PR-R), and the example
 * file.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import {
	createExactPathReader,
	OpenMarchSchema,
	type Prop,
	propStateAt,
	SCHEMA_VERSION,
	safeValidateOpenMarchData,
} from "../index";

const example = JSON.parse(
	readFileSync(new URL("../../examples/props.om", import.meta.url), "utf8"),
);

/** The example show with its props changed. */
const withProps = (change: (props: typeof example.props) => void) => {
	const show = structuredClone(example);
	change(show.props);
	return show;
};

const rulesOf = (data: unknown) => {
	const result = safeValidateOpenMarchData(data);
	if (result.success) return [];
	return result.error.issues.map(
		(i) => (i as { params?: { rule?: string } }).params?.rule ?? i.message,
	);
};

describe("the props field", () => {
	it("the schema version is bumped for it", () => {
		expect(SCHEMA_VERSION).toBe("0.4.0");
	});

	it("is optional: a show without it is valid, as before", () => {
		const { props: _, ...old } = example;
		expect(rulesOf(old)).toEqual([]);
		expect(OpenMarchSchema.parse(old).props).toBeUndefined();
	});

	it("the example file is valid and keeps props apart from performers", () => {
		expect(rulesOf(example)).toEqual([]);
		const show = OpenMarchSchema.parse(example);
		expect(show.props?.items.map((p) => p.label)).toEqual([
			"Tarp",
			"P1",
			"Backdrop",
			"Marimba 1",
		]);
		expect(show.performers).toHaveLength(example.performers.length);
		expect(show.coordinates).toHaveLength(example.coordinates.length);
	});

	it("fills in the defaults", () => {
		const tarp = OpenMarchSchema.parse(example).props?.items[0];
		expect(tarp?.outline[0]).toMatchObject({ easeTicks: 0, heightSteps: 0 });
	});
});

describe("rules", () => {
	const cases: [string, string, (props: typeof example.props) => void][] = [
		[
			"PR-1",
			"two props with one id",
			(p) => {
				p.items[1].id = "1";
			},
		],
		[
			"PR-2",
			"no outline keys",
			(p) => {
				p.items[0].outline = [];
			},
		],
		[
			"PR-2",
			"ticks that don't increase",
			(p) => {
				p.items[0].outline[1].tick = 0;
			},
		],
		[
			"PR-2",
			"a part tick",
			(p) => {
				p.items[0].outline[0].tick = 0.5;
			},
		],
		[
			"PR-3",
			"an ease on the first key",
			(p) => {
				p.items[0].outline[0].easeTicks = 480;
			},
		],
		[
			"PR-3",
			"an ease longer than the gap",
			(p) => {
				p.items[0].outline[1].easeTicks = 4321;
			},
		],
		[
			"PR-4",
			"a point outside the box",
			(p) => {
				p.items[2].outline[0].shape.points[0] = [0.6, 0];
			},
		],
		[
			"PR-4",
			"a closed shape of two points",
			(p) => {
				p.items[2].outline[0].shape = {
					kind: "points",
					points: [
						[0, 0],
						[0.5, 0.5],
					],
				};
			},
		],
		[
			"PR-5",
			"a coordinate for no prop",
			(p) => {
				p.coordinates[0].propId = "9";
			},
		],
		[
			"PR-5",
			"two coordinates on one page",
			(p) => {
				p.coordinates[1].pageId = "1";
			},
		],
		[
			"PR-6",
			"an exact path for no prop",
			(p) => {
				p.exactPaths[0].marcherId = "9";
			},
		],
		[
			"EP-P2",
			"an exact path that breaks the exact path rules",
			(p) => {
				p.exactPaths[0].endTick = 1;
			},
		],
	];
	for (const [rule, name, change] of cases)
		it(`${rule}: ${name}`, () => {
			expect(rulesOf(withProps(change))).toContain(rule);
		});

	it("PR-4 lets a point through that is a rounding error outside the box", () => {
		expect(
			rulesOf(
				withProps((p) => {
					p.items[2].outline[0].shape.points[0] = [-0.5000000000000001, 0.5];
				}),
			),
		).toEqual([]);
	});

	it("PR-2: an empty facing track on a prop", () => {
		expect(
			rulesOf(
				withProps((p) => {
					p.items[0].facing = [];
				}),
			),
		).toContain("PR-2");
	});

	it("refuses a size of 0", () => {
		expect(
			rulesOf(
				withProps((p) => {
					p.items[0].outline[0].widthSteps = 0;
				}),
			),
		).not.toEqual([]);
	});
});

describe("reading a prop at a tick (PR-R)", () => {
	const show = OpenMarchSchema.parse(example);
	const [tarp, platform, backdrop] = show.props?.items as Prop[];

	it("grows at an even speed over easeTicks, landing on the key's tick", () => {
		expect(propStateAt(tarp as Prop, 0)?.depthSteps).toBe(8);
		expect(propStateAt(tarp as Prop, 2400)?.depthSteps).toBe(8);
		expect(propStateAt(tarp as Prop, 3360)?.depthSteps).toBe(12);
		expect(propStateAt(tarp as Prop, 4320)?.depthSteps).toBe(16);
		expect(propStateAt(tarp as Prop, 99999)?.depthSteps).toBe(16);
	});

	it("turns the same way", () => {
		expect(propStateAt(platform as Prop, 4320)?.facingDegrees).toBe(0);
		expect(propStateAt(platform as Prop, 6240)?.facingDegrees).toBe(45);
		expect(propStateAt(platform as Prop, 8160)?.facingDegrees).toBe(90);
		expect(propStateAt(tarp as Prop, 0)?.facingDegrees).toBe(0);
	});

	it("switches shape when the ease starts, not when it lands", () => {
		const prop: Prop = {
			...(tarp as Prop),
			outline: [
				{ ...(tarp as Prop).outline[0], shape: { kind: "rectangle" } },
				{ ...(tarp as Prop).outline[1], shape: { kind: "ellipse" } },
			] as Prop["outline"],
		};
		expect(propStateAt(prop, 2400)?.shape.kind).toBe("rectangle");
		expect(propStateAt(prop, 2401)?.shape.kind).toBe("ellipse");
		expect(propStateAt(prop, 4320)?.shape.kind).toBe("ellipse");
	});

	it("is off the field before its first outline key", () => {
		expect(propStateAt(backdrop as Prop, 479)).toBeUndefined();
		expect(propStateAt(backdrop as Prop, 480)).toBeDefined();
	});

	it("is shown unless a visible key hides it", () => {
		expect(propStateAt(backdrop as Prop, 480)?.visible).toBe(false);
		expect(propStateAt(backdrop as Prop, 4320)?.visible).toBe(true);
		expect(propStateAt(tarp as Prop, 0)?.visible).toBe(true);
	});

	it("moves with the show's exact path reader", () => {
		const reader = createExactPathReader({
			pages: show.pages,
			exactPaths: show.props?.exactPaths,
		});
		expect(reader.positionAt("2", 4320)).toEqual([-8, 10]);
		const middle = reader.positionAt("2", 6240);
		expect(middle?.[0]).toBeCloseTo(0);
		expect(middle?.[1]).toBeCloseTo(14);
		// no path on the page into set 2: a straight line between sets
		expect(reader.positionAt("2", 960)).toBeUndefined();
	});
});
