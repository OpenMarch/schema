/**
 * The expected results of `showStateAt` for every example show, written to
 * `fixtures/show-state/<example>.json` by `generate-show-state-fixtures.ts`
 * and checked by `src/show-state/fixtures.test.ts`. No side effects: the
 * generator and the test both import it.
 */

import { readdirSync, readFileSync } from "node:fs";
import {
	beatStartsMs,
	createShowStateReader,
	lastPageEndTick,
	type OpenMarchShowData,
	readOpenMarchShow,
	type ShowState,
	straightLinesInTicks,
	TICKS_PER_BEAT,
} from "../src/index";

export const EXAMPLES_DIR = new URL("../examples/", import.meta.url);
export const FIXTURES_DIR = new URL("../fixtures/show-state/", import.meta.url);

/** A fixture file: one example show at its telling moments */
export interface ShowStateFixture {
	/** The show, from the package root */
	source: string;
	/**
	 * How the show's straight lines are timed, from the `omSchemaVersion` the
	 * file carried (`straightLinesInTicks`): `"ticks"` from 0.4.0, `"time"`
	 * before or with none
	 */
	straightLines: "ticks" | "time";
	/** Each moment's tick and why it was picked, in tick order */
	moments: { tick: number; why: string[] }[];
	/** `showStateAt(show, tick)` for each moment, in the same order */
	states: ShowState[];
}

/** Every `.om` in `examples/`, by file name */
export function exampleShows(): string[] {
	return readdirSync(EXAMPLES_DIR)
		.filter((name) => name.endsWith(".om"))
		.sort();
}

/**
 * The JSON copy of an example, such as `props.om.json` for `props.om`: the
 * same bytes, under a name bundlers (Metro, Jest, webpack) load as JSON
 */
export const jsonCopyName = (example: string) => `${example}.json`;

/** An example show, read as a reader reads it, with the version it carried */
export function readExampleFile(name: string): {
	show: OpenMarchShowData;
	fileSchemaVersion: string | undefined;
} {
	const raw = JSON.parse(readFileSync(new URL(name, EXAMPLES_DIR), "utf8"));
	const result = readOpenMarchShow(raw);
	if (!result.success) throw result.error;
	return { show: result.data, fileSchemaVersion: result.fileSchemaVersion };
}

/** An example show, read as a reader reads it */
export const readExample = (name: string): OpenMarchShowData =>
	readExampleFile(name).show;

type Keys = readonly { tick: number; easeTicks: number }[] | undefined;

/**
 * The ticks worth checking in a show: the start, each page's start and the
 * middle of its walk, the end of the last walk and after it, each track key,
 * inside and at the start of each ease, before each track's first key, and the
 * start, a third of the way and the end of each exact path.
 */
export function tellingMoments(
	show: OpenMarchShowData,
): { tick: number; why: string[] }[] {
	const moments = new Map<number, Set<string>>();
	const add = (tick: number, why: string) => {
		if (!(tick >= 0)) return;
		const reasons = moments.get(tick) ?? new Set<string>();
		reasons.add(why);
		moments.set(tick, reasons);
	};
	add(0, "show start");

	const pages = [...show.pages].sort(
		(a, b) => a.startBeatIndex - b.startBeatIndex,
	);
	const beatMs = beatStartsMs(show.tempoSections);
	pages.forEach((page, i) => {
		const start = page.startBeatIndex * TICKS_PER_BEAT;
		const next = pages[i + 1];
		const end = next
			? next.startBeatIndex * TICKS_PER_BEAT
			: lastPageEndTick(beatMs, start, page.duration, page.counts);
		add(start, `page ${page.name} starts`);
		// the first page is the first set: nothing walks into it
		if (i > 0 && end > start)
			add((start + end) / 2, `mid-move into page ${page.name}`);
		if (!next) {
			add(end, `last walk ends (page ${page.name})`);
			add(end + 2 * TICKS_PER_BEAT, "after the last page");
		}
	});

	const track = (keys: Keys, name: string) => {
		const first = keys?.[0];
		if (!keys || !first) return;
		const firstMoves = first.tick - first.easeTicks;
		if (firstMoves > 0)
			add(firstMoves - TICKS_PER_BEAT / 2, `before ${name}'s first key`);
		for (const key of keys) {
			add(key.tick, `on a ${name} key`);
			if (key.easeTicks > 0) {
				add(key.tick - key.easeTicks, `a ${name} ease starts`);
				add(key.tick - key.easeTicks / 3, `inside a ${name} ease`);
			}
		}
	};
	for (const entry of show.facing ?? [])
		track(entry.keys, `performer ${entry.marcherId} facing`);
	for (const entry of show.visible ?? [])
		track(entry.keys, `performer ${entry.marcherId} visible`);
	for (const prop of show.props?.items ?? []) {
		track(prop.size, `prop ${prop.id} size`);
		track(prop.facing, `prop ${prop.id} facing`);
		track(prop.visible, `prop ${prop.id} visible`);
	}

	const paths = (
		entries: OpenMarchShowData["exactPaths"],
		owner: "performer" | "prop",
	) => {
		for (const { marcherId, startTick, endTick } of entries ?? []) {
			const name = `${owner} ${marcherId}'s exact path`;
			add(startTick, `${name} starts`);
			add(startTick + (endTick - startTick) / 3, `a third along ${name}`);
			add(endTick, `${name} ends`);
		}
	};
	paths(show.exactPaths, "performer");
	paths(show.props?.exactPaths, "prop");

	return [...moments]
		.sort(([a], [b]) => a - b)
		.map(([tick, why]) => ({ tick, why: [...why] }));
}

/** An example's fixture, worked out now */
export function buildFixture(name: string): ShowStateFixture {
	const { show, fileSchemaVersion } = readExampleFile(name);
	const reader = createShowStateReader(show, { fileSchemaVersion });
	const moments = tellingMoments(show);
	return {
		source: `examples/${name}`,
		straightLines: straightLinesInTicks(fileSchemaVersion) ? "ticks" : "time",
		moments,
		states: moments.map(({ tick }) => reader.stateAt(tick)),
	};
}

/** The fixture file name for an example, such as `props.json` for `props.om` */
export const fixtureName = (example: string) =>
	example.replace(/\.om$/, ".json");
