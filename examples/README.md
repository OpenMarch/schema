# Example files

Every `.om` here has its expected moments in [`fixtures/show-state/`](../fixtures/show-state/) (see the main README's [Drawing a show](../README.md#drawing-a-show)), and a JSON copy, `<name>.om.json` (the same bytes), that bundlers such as Metro and Jest can import.

## An older `.om`

`straight-lines.om` is a show as schema `0.2.0` wrote it, before exact paths, props and tracks: three marchers over four sets, straight lines only. Like OpenMarch's own export, its `tempoSections` leave out the tempo-0 first beat. The walk into set 3 changes tempo half way (4 counts at 120, then 4 at 60); being older than `0.4.0`, its straight lines go at a steady speed in playback time, so half the counts is a third of the way. The last set's walk lasts its `duration` (4 counts at 60) while the music runs 4 counts longer, marcher 1 has the older `rotation_degrees` on set 3, and `performerAppearance` says marcher 2 is hidden on page 4, which readers don't use for hiding (marcher 2 is drawn). The tests check that today's reader still reads it and places everyone.

## Page durations that don't add up to the tempo

`tempo-durations.om` is an older file (`0.2.0`) like a hand-edited one from the phone tests: 120 bpm, with 60 bpm on beats 13 to 20, but page durations that count the slow beats from beat 12, so the walk into set 3 lasts 6.5 s and the walk into set 4 5.5 s, where the tempo gives 6 s each. Phones time older files' walks by the durations from 0 s at the walk into set 2, and put a count on the music clock, so on page 3, count 5 (7 s) marcher T1 is 3 of 6.5 s into its walk (0.4615 of the way), and when page 4 starts by the ticks (10 s) it is still walking into set 3, until 10.5 s. Marcher M1 stands still until it walks into set 4.

Its fixture follows `showStateAt`'s rule for older files, which matches a phone mid-move but not at every page start in a file like this one: a phone stepped to page 4 with Next page jumps to 10.5 s on the durations' clock and shows T1 on set 3, where the fixture's `page 4 starts` moment (tick 8160) has T1 a step short of it. Files whose durations add up to their tempo, as OpenMarch writes them, don't have this gap (see [Drawing a show](../README.md#drawing-a-show)).

## A file with no version

`no-version.om` is `straight-lines.om` without `omSchemaVersion` (and with its own title). Reading fills in the schema's current version, but a file that says nothing counts as older: its straight lines go in playback time, and its fixture matches `straight-lines.om`'s moment for moment. Readers get the version the file carried from `readOpenMarchShow`'s `fileSchemaVersion` (or `fileSchemaVersionOf`) and pass it to `showStateAt`.

## Exact paths in `.om`

`exact-paths.om` is a `.om` show with `exactPaths`: three marchers over three sets. Marcher 1 walks a half circle into set 2, then holds for 2 counts and walks a corner into set 3 (one path, with a hold inside it). Marcher 2 walks a cubic curve into set 2, then stands on set 2 for 4 counts, which no path covers, and walks an arc into set 3 over the last 4. Marcher 3 has no exact paths, so a reader draws straight lines. The tests check that it validates and that each path starts and ends on the marcher's sets.

## What a reader does when a file leaves things out

`fallbacks.om` (schema `0.4.0`) has the cases a reader fills in itself, in the shape OpenMarch writes (no tempo-0 first beat, exact paths). The walk into set 3 has the same tempo change as `straight-lines.om`, but this file is `0.4.0`, so straight lines go at a steady speed in ticks: half the counts is half the way. Marcher 3 has no coordinate on set 3 (it keeps set 2's spot), marcher 4 none on set 1 (it stands on its first one), and marcher 5 none at all (it stands at `(0, 0)`). `performerAppearance` says marcher 2 is hidden on set 3; it is drawn. The last page's `duration` runs 8 counts to the end of the music, as OpenMarch writes it, while the last move takes 4: marcher 2 has an exact path that ends after 4 counts, and marcher 1, with no path, walks all 8.

## The last move

`last-move.om` (schema `0.4.0`) gives each page its `counts`, as OpenMarch writes them: 0 for the first set, then 8 and 8. The last page's `duration` runs 32 counts to the end of the music, but its `counts` say the walk into set 3 takes 8, so marcher 1 (a straight line), marcher 2 (an exact path) and the tarp all arrive on beat 17 and hold there to the end. Without `counts` (see `fallbacks.om`), a reader times the last walk by the `duration`, and a performer with no exact path walks until the music ends.

## An export from OpenMarch

`openmarch-export.om` is a show exported by OpenMarch's desktop app (the draft branch that exports props, Facing and Visible, as of 2026-12-10), trimmed to 7 of its 76 performers. It has the parts as OpenMarch writes them: a `schema` key, integer-like ids that aren't in order, exact paths for every move (two arcs among straight legs), facing on four performers (one a bass drum from tick 0), a performer hidden for part of the show, four props (a growing tarp and a platform that walk arcs, a backdrop hidden until set 3, and a marimba drawn from its model; each labelled with the name the designer gave it, and the backdrop and marimba, which have no color of their own, filled with the field's line color as OpenMarch draws them: `rgba(0, 0, 0, 0.25)` for an outline, `0.12` for a model), and a last page whose `duration` runs to the end of the music while its exact paths end 8 counts in.

## Props in `.om`

`props.om` is the same three marchers with four props and no exact paths for the marchers. Every footprint is rings of points, and every prop has a coordinate on every page. The tarp, in a color written with spaces as OpenMarch writes it, grows from 8 to 16 steps deep over the last 4 counts into set 2. The round platform walks a straight line into set 2 and an arc into set 3 (an exact path), facing side 2 by the end. The backdrop is an arc filled to its chord, hidden from the start until set 2. The marimba is two rings, a body and a bar, each filled on its own. It also has `facing` (marcher 1 turns to the back over the 2 counts before count 5 and back to the front over the last 4 counts; marcher 2 faces side 2 throughout) and `visible` (marcher 3 is hidden from set 2). The tests check that it validates and read each prop, facing and visibility back at a few ticks.

## Example `.ompb` files

Valid OpenMarch playback files for testing a reader, such as the mobile app. Each show comes as a gzipped `.ompb` file, as an app would receive it, and a readable `.json` copy with the same data. The [format spec](https://github.com/OpenMarch/schema/issues/1) describes every field.

These are generated from `src/playback/examples.ts` with `bun run generate-examples`, and the tests check that they still pass the checker and match their builders.

| File | What it covers |
| ---- | -------------- |
| `basic` | The spec's example as a whole show: a straight move into set 2, a curved move into set 4 (with its drawing), holds, two tempos, an individual appearance, and 4 beats of music after the last set. |
| `set-one-counts` | Set 1 with 4 counts before set 2's walk (everyone holds on set 1), a move split by a step-rate change (one step per count, then double time), triplets on a subset page (`Set 2A`), a section appearance with a `square` shape, and a 2-beat measure. |
| `large-show` | 24 marchers over 10 walking pages of 16 counts, with two tempos. Half-circle curves are written as 48 straight sections each (within 1/100 of a step of the true curve) and drawn as two cubic Bézier curves. A slide followed directly by a curve is one move with a point at the page boundary. |

Things a reader most often gets wrong, all exercised here:

- **Page order is list order.** Set 1 and set 2 share `startBeatIndex` 0, so never sort pages by it.
- **A page's counts are the walk *into* that set.** Marchers are on set N at `startBeatIndex + counts`, and set N's drawing is the walk into it.
- **Positions come from `moves`, never from drawings.** Blend in a straight line between the two points around a tick.
- **y points toward the back of the field** (away from the front sideline when `yOrigin` is `front`). A reader drawing in SVG, where y points down, flips it.
