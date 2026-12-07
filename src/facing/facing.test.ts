/**
 * Facing in a `.om` show: the optional `facing` field, its rules (FC-1 to
 * FC-3) and reading a facing at a tick (FC-R).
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

	it("FC-1: one entry per marcher, with a key", () => {
		expect(
			rulesOf([
				{ marcherId: "1", keys: [key(0, 0)] },
				{ marcherId: "1", keys: [key(0, 90)] },
			]),
		).toContain("FC-1");
		expect(rulesOf([{ marcherId: "1", keys: [] }])).toContain("FC-1");
	});

	it("FC-2: ticks are whole and increase", () => {
		expect(
			rulesOf([{ marcherId: "1", keys: [key(480, 0), key(480, 90)] }]),
		).toContain("FC-2");
		expect(rulesOf([{ marcherId: "1", keys: [key(0.5, 0)] }])).toContain(
			"FC-2",
		);
	});

	it("FC-3: a turn can't start before the key before it", () => {
		expect(
			rulesOf([{ marcherId: "1", keys: [key(0, 0), key(480, 90, 960)] }]),
		).toContain("FC-3");
		expect(rulesOf([{ marcherId: "1", keys: [key(480, 0, 480)] }])).toContain(
			"FC-3",
		);
	});
});

describe("reading a facing at a tick (FC-R)", () => {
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

	it("before the first key, faces as the first key", () => {
		expect(facingAt([key(960, 90)], 0)).toBe(90);
	});
});
