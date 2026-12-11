import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import {
	buildFixture,
	EXAMPLES_DIR,
	exampleShows,
	FIXTURES_DIR,
	fixtureName,
	jsonCopyName,
	readExample,
	readExampleFile,
	type ShowStateFixture,
	tellingMoments,
} from "../../scripts/show-state-fixtures";
import { facingAt } from "../facing/facing";
import { DEFAULT_PROP_FILL, propStateAt } from "../props/props";
import { fileSchemaVersionOf, readOpenMarchShow } from "../read";
import { SCHEMA_VERSION } from "../schema";
import { linearAt, steppedAt } from "../tracks/tracks";
import type { OpenMarchShowData } from "../types";
import { visibleAt } from "../visible/visible";
import {
	beatStartsMs,
	beatTimeAtTick,
	lastPageEndTick,
	linearTrackAt,
	PAGE_SWITCH_EARLY_MS,
	pageAtTimeMs,
	pageTimesMs,
	steppedTrackAt,
	straightLineByTimeAt,
	straightLinesInTicks,
	tickAtBeatTime,
} from "./maths";
import {
	createShowStateReader,
	type ShowState,
	showStateAt,
} from "./showState";

const TOLERANCE = 1e-9;

/** `actual` matches `expected`, numbers within the tolerance; the path says where not */
function expectClose(actual: unknown, expected: unknown, path = "") {
	if (typeof expected === "number") {
		expect(typeof actual, path).toBe("number");
		const diff = Math.abs((actual as number) - expected);
		if (!(diff <= TOLERANCE))
			throw new Error(
				`${path}: ${actual} is not within ${TOLERANCE} of ${expected}`,
			);
		return;
	}
	if (Array.isArray(expected)) {
		expect(Array.isArray(actual), path).toBe(true);
		expect((actual as unknown[]).length, path).toBe(expected.length);
		expected.forEach((e, i) => {
			expectClose((actual as unknown[])[i], e, `${path}[${i}]`);
		});
		return;
	}
	if (expected && typeof expected === "object") {
		const a = actual as Record<string, unknown>;
		expect(Object.keys(a).sort(), path).toEqual(Object.keys(expected).sort());
		for (const [key, e] of Object.entries(expected))
			expectClose(a[key], e, `${path}.${key}`);
		return;
	}
	expect(actual, path).toEqual(expected);
}

const readFixture = (example: string): ShowStateFixture =>
	JSON.parse(readFileSync(new URL(fixtureName(example), FIXTURES_DIR), "utf8"));

const performer = (state: ShowState, id: number) => {
	const found = state.performers.find((p) => p.id === id);
	if (!found) throw new Error(`no performer ${id}`);
	return found;
};
const prop = (state: ShowState, id: string) => {
	const found = state.props.find((p) => p.id === id);
	if (!found) throw new Error(`no prop ${id}`);
	return found;
};

describe("the fixtures", () => {
	test("every example show has one, and a JSON copy", () => {
		expect(exampleShows().length).toBeGreaterThanOrEqual(5);
		for (const example of exampleShows())
			expect(
				readFileSync(new URL(jsonCopyName(example), EXAMPLES_DIR), "utf8"),
				`${example}: run bun run generate-fixtures`,
			).toBe(readFileSync(new URL(example, EXAMPLES_DIR), "utf8"));
		for (const example of exampleShows())
			expect(
				existsSync(new URL(fixtureName(example), FIXTURES_DIR)),
				example,
			).toBe(true);
	});

	for (const example of exampleShows())
		test(`showStateAt matches fixtures/show-state/${fixtureName(example)}`, () => {
			const fixture = readFixture(example);
			const { show, fileSchemaVersion } = readExampleFile(example);
			expect(fixture.source).toBe(`examples/${example}`);
			expect(fixture.straightLines).toBe(
				straightLinesInTicks(fileSchemaVersion) ? "ticks" : "time",
			);
			// the fixture covers today's telling moments
			expect(fixture.moments).toEqual(tellingMoments(show));
			expect(fixture.states).toHaveLength(fixture.moments.length);
			fixture.moments.forEach(({ tick }, i) => {
				expectClose(
					showStateAt(show, tick, { fileSchemaVersion }),
					fixture.states[i],
					`${example}@${tick}`,
				);
			});
			// and regenerating gives the same file
			expectClose(buildFixture(example), fixture, example);
		});

	test("cover the moments the format cares about", () => {
		const why = exampleShows().flatMap((example) =>
			readFixture(example).moments.flatMap((m) => m.why),
		);
		for (const kind of [
			"show start",
			"starts",
			"mid-move",
			"inside a",
			"before performer",
			"key",
			"after the last page",
		])
			expect(
				why.some((w) => w.includes(kind)),
				kind,
			).toBe(true);
	});
});

describe("showStateAt, checked by hand", () => {
	test("exact paths: a half circle, a hold inside a path, and straight lines", () => {
		const show = readExample("exact-paths.om");
		// marcher 1's half circle from (-8, 20) to (8, 20) bows toward the back:
		// half way it is on top of the circle, radius 8 around (0, 20)
		const half = showStateAt(show, 2400);
		expect(performer(half, 1).xSteps).toBeCloseTo(0, 12);
		expect(performer(half, 1).ySteps).toBeCloseTo(28, 12);
		// marcher 3 has no exact path: a straight line, half way from (-16, 30) to (-16, 40)
		expect(performer(half, 3)).toEqual({
			id: 3,
			xSteps: -16,
			ySteps: 35,
			facingDegrees: 0,
			visible: true,
		});
		// marcher 1 holds 2 counts on set 2, then walks 8 steps over 3 counts:
		// 320 ticks into the walk is 2/9 of the way to (16, 28)
		const walk = performer(showStateAt(show, 5600), 1);
		expect(walk.xSteps).toBeCloseTo(8 + 16 / 9, 12);
		expect(walk.ySteps).toBeCloseTo(20 + 16 / 9, 12);
		// marcher 2 stands on set 2 for the 4 counts no path covers
		const stand = performer(showStateAt(show, 5000), 2);
		expect([stand.xSteps, stand.ySteps]).toEqual([0, 50]);
	});

	test("from 0.4.0, straight lines go at a steady speed in ticks, across a tempo change", () => {
		const show = readExample("fallbacks.om");
		expect(show.omSchemaVersion).toBe("0.4.0");
		// into set 3: 4 counts at 120, then 4 at 60; half the counts is half the way
		expect(performer(showStateAt(show, 6240), 1)).toMatchObject({
			xSteps: 8,
			ySteps: 28,
		});
	});

	test("before 0.4.0, straight lines go at a steady speed in playback time, as phones drew them", () => {
		const show = readExample("straight-lines.om");
		expect(show.omSchemaVersion).toBe("0.2.0");
		// into set 3: 4 counts at 120 (2 s), then 4 at 60 (4 s); half the
		// counts is 2 of the 6 seconds, a third of the way from (8, 20) to (8, 36)
		const p = performer(showStateAt(show, 6240), 1);
		expect(p.xSteps).toBe(8);
		expect(p.ySteps).toBeCloseTo(20 + 16 / 3, 12);
		// three quarters of the counts (beat 15) is 4 of the 6 seconds
		expect(performer(showStateAt(show, 15 * 480), 1).ySteps).toBeCloseTo(
			20 + (16 * 4) / 6,
			12,
		);
		// the version alone decides: the same show marked 0.4.0 walks in ticks,
		// and with no version the older rule applies
		expect(
			performer(showStateAt({ ...show, omSchemaVersion: "0.4.0" }, 6240), 1)
				.ySteps,
		).toBe(28);
		const { omSchemaVersion: _, ...unversioned } = show;
		expect(performer(showStateAt(unversioned, 6240), 1).ySteps).toBeCloseTo(
			20 + 16 / 3,
			12,
		);
		const newer = readExample("fallbacks.om");
		expect(
			performer(showStateAt({ ...newer, omSchemaVersion: "0.3.0" }, 6240), 1)
				.ySteps,
		).toBeCloseTo(20 + 16 / 3, 12);
	});

	test("a file with no omSchemaVersion walks as an older one, though the reader fills in the current version", () => {
		const raw = JSON.parse(
			readFileSync(new URL("no-version.om", EXAMPLES_DIR), "utf8"),
		);
		expect("omSchemaVersion" in raw).toBe(false);
		expect(fileSchemaVersionOf(raw)).toBeUndefined();
		const read = readOpenMarchShow(raw);
		if (!read.success) throw read.error;
		// the parsed show says the schema's default...
		expect(read.data.omSchemaVersion).toBe(SCHEMA_VERSION);
		// ...while the read result keeps what the file carried
		expect(read.fileSchemaVersion).toBeUndefined();
		// with the read result, playback time (a third of the way, as phones drew it)
		expect(performer(showStateAt(read.data, 6240, read), 1).ySteps).toBeCloseTo(
			20 + 16 / 3,
			12,
		);
		expect(
			performer(createShowStateReader(read.data, read).stateAt(6240), 1).ySteps,
		).toBeCloseTo(20 + 16 / 3, 12);
		// without it, only the parsed default is left: ticks (the trap the option avoids)
		expect(performer(showStateAt(read.data, 6240), 1).ySteps).toBe(28);
		// the option wins over the parsed version either way
		expect(
			performer(showStateAt(read.data, 6240, { fileSchemaVersion: "0.4.0" }), 1)
				.ySteps,
		).toBe(28);
		// and it draws exactly as the same show marked 0.2.0
		const fixture = readFixture("no-version.om");
		expect(fixture.straightLines).toBe("time");
		expect(fixture.states).toEqual(readFixture("straight-lines.om").states);
		// a version that isn't a string isn't one
		expect(fileSchemaVersionOf({ omSchemaVersion: 4 })).toBeUndefined();
		expect(fileSchemaVersionOf(null)).toBeUndefined();
		expect(fileSchemaVersionOf({ omSchemaVersion: "0.4.0" })).toBe("0.4.0");
	});

	test("which versions walk in ticks", () => {
		for (const version of ["0.4.0", "0.4.0-next.1", "0.4.7", "0.10.0", "1.0.0"])
			expect(straightLinesInTicks(version), version).toBe(true);
		for (const version of [
			"0.3.0",
			"0.3.9",
			"0.2.0",
			"0.1.0",
			"",
			"abc",
			"0.4",
			undefined,
		])
			expect(straightLinesInTicks(version), String(version)).toBe(false);
	});

	test("before 0.4.0, the walks follow the page durations, as phones draw them", () => {
		// tempo-durations.om: 120 bpm, then 60 on beats 13 to 20, then 120; the
		// page durations count the slow beats from beat 12 (as a hand-edited file
		// did), so the walk into set 3 lasts 6.5 s and into set 4 5.5 s, where the
		// tempo gives 6 s each. Phones time walks by the durations from 0 s at page 2.
		const { show, fileSchemaVersion } = readExampleFile("tempo-durations.om");
		expect(fileSchemaVersion).toBe("0.2.0");
		const at = (tick: number, id: number) =>
			performer(showStateAt(show, tick, { fileSchemaVersion }), id);
		// page 3, count 5 (tick 6720) is 7 s on the music clock: 3 of the walk's
		// 6.5 s, 13 steps at 2 steps a second (0.4615 of the way), as OTM draws it
		expect(at(6720, 1).xSteps).toBe(8);
		expect(at(6720, 1).ySteps).toBeCloseTo(26, 12);
		// page 4, count 2 (tick 9120) is 12 s: 1.5 of set 4's 5.5 s (0.2727)
		expect(at(9120, 1).xSteps).toBeCloseTo(5, 12);
		expect(at(9120, 1).ySteps).toBe(33);
		expect(at(9120, 2).xSteps).toBeCloseTo(19, 12);
		expect(at(9120, 2).ySteps).toBeCloseTo(43, 12);
		// page 4 starts on tick 8160 (10 s), but the walk into set 3 runs to 10.5 s
		// (a phone stepped here with Next page jumps to 10.5 s and shows set 3;
		// the rule follows the music clock, a limit the README states)
		expect(at(8160, 1).ySteps).toBeCloseTo(32, 12);
		expect(at(8160, 2)).toMatchObject({ xSteps: 16, ySteps: 40 });
		// ...and OTM moves on to the next walk 1 ms early, standing on set 3
		const beatMs = beatStartsMs(show.tempoSections);
		const early = tickAtBeatTime(beatMs, 10500 - PAGE_SWITCH_EARLY_MS / 2);
		expect(at(early, 1)).toMatchObject({ xSteps: 8, ySteps: 33 });
		// the last walk, 16 s to 20 s, agrees with the tempo; then on set 5
		expect(at(12000 + 960, 1).ySteps).toBeCloseTo(33 - 13 / 4, 12);
		expect(at(15840, 1)).toMatchObject({ xSteps: -3, ySteps: 20 });
		expect(at(50000, 1)).toMatchObject({ xSteps: -3, ySteps: 20 });
		// the same file marked 0.4.0 walks in ticks: half the counts, half the way
		expect(
			performer(showStateAt({ ...show, omSchemaVersion: "0.4.0" }, 6240), 1)
				.ySteps,
		).toBeCloseTo(26.5, 12);
	});

	test("OTM's page clock, step by step", () => {
		// page 1's duration isn't used; page 2 starts at 0 ms
		expect(pageTimesMs([3, 4, 6.5, 5.5])).toEqual([0, 4000, 10500, 16000]);
		expect(pageTimesMs([])).toEqual([]);
		const pages = [0, 4000, 4000, 8000];
		expect(pageAtTimeMs(pages, 0)).toBe(0);
		expect(pageAtTimeMs(pages, 3998)).toBe(0);
		// 1 ms early onto the next walk; walks starting together (a page with
		// no duration) give way to the last of them when their time comes
		expect(pageAtTimeMs(pages, 3999)).toBe(1);
		expect(pageAtTimeMs(pages, 4000)).toBe(2);
		expect(pageAtTimeMs(pages, 9000)).toBe(3);
		expect(pageAtTimeMs(pages, Number.NaN)).toBe(0);
		// a walk with no duration is done at once: on the third set at 4 s
		const out = [0, 0];
		const beatMs = beatStartsMs([{ tempo: 120, numberOfBeats: 24 }]);
		const xs = [0, 8, 16, 24];
		straightLineByTimeAt(pages, beatMs, xs, xs, 0, 9 * 480, out);
		expect(beatTimeAtTick(beatMs, 9 * 480)).toBe(4000);
		expect(out).toEqual([16, 16]);
		// before page 2's walk starts, on the first set
		straightLineByTimeAt(pages, beatMs, xs, xs, 0, 0, out);
		expect(out).toEqual([0, 0]);
	});

	test("the last page's walk lasts its duration, timed by the tempo", () => {
		const show = readExample("straight-lines.om");
		// set 4 starts on beat 17 and lasts 4 seconds at 60 bpm: 4 counts, to tick 10080
		expect(performer(showStateAt(show, 9120), 1)).toMatchObject({
			xSteps: 4,
			ySteps: 36,
		});
		expect(performer(showStateAt(show, 10080), 1)).toMatchObject({
			xSteps: 0,
			ySteps: 36,
		});
		expect(performer(showStateAt(show, 50000), 1)).toMatchObject({
			xSteps: 0,
			ySteps: 36,
		});
	});

	test("with the last page's counts, the last walk lasts them and then holds", () => {
		// last-move.om: set 3 starts on beat 9 with 8 counts, while its duration
		// runs 32 counts to the end of the music
		const { show, fileSchemaVersion } = readExampleFile("last-move.om");
		const read = { fileSchemaVersion };
		// half way: 4 of 8 counts, beat 13 (tick 6240)
		expect(performer(showStateAt(show, 6240, read), 1)).toMatchObject({
			xSteps: 8,
			ySteps: 28,
		});
		// arrives on count 8 (beat 17, tick 8160) and holds to the end
		for (const tick of [8160, 12000, 19680, 40000])
			expect(performer(showStateAt(show, tick, read), 1)).toMatchObject({
				xSteps: 8,
				ySteps: 36,
			});
		// a prop's straight line too
		expect(showStateAt(show, 6240, read).props[0]).toMatchObject({
			xSteps: 0,
			ySteps: 24,
		});
		// the same show without counts walks until the music ends
		const without = {
			...show,
			pages: show.pages.map(({ counts: _, ...page }) => page),
		};
		expect(performer(showStateAt(without, 8160, read), 1).ySteps).toBe(
			20 + 16 / 4,
		);
	});

	test("with counts, an exact path that runs past the last walk holds at its end", () => {
		const { show, fileSchemaVersion } = readExampleFile("last-move.om");
		const read = { fileSchemaVersion };
		// performer 2's path into set 3 now runs 8 counts longer, to beat 25
		const longer = {
			...show,
			exactPaths: show.exactPaths?.map((entry) => ({
				...entry,
				endTick: entry.endTick + 8 * 480,
				path: {
					...entry.path,
					keys: entry.path.keys.map((k, i) =>
						i === entry.path.keys.length - 1
							? { ...k, tick: k.tick + 8 * 480 }
							: k,
					),
				},
			})),
		};
		const atEnd = performer(showStateAt(longer, 8160, read), 2);
		for (const tick of [9120, 12000, 40000])
			expect(performer(showStateAt(longer, tick, read), 2)).toMatchObject({
				xSteps: atEnd.xSteps,
				ySteps: atEnd.ySteps,
			});
	});

	test("counts don't change an older file's walks, which phones time by durations", () => {
		const show = readExample("straight-lines.om");
		const withCounts = {
			...show,
			pages: show.pages.map((page, i, all) =>
				i === all.length - 1 ? { ...page, counts: 1 } : page,
			),
		};
		const old = { fileSchemaVersion: "0.2.0" };
		for (const tick of [8640, 9120, 9600, 10080])
			expect(showStateAt(withCounts, tick, old)).toEqual(
				showStateAt(show, tick, old),
			);
	});

	test("an older file: rotation_degrees is ignored, performerAppearance doesn't hide", () => {
		const show = readExample("straight-lines.om");
		// marcher 1 has rotation_degrees 90 on set 3: a reader that knows facing faces front
		expect(performer(showStateAt(show, 6240), 1).facingDegrees).toBe(0);
		// marcher 2's appearance says hidden on page 4: it is drawn, as phones always have
		const shown = performer(showStateAt(show, 8160), 2);
		expect(shown.visible).toBe(true);
		expect([shown.xSteps, shown.ySteps]).toEqual([16, 50]);
	});

	test("fallbacks: missing coordinates, appearance, and a last page longer than its walk", () => {
		const show = readExample("fallbacks.om");
		// marcher 3 has no coordinate on set 3: it keeps set 2's spot through that walk
		expect(performer(showStateAt(show, 6240), 3)).toMatchObject({
			xSteps: -16,
			ySteps: 38,
		});
		// and walks from there to set 4
		expect(performer(showStateAt(show, 12000), 3)).toMatchObject({
			xSteps: -8,
			ySteps: 38,
		});
		// marcher 4 has none on set 1: it stands on its first known spot until then
		expect(performer(showStateAt(show, 0), 4)).toMatchObject({
			xSteps: 20,
			ySteps: 10,
		});
		// marcher 5 has none at all: the center front
		expect(performer(showStateAt(show, 6240), 5)).toMatchObject({
			xSteps: 0,
			ySteps: 0,
		});
		// marcher 2's appearance says hidden on set 3: only a visible track hides
		expect(performer(showStateAt(show, 4320), 2).visible).toBe(true);
		// the last page lasts 8 counts (its duration, to the end of the music),
		// while OpenMarch's last move takes 4: marcher 2's exact path ends on
		// beat 21, marcher 1 (no path) walks on until beat 25
		const beat21 = showStateAt(show, 21 * 480);
		expect(performer(beat21, 2)).toMatchObject({ xSteps: 16, ySteps: 42 });
		expect(performer(beat21, 1)).toMatchObject({ xSteps: 4, ySteps: 36 });
		expect(performer(showStateAt(show, 25 * 480), 1)).toMatchObject({
			xSteps: 0,
			ySteps: 36,
		});
	});

	test("a show as OpenMarch exports it reads and places everyone", () => {
		const show = readExample("openmarch-export.om");
		expect(show.omSchemaVersion).toBe("0.4.0");
		const state = showStateAt(show, 41 * 480);
		expect(state.performers).toHaveLength(show.performers.length);
		expect(state.props).toHaveLength(show.props?.items.length ?? 0);
		// every last-page move has an exact path, ending 8 counts in
		for (const p of state.performers) {
			const end = performer(showStateAt(show, 49 * 480), p.id);
			const last = show.coordinates.find(
				(c) => c.marcherId === String(p.id) && c.pageId === "6",
			);
			expect(end.xSteps).toBeCloseTo(last?.xSteps as number, 9);
			expect(end.ySteps).toBeCloseTo(last?.ySteps as number, 9);
		}
	});

	test("facing and visible tracks", () => {
		const show = readExample("props.om");
		// marcher 1 turns to the back over the 2 counts before count 5:
		// two thirds of the way through, 120 degrees
		expect(performer(showStateAt(show, 2080), 1).facingDegrees).toBeCloseTo(
			120,
			12,
		);
		expect(performer(showStateAt(show, 2400), 1).facingDegrees).toBe(180);
		// marcher 2 faces side 2 throughout, from a key on tick 0
		expect(performer(showStateAt(show, 0), 2).facingDegrees).toBe(90);
		// marcher 3 is shown before its first key and hidden from set 2 on
		expect(performer(showStateAt(show, 4319), 3).visible).toBe(true);
		expect(performer(showStateAt(show, 4320), 3).visible).toBe(false);
	});

	test("props: order, color, size, visibility and center", () => {
		const show = readExample("props.om");
		const start = showStateAt(show, 0);
		expect(start.props.map((p) => p.id)).toEqual(["1", "2", "3", "4"]);
		expect(prop(start, "1").fill).toBe("rgba(40, 90, 160, 0.6)");
		expect(prop(start, "2").fill).toBe(DEFAULT_PROP_FILL);
		// the backdrop is hidden until set 2, but still placed
		expect(prop(start, "3")).toMatchObject({
			visible: false,
			xSteps: 0,
			ySteps: 60,
			widthSteps: 24,
			depthSteps: 4,
		});
		expect(prop(showStateAt(show, 4320), "3").visible).toBe(true);
		// the tarp grows from 8 to 16 deep over the 4 counts before set 2
		expect(prop(showStateAt(show, 3680), "1").depthSteps).toBeCloseTo(
			8 + (8 * 1280) / 1920,
			12,
		);
		// the platform walks straight into set 2 (its exact path starts at set 2)
		expect(prop(showStateAt(show, 2400), "2")).toMatchObject({
			xSteps: -12,
			ySteps: 10,
		});
		// and an arc into set 3, bending 0.25 × 16 toward the back half way
		const arc = prop(showStateAt(show, 6240), "2");
		expect(arc.xSteps).toBeCloseTo(0, 12);
		expect(arc.ySteps).toBeCloseTo(14, 12);
		expect(arc.facingDegrees).toBeCloseTo(45, 12);
	});

	test("a prop's rings are scaled, turned anticlockwise and moved to its center", () => {
		const show = readExample("props.om");
		// the round platform at set 3: center (8, 10), 4 × 4, facing side 2 (90)
		const platform = prop(showStateAt(show, 8160), "2");
		expect(platform.facingDegrees).toBe(90);
		const [right, , , , , , back] = platform.rings[0]?.points ?? [];
		// its own right, [0.5, 0], turns to the back: (8, 10 + 2)
		expect(right?.[0]).toBeCloseTo(8, 12);
		expect(right?.[1]).toBeCloseTo(12, 12);
		// its own back, [0, 0.5], turns to side 1 (the audience's left): (8 − 2, 10)
		expect(back?.[0]).toBeCloseTo(6, 12);
		expect(back?.[1]).toBeCloseTo(10, 12);
		// the marimba, facing front: two rings, each [x, y] × (4, 1.5) + (0, −4)
		const marimba = prop(showStateAt(show, 0), "4");
		expect(marimba.rings).toHaveLength(2);
		expect(marimba.rings[0]?.points[2]).toEqual([2, -4 + 0.1 * 1.5]);
		expect(marimba.rings[1]?.closed).toBe(true);
	});
});

/**
 * OpenMarch's own 2D drawing of a prop (`placeOutline` in the desktop app,
 * `apps/desktop/src/items/itemOutlines.ts`), copied here: y down the screen,
 * the Outline turned clockwise on screen by `rotation`, which is the facing
 * negated (`rotationOfFacing` in `propTurns.ts`). The file's points have y up
 * the field, so they are flipped in and the result flipped out.
 */
function desktopPlaced(
	points: readonly (readonly [number, number])[],
	width: number,
	depth: number,
	facing: number,
	cx: number,
	cy: number,
): [number, number][] {
	const rotation = facing === 0 ? 0 : -facing;
	const radians = (rotation * Math.PI) / 180;
	const cos = Math.cos(radians);
	const sin = Math.sin(radians);
	const center = { x: cx, y: -cy };
	return points.map(([px, py]) => {
		const p = { x: px * width, y: -py * depth };
		const screen = {
			x: center.x + p.x * cos - p.y * sin,
			y: center.y + p.x * sin + p.y * cos,
		};
		return [screen.x, -screen.y];
	});
}

test("props land and turn as OpenMarch draws them", () => {
	const show = readExample("props.om");
	const reader = createShowStateReader(show);
	for (const tick of [0, 2400, 5000, 6240, 6880, 8160]) {
		const state = reader.stateAt(tick);
		for (const [i, item] of (show.props?.items ?? []).entries()) {
			const placed = state.props[i];
			if (!placed) throw new Error("missing prop");
			item.rings.forEach((ring, r) => {
				expectClose(
					placed.rings[r]?.points,
					desktopPlaced(
						ring.points,
						placed.widthSteps,
						placed.depthSteps,
						placed.facingDegrees,
						placed.xSteps,
						placed.ySteps,
					),
					`${item.id}@${tick}`,
				);
			});
		}
	}
});

describe("the pure track readers", () => {
	test("agree with linearAt, steppedAt, facingAt, visibleAt and propStateAt", () => {
		const show = readExample("props.om");
		const ticks = Array.from({ length: 200 }, (_, i) => i * 47.5);
		for (const item of show.props?.items ?? []) {
			const facing = item.facing ?? [];
			const visible = item.visible ?? [];
			for (const tick of ticks) {
				const state = propStateAt(item, tick);
				expect(
					linearTrackAt(
						item.size.map((k) => k.tick),
						item.size.map((k) => k.easeTicks),
						item.size.map((k) => k.widthSteps),
						0,
						item.size.length,
						Number.NaN,
						tick,
					),
				).toBe(state.widthSteps);
				expect(
					linearTrackAt(
						facing.map((k) => k.tick),
						facing.map((k) => k.easeTicks),
						facing.map((k) => k.degrees),
						0,
						facing.length,
						0,
						tick,
					),
				).toBe(state.facingDegrees);
				expect(
					steppedTrackAt(
						visible.map((k) => k.tick),
						visible.map((k) => (k.visible ? 1 : 0)),
						0,
						visible.length,
						1,
						tick,
					) === 1,
				).toBe(state.visible);
			}
		}
		for (const entry of show.facing ?? [])
			for (const tick of ticks)
				expect(
					linearTrackAt(
						entry.keys.map((k) => k.tick),
						entry.keys.map((k) => k.easeTicks),
						entry.keys.map((k) => k.degrees),
						0,
						entry.keys.length,
						0,
						tick,
					),
				).toBe(facingAt(entry.keys, tick));
		for (const entry of show.visible ?? [])
			for (const tick of ticks)
				expect(
					steppedTrackAt(
						entry.keys.map((k) => k.tick),
						entry.keys.map((k) => (k.visible ? 1 : 0)),
						0,
						entry.keys.length,
						1,
						tick,
					) === 1,
				).toBe(visibleAt(entry.keys, tick));
	});

	test("read a track inside shared flat arrays", () => {
		// two tracks in one list: keys 0–1 and 2–3
		const ticks = [0, 960, 480, 1440];
		const eases = [0, 480, 0, 960];
		const values = [10, 20, 100, 200];
		const keys = [
			{ tick: 480, easeTicks: 0, v: 100 },
			{ tick: 1440, easeTicks: 960, v: 200 },
		];
		for (const tick of [0, 300, 480, 700, 1000, 1440, 2000])
			expect(linearTrackAt(ticks, eases, values, 2, 2, 0, tick)).toBe(
				linearAt(keys, tick, (k) => k.v, 0),
			);
		expect(steppedTrackAt(ticks, values, 2, 2, 7, 479)).toBe(7);
		expect(steppedTrackAt(ticks, values, 2, 2, 7, 480)).toBe(
			steppedAt(keys, 480, (k) => k.v, 7).value,
		);
		expect(linearTrackAt([], [], [], 0, 0, 5, 100)).toBe(5);
	});
});

describe("timing", () => {
	test("a tempo-0 first beat and none give the same ticks", () => {
		const withZero = beatStartsMs([
			{ tempo: 0, numberOfBeats: 1 },
			{ tempo: 120, numberOfBeats: 4 },
			{ tempo: 60, numberOfBeats: 4 },
		]);
		const without = beatStartsMs([
			{ tempo: 120, numberOfBeats: 4 },
			{ tempo: 60, numberOfBeats: 4 },
		]);
		expect(withZero).toEqual(without);
		// beat 5 (the first at 60) starts 2 s in; 2.5 s in is half way through it
		expect(tickAtBeatTime(without, 2500)).toBe(5.5 * 480);
		// a last page from beat 5 lasting 2 s ends 2 counts later
		expect(lastPageEndTick(without, 5 * 480, 2)).toBe(7 * 480);
		// past the music, beats keep the last one's length
		expect(lastPageEndTick(without, 9 * 480, 2)).toBe(11 * 480);
		expect(lastPageEndTick(without, 9 * 480, 0)).toBe(9 * 480);
		// counts win over the duration
		expect(lastPageEndTick(without, 9 * 480, 2, 8)).toBe(17 * 480);
		expect(lastPageEndTick(without, 9 * 480, 0, 0)).toBe(9 * 480);
	});
});

describe("reading shows", () => {
	test("pages are taken in startBeatIndex order, whatever the file's order", () => {
		const show = readExample("straight-lines.om");
		const shuffled = { ...show, pages: [...show.pages].reverse() };
		for (const tick of [0, 2400, 6240, 9120, 12000])
			expect(showStateAt(shuffled, tick)).toEqual(showStateAt(show, tick));
	});

	test("a page with no coordinate keeps the spot before it", () => {
		const show = readExample("straight-lines.om");
		const gap: OpenMarchShowData = {
			...show,
			coordinates: show.coordinates.filter(
				(c) => !(c.marcherId === "1" && c.pageId === "12"),
			),
		};
		// set 3 missing: marcher 1 stays on set 2 (8, 20) through the walk into set 3
		expect(performer(showStateAt(gap, 6240), 1)).toMatchObject({
			xSteps: 8,
			ySteps: 20,
		});
		const none: OpenMarchShowData = {
			...show,
			coordinates: show.coordinates.filter((c) => c.marcherId !== "1"),
		};
		expect(performer(showStateAt(none, 6240), 1)).toMatchObject({
			xSteps: 0,
			ySteps: 0,
		});
	});
});

describe("files from older schema versions", () => {
	const versions = exampleShows().map((example) => {
		const raw = JSON.parse(
			readFileSync(
				new URL(`../../examples/${example}`, import.meta.url),
				"utf8",
			),
		);
		return { example, raw, version: raw.omSchemaVersion as string };
	});

	test("the examples include each older version", () => {
		const found = new Set(versions.map((v) => v.version));
		for (const version of ["0.2.0", "0.3.0", SCHEMA_VERSION])
			expect(found.has(version), version).toBe(true);
	});

	for (const { example, raw, version } of versions)
		test(`${example} (schema ${version}) reads and resolves`, () => {
			const result = readOpenMarchShow(raw);
			if (!result.success) throw result.error;
			expect(result.skipped).toEqual([]);
			for (const { tick } of tellingMoments(result.data)) {
				const state = showStateAt(result.data, tick);
				expect(state.performers).toHaveLength(raw.performers.length);
				for (const p of state.performers)
					for (const n of [p.xSteps, p.ySteps, p.facingDegrees])
						expect(Number.isFinite(n)).toBe(true);
				for (const p of state.props)
					for (const ring of p.rings)
						for (const point of ring.points)
							expect(point.every(Number.isFinite)).toBe(true);
			}
		});

	test("a show without the new fields places performers as before", () => {
		const show = readExample("props.om");
		const {
			props: _props,
			facing: _facing,
			visible: _visible,
			...older
		} = show;
		for (const { tick } of tellingMoments(show)) {
			const now = showStateAt(show, tick);
			const before = showStateAt(older, tick);
			expect(before.props).toEqual([]);
			before.performers.forEach((p, i) => {
				expect(p.facingDegrees).toBe(0);
				expect(p.visible).toBe(true);
				expect([p.xSteps, p.ySteps]).toEqual([
					now.performers[i]?.xSteps as number,
					now.performers[i]?.ySteps as number,
				]);
			});
		}
	});
});
