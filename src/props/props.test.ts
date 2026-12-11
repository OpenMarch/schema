/**
 * Props in a `.om` show: the optional `props` field, its rules (PR-1 to PR-4, and TR-1 to TR-3 for its tracks),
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
		const [tarp, platform] = OpenMarchSchema.parse(example).props
			?.items as Prop[];
		expect(tarp?.size[0]?.easeTicks).toBe(0);
		expect(tarp?.rings[0]?.closed).toBe(true);
		expect(tarp).not.toHaveProperty("underPerformers");
		expect(platform?.fillRgba).toBeUndefined();
	});

	it("drops keys it doesn't know on a prop, so later versions can add them", () => {
		const show = OpenMarchSchema.parse(
			withProps((p) => {
				p.items[0].heightSteps = 2;
				p.items[0].rings[0].curve = "later";
			}),
		);
		expect(show.props?.items[0]).not.toHaveProperty("heightSteps");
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
			"TR-1",
			"no size keys",
			(p) => {
				p.items[0].size = [];
			},
		],
		[
			"TR-1",
			"an empty facing track",
			(p) => {
				p.items[0].facing = [];
			},
		],
		[
			"TR-2",
			"ticks that don't increase",
			(p) => {
				p.items[0].size[1].tick = 0;
			},
		],
		[
			"TR-2",
			"a part tick",
			(p) => {
				p.items[0].size[0].tick = 0.5;
			},
		],
		[
			"TR-3",
			"an ease on the first key",
			(p) => {
				p.items[0].size[0].easeTicks = 480;
			},
		],
		[
			"TR-3",
			"an ease longer than the gap",
			(p) => {
				p.items[0].size[1].easeTicks = 4321;
			},
		],
		[
			"PR-2",
			"no rings",
			(p) => {
				p.items[0].rings = [];
			},
		],
		[
			"PR-2",
			"a point outside the box",
			(p) => {
				p.items[2].rings[0].points[0] = [0.6, 0];
			},
		],
		[
			"PR-2",
			"a closed ring of two points",
			(p) => {
				p.items[0].rings[0].points = [
					[0, 0],
					[0.5, 0.5],
				];
			},
		],
		[
			"PR-3",
			"a coordinate for no prop",
			(p) => {
				p.coordinates[0].propId = "9";
			},
		],
		[
			"PR-3",
			"two coordinates on one page",
			(p) => {
				p.coordinates[1].pageId = "1";
			},
		],
		[
			"PR-4",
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

	it("PR-2 lets a point through that is a rounding error outside the box", () => {
		expect(
			rulesOf(
				withProps((p) => {
					p.items[2].rings[0].points[0] = [-0.5000000000000001, 0.5];
				}),
			),
		).toEqual([]);
	});

	it("an open ring may have two points", () => {
		expect(
			rulesOf(
				withProps((p) => {
					p.items[2].rings[0] = {
						closed: false,
						points: [
							[-0.5, 0],
							[0.5, 0],
						],
					};
				}),
			),
		).toEqual([]);
	});

	it("PR-3: strict validation refuses a prop with no coordinate on a page", () => {
		const missing = withProps((p) => {
			p.coordinates = p.coordinates.filter(
				(c: { propId: string; pageId: string }) =>
					!(c.propId === "4" && c.pageId === "2"),
			);
		});
		expect(rulesOf(missing)).toContain("PR-3");
	});

	it("PR-3: strict validation refuses a coordinate on a page that isn't in the show", () => {
		const extra = withProps((p) => {
			p.coordinates.push({ propId: "1", pageId: "9", xSteps: 0, ySteps: 0 });
		});
		expect(rulesOf(extra)).toContain("PR-3");
	});

	it("refuses a size of 0", () => {
		expect(
			rulesOf(
				withProps((p) => {
					p.items[0].size[0].widthSteps = 0;
				}),
			),
		).not.toEqual([]);
	});
});

describe("reading a prop at a tick (PR-R)", () => {
	const show = OpenMarchSchema.parse(example);
	const [tarp, platform, backdrop, marimba] = (show.props?.items ??
		[]) as unknown as [Prop, Prop, Prop, Prop];

	it("grows at an even speed over easeTicks, landing on the key's tick", () => {
		expect(propStateAt(tarp, 0).depthSteps).toBe(8);
		expect(propStateAt(tarp, 2400).depthSteps).toBe(8);
		expect(propStateAt(tarp, 3360).depthSteps).toBe(12);
		expect(propStateAt(tarp, 4320).depthSteps).toBe(16);
		expect(propStateAt(tarp, 99999).depthSteps).toBe(16);
	});

	it("turns the same way, and faces front without a facing track", () => {
		expect(propStateAt(platform, 4320).facingDegrees).toBe(0);
		expect(propStateAt(platform, 6240).facingDegrees).toBe(45);
		expect(propStateAt(platform, 8160).facingDegrees).toBe(90);
		expect(propStateAt(tarp, 0).facingDegrees).toBe(0);
	});

	it("is shown unless a visible key hides it", () => {
		expect(propStateAt(backdrop, 0).visible).toBe(false);
		expect(propStateAt(backdrop, 4319).visible).toBe(false);
		expect(propStateAt(backdrop, 4320).visible).toBe(true);
		expect(propStateAt(tarp, 0).visible).toBe(true);
	});

	it("a footprint may have several rings", () => {
		expect(marimba.rings).toHaveLength(2);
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
