# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

This is **@openmarch/schema**, a Zod-based schema library for validating OpenMarch marching band drill show data. It provides:

- Zod schemas for runtime validation
- TypeScript types inferred from schemas
- JSON Schema generation for cross-language compatibility

## Commands

```bash
bun install          # Install dependencies
bun test             # Run all tests
bun run build        # Build to dist/
bun run build:types  # Generate TypeScript declarations
bun run generate-schema  # Regenerate schema.json from Zod schemas
```

## Architecture

The codebase follows a single-source-of-truth pattern where Zod schemas define everything:

- **`src/schema.ts`** - Zod schema definitions (source of truth for all types)
- **`src/types.ts`** - TypeScript types inferred from Zod schemas via `z.infer<>`
- **`src/validate.ts`** - Validation utilities (parse, safeParse, type guards). Parse functions read as a reader (`skipBrokenParts`); validate functions check strictly, as a writer
- **`src/show-checks.ts`** - Checks across fields (every prop on every page), added by the read and validate functions so `OpenMarchSchema` stays a plain object (`.omit`, `.pick`, `.extend` work)
- **`src/read.ts`** - Reading leniently: `readOpenMarchShow` and `skipBrokenParts` skip a broken prop, prop track, prop coordinate or exact path, performer track entry, or performer's exact paths (all of that performer's paths) and list what they skipped (each top-level exact path is parsed once, then put back after the rest of the show is parsed); `fileSchemaVersion` is the version the file carried; the rest still refuses the show
- **`src/json-schema.ts`** - JSON Schema generation using `z.toJSONSchema()`
- **`src/index.ts`** - Public API exports
- **`src/show-state/`** - `showStateAt(show, tick)`: a whole show at one moment as plain numbers (performers placed, faced and shown; props placed with their rings on the field), the reference every reader matches. Straight lines go at a steady speed in ticks from `omSchemaVersion` 0.4.0 and, before or with no version (`straightLinesInTicks`), by the phones' (OTM's) own timing: the tick on the music clock, walks timed by the pages' `duration`s (`pageTimesMs`, `pageAtTimeMs`, a port of OTM's own lookup; keep it in step with OTM). That matches a phone at every tick when the durations add up to the tempo (what OpenMarch writes); in hand-made files whose durations don't, it can differ at a page start reached with Next page, and exact paths and tracks are read at the tick (the README's Drawing a show lists the limits); parsing fills a missing version with the default, so callers must always pass `readOpenMarchShow`'s `fileSchemaVersion` (the read result) as `showStateAt`'s options; only a `visible` track hides a performer. The maths is in pure functions (`maths.ts`, no Zod or closures) for apps to copy into a UI-thread worklet. `fixtures/show-state/<example>.json` holds the expected results for every `examples/*.om` (`bun run generate-fixtures`, from `scripts/show-state-fixtures.ts`, which also writes each example's `.om.json` copy for bundlers); the tests also check values by hand
- **`src/playback/`** - The `.ompb` playback format: its own schema with its own copies of shared `.om` parts (`schema.ts`), version rules (`version.ts`), the checker for rules a shape can't express, with a stable code per problem (`check.ts`), and validation and file helpers (`validate.ts`). `index.ts` is the deliberately small public API. The JSON Schema is generated from the shape alone.
- **`src/exact-path/`** - Exact paths, the optional `exactPaths` field of `.om` (OpenMarch ADR 0018, timeline spec Appendix M): the format, its rules EP-1 to EP-6 and the player EP-R (`exactPath.ts`, the shared copy that OpenMarch imports, so keep it in step with the spec), the Zod schemas and placement rules EP-P1 to EP-P3 (`schema.ts`), and a whole-show reader by marcher and tick (`reader.ts`). `fixtures/core-parity.json` holds points from OpenMarch's own copy, which the tests must match. The types are written by hand (with readonly points, as OpenMarch uses them); the schema file checks that parsed data fits them.

When modifying the schema, edit `src/schema.ts` first, then run `bun run generate-schema` to update `schema.json`.

## Schema Structure

The main `OpenMarchSchema` contains:

- `metadata` - Show settings and performance area configuration
- `performers` - Marcher definitions (id, label, section)
- `pages` - Set/page definitions with timing
- `tempoSections` - Tempo changes throughout the show
- `coordinates` - Marcher positions (xSteps/ySteps from center/front)
- `measures` - Optional measure markers
- `exactPaths` - Optional exact paths: a marcher's real walk during a move, placed by start and end tick
- `props` - Optional props and placed equipment, as footprints: rings of points in the prop's own unit box (no shape kinds, every ring filled on its own, drawn under the performers), their own ids, a coordinate on every page and exact paths, plus `size`, `facing` and `visible` tracks (`src/props/`, rules PR-1 to PR-4, reader `propStateAt`)
- `facing`, `visible` - Optional performer tracks keyed by tick (`src/facing/`, `src/visible/`, readers `facingAt`, `visibleAt`). Before a track's first key: its default (front, shown)
- Tracks (`src/tracks/`) - the key shape every cue type shares: a key is the value in place on its `tick`, reached over `easeTicks`; `linear` or `step` interpolation; rules TR-1 to TR-4; readers `linearAt` and `steppedAt`. Builders `trackKeySchema`, `trackSchema`, `performerTracksSchema`. Top-level performer tracks are listed once in `PERFORMER_TRACKS` (`src/tracks/registry.ts`), which the show schema and the JSON Schema read: add a cue type there, never as a hand-written field

## Bun Preferences

Use Bun instead of Node.js for all operations. See `node_modules/bun-types/docs/**.mdx` for API documentation.

## Publishing

Publishing is manual (no workflow). Publish a pre-release (`x.y.z-next.n`) with `npm publish --tag next`, never a plain `npm publish`, which would point `latest` at the draft. The package version and `SCHEMA_VERSION` (the file format) are separate numbers.
