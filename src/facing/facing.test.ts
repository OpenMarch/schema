/**
 * Facing in a `.om` show: the optional `facing` field, the track rules it
 * keeps (TR-1 to TR-4) and reading a facing at a tick.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import {
	type FacingKey,
	facingAt,
	OpenMarchSchema,
	safeValidateOpenMarchData,
} from "../index";

const example = JSON.parse(
	readFileSync(new URL("../../examples/props.om", import.meta.url), "utf8"),
);

const rulesOf = (facing: unknown) => {
	const result = safeValidateOpenMarchData({ ...example, facing });
	if (result.success) return [];
	return result.error.issues.map(
		(i) => (i as { params?: { rule?: string } }).params?.rule ?? i.message,
	);
};

const key = (tick: number, degrees: number, easeTicks = 0): FacingKey => ({
	tick,
	degrees,
	easeTicks,
});

describe("the facing field", () => {
	it("is optional, and the example's is valid", () => {
		const { facing: _, ...old } = example;
		expect(safeValidateOpenMarchData(old).success).toBe(true);
		expect(rulesOf(example.facing)).toEqual([]);
	});

	it("TR-4 and TR-1: one entry per marcher, with a key", () => {
		expect(
			rulesOf([
				{ marcherId: "1", keys: [key(0, 0)] },
				{ marcherId: "1", keys: [key(0, 90)] },
			]),
		).toContain("TR-4");
		expect(rulesOf([{ marcherId: "1", keys: [] }])).toContain("TR-1");
	});

	it("TR-2: ticks are whole and increase", () => {
		expect(
			rulesOf([{ marcherId: "1", keys: [key(480, 0), key(480, 90)] }]),
		).toContain("TR-2");
		expect(rulesOf([{ marcherId: "1", keys: [key(0.5, 0)] }])).toContain(
			"TR-2",
		);
	});

	it("TR-3: a turn can't start before the key before it", () => {
		expect(
			rulesOf([{ marcherId: "1", keys: [key(0, 0), key(480, 90, 960)] }]),
		).toContain("TR-3");
		expect(rulesOf([{ marcherId: "1", keys: [key(480, 0, 481)] }])).toContain(
			"TR-3",
		);
	});
});

describe("reading a facing at a tick ", () => {
	const show = OpenMarchSchema.parse(example);
	const keys = show.facing?.[0]?.keys as FacingKey[];

	it("turns to the back over the 2 counts before count 5, and lands on it", () => {
		expect(facingAt(keys, 0)).toBe(0);
		expect(facingAt(keys, 1440)).toBe(0);
		expect(facingAt(keys, 1920)).toBe(90);
		expect(facingAt(keys, 2400)).toBe(180);
		expect(facingAt(keys, 4320)).toBe(180);
	});

	it("is not wrapped: 0 then 360 is a full spin", () => {
		const spin = [key(0, 0), key(960, 360, 960)];
		expect(facingAt(spin, 480)).toBe(180);
	});

	it("before the first key, faces front, turning into the first key", () => {
		expect(facingAt([key(960, 90)], 0)).toBe(0);
		expect(facingAt([key(960, 90, 480)], 720)).toBe(45);
		expect(facingAt([key(960, 90, 480)], 960)).toBe(90);
	});

	it("is not wrapped: 350 then 370 turns 20 degrees", () => {
		const turn = [key(0, 350), key(960, 370, 960)];
		expect(facingAt(turn, 480)).toBe(360);
	});
});
