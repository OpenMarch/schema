/**
 * Tracks: the rules every track keeps (TR-1 to TR-4), the two readers (TR-R),
 * and that every performer track in the registry reaches the show schema and
 * the JSON Schema.
 */
import { describe, expect, it } from "bun:test";
import { getJsonSchema } from "../json-schema";
import { OpenMarchSchema } from "../schema";
import {
	checkPerformerTracks,
	checkTrack,
	linearAt,
	PERFORMER_TRACKS,
	steppedAt,
	type TimedKey,
} from "./index";

type ValueKey = TimedKey & { value: number };
const key = (tick: number, value: number, easeTicks = 0): ValueKey => ({
	tick,
	value,
	easeTicks,
});
const rulesOf = (keys: TimedKey[]) => checkTrack(keys).map((p) => p.rule);

describe("track rules", () => {
	it("TR-1: a track has a key", () => {
		expect(rulesOf([])).toEqual(["TR-1"]);
	});

	it("TR-2: ticks are whole, 0 or more, and increase", () => {
		expect(rulesOf([key(-480, 0)])).toEqual(["TR-2"]);
		expect(rulesOf([key(0.5, 0)])).toEqual(["TR-2"]);
		expect(rulesOf([key(480, 0), key(480, 1)])).toEqual(["TR-2"]);
	});

	it("TR-3: an ease fits between its key and the one before", () => {
		expect(rulesOf([key(480, 0, 480)])).toEqual(["TR-3"]);
		expect(rulesOf([key(0, 0), key(480, 1, 481)])).toEqual(["TR-3"]);
		expect(rulesOf([key(0, 0), key(480, 1, 480)])).toEqual([]);
		expect(rulesOf([key(0, 0), key(480, 1, 0.5)])).toEqual(["TR-3"]);
	});

	it("ticks out of order give TR-2 alone, not a TR-3 with a negative gap", () => {
		expect(rulesOf([key(960, 0), key(480, 1, 240)])).toEqual(["TR-2"]);
	});

	it("TR-4: one entry per marcher in a list of performer tracks", () => {
		const rules = checkPerformerTracks([
			{ marcherId: "1" },
			{ marcherId: "2" },
			{ marcherId: "1" },
		]).map((p) => p.rule);
		expect(rules).toEqual(["TR-4"]);
	});
});

describe("reading a linear track", () => {
	const keys = [key(0, 0), key(1920, 100, 960)];
	const read = (k: ValueKey) => k.value;

	it("holds, then changes at an even speed, landing on the key's tick", () => {
		expect(linearAt(keys, 0, read)).toBe(0);
		expect(linearAt(keys, 960, read)).toBe(0);
		expect(linearAt(keys, 1440, read)).toBe(50);
		expect(linearAt(keys, 1920, read)).toBe(100);
		expect(linearAt(keys, 5000, read)).toBe(100);
	});

	it("before the first key, the first key's value", () => {
		expect(linearAt([key(960, 7)], 0, read)).toBe(7);
	});
});

describe("reading a step track", () => {
	const first = key(0, 0);
	const second = key(1920, 1, 960);
	const keys = [first, second];

	it("switches on the key's tick", () => {
		expect(steppedAt(keys, 1919).key.value).toBe(0);
		expect(steppedAt(keys, 1920).key.value).toBe(1);
	});

	it("gives the next key and how far through its change, during its ease", () => {
		expect(steppedAt(keys, 960)).toEqual({ key: first, progress: 0 });
		expect(steppedAt(keys, 1440)).toEqual({
			key: first,
			next: second,
			progress: 0.5,
		});
		expect(steppedAt(keys, 1920)).toEqual({ key: second, progress: 0 });
	});

	it("a key with no ease changes on its tick with no progress", () => {
		const start = key(0, 0);
		expect(steppedAt([start, key(480, 1)], 479)).toEqual({
			key: start,
			progress: 0,
		});
	});
});

describe("the performer track registry", () => {
	const names = Object.keys(PERFORMER_TRACKS);

	it("has facing", () => {
		expect(names).toContain("facing");
	});

	it("every performer track is an optional field of the show", () => {
		for (const name of names)
			expect(OpenMarchSchema.shape).toHaveProperty(name);
	});

	it("every performer track lets a writer leave out easeTicks in the JSON Schema", () => {
		const top = getJsonSchema().properties as Record<string, unknown>;
		for (const name of names) {
			const text = JSON.stringify(top[name]);
			expect(text).toBeDefined();
			expect(text).not.toContain('"easeTicks"]');
			expect(text).not.toContain('"additionalProperties":false');
		}
	});
});
