#!/usr/bin/env bun
/**
 * Writes the expected results of `showStateAt` for every `examples/*.om` to
 * `fixtures/show-state/<example>.json`, and a JSON copy of each example
 * (`examples/<example>.om.json`) that bundlers can import.
 * Run with: bun run generate-fixtures
 *
 * Only regenerate on purpose: the fixtures are what every reader (OpenMarch,
 * the phone app, a web viewer) checks its own copy against, so a change here
 * is a change in what every reader must draw. The test also checks values by
 * hand, so a wrong resolver can't bless its own output.
 */

import { copyFileSync, mkdirSync } from "node:fs";
import {
	buildFixture,
	EXAMPLES_DIR,
	exampleShows,
	FIXTURES_DIR,
	fixtureName,
	jsonCopyName,
} from "./show-state-fixtures";

mkdirSync(FIXTURES_DIR, { recursive: true });
for (const example of exampleShows()) {
	// the same show as `.om.json`, which bundlers load as JSON
	copyFileSync(
		new URL(example, EXAMPLES_DIR),
		new URL(jsonCopyName(example), EXAMPLES_DIR),
	);
	const fixture = buildFixture(example);
	const path = new URL(fixtureName(example), FIXTURES_DIR).pathname;
	await Bun.write(path, `${JSON.stringify(fixture, null, "\t")}\n`);
	console.log(`${path}: ${fixture.states.length} moments`);
}
