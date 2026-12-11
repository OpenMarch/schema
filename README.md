# The OpenMarch Universal Standard

A documented, tested, and simple JSON schema for sharing and distributing data about a show in the marching arts. While this schema is maintained by the [OpenMarch](https://openmarch.com/) team, you don't have to write with OpenMarch to use this! With data from this schema, you can -

- Make your own reader app for marching band shows
- Create a drill-modification script that can import and export into other tools
- Develop a custom app for your band's needs (e.g. complex prop staging or light programming)

Think [MusicXML](https://www.musicxml.com/), but for coordinates of coordinates of performers!

> OpenMarch is an open-source drill writing software for marching bands.
> This schema defines the standardized data format for storing and exchanging drill show data, including performer positions, page timing, tempo changes, and field configuration.

## Schema Structure

The main `OpenMarchSchema` contains:

- **`omSchemaVersion`** - Schema version string for compatibility
- **`metadata`** - Show settings including performance area configuration
- **`performers`** - Marcher definitions (id, label, section, name)
- **`pages`** - Set/page definitions with timing and beat indices. Each page may also have `counts` (since schema `0.4.0`), the counts in the walk into its set: the first page has 0 and every other page but the last the beats until the next page starts. Readers use only the last page's, which says when the last move ends (its `duration` runs to the end of the music). See [Drawing a show](#drawing-a-show)
- **`tempoSections`** - Tempo changes throughout the show
- **`coordinates`** - Marcher positions in steps from center/front
- **`measures`** - Optional measure markers with rehearsal marks
- **`exactPaths`** - Optional (since schema `0.3.0`): the real walk of a marcher during a move, curves included. See [Exact paths](#exact-paths)
- **`props`** - Optional (since schema `0.4.0`): tarps, platforms, backdrops and placed equipment, as a footprint of points, with their size and facing over time. See [Props](#props)
- **`facing`** - Optional (since schema `0.4.0`): where each performer faces over time, by count, not by page. See [Facing](#facing)
- **`visible`** - Optional (since schema `0.4.0`): when each performer is drawn. See [Visible](#visible)

### OpenMarch Tempo (.omt)

The **OpenMarch Tempo** schema (`OpenMarchTempoDataSchema`) is a subset of the full schema that includes only timing-related data. It has the same field shapes and validation rules for those fields, but omits performers and coordinates.

- **`omSchemaVersion`** - Schema version string (same as full schema)
- **`metadata`** - Show settings including performance area configuration
- **`pages`** - Set/page definitions with timing and beat indices
- **`tempoSections`** - Tempo changes throughout the show
- **`measures`** - Optional measure markers with rehearsal marks

### OpenMarch Playback (.ompb)

> **Experimental.** `.ompb` may change or be retired: OpenMarch may instead add exact curved paths to `.om`, which would let viewer apps read `.om` directly. Don't rely on it in released apps yet. See [issue #1](https://github.com/OpenMarch/schema/issues/1).

The **OpenMarch Playback** schema (`OpenMarchPlaybackSchema`) is the playback copy of a show, for viewer apps. Everything is worked out ahead of time by the exporter, so a reader needs only lookups and straight-line blending between points. It describes the real motion, including curved paths, which `.om` can't. It is never edited, always gzip-compressed, and has its own version field. The full design is in [issue #1](https://github.com/OpenMarch/schema/issues/1).

- **`ompbVersion`** - Playback format version, separate from `omSchemaVersion`
- **`ticksPerBeat`** - Each beat is split into this many ticks (the exporter writes 480); every time in `moves` is a whole number of ticks
- **`metadata`**, **`performers`**, **`performerAppearance`**, **`tempoSections`**, **`measures`** - As in `.om`, except marcher IDs are text everywhere and there is no zero-length first beat (beat 0 is the first counted beat, and every tempo is above 0)
- **`pages`** - In show order. Each page has `startBeatIndex` and `counts`, the counts to get to that set, and `paths`, an SVG drawing per marcher of the walk into that set, for display only
- **`moves`** - Each marcher's motion for the whole show: `ticks` and interleaved `xy` points in field steps, straight lines at an even speed between points, plus an optional `ticksPerStep` step rate

Validating `.ompb` data also runs the checker, which enforces the rules a shape can't express: each marcher's moves cover the whole show end to end with no gaps, overlaps or jumps; every page start and end is a point; marchers hold on set 1 during any counts it has, and after the last set; the first page has no drawings; drawings start and end within 0.02 of a step (straight-line distance) of the marcher's points; pages chain together; measures are in order; and every ID refers to something real.

`.ompb` has its own copies of the parts it shares with `.om`, so changing `.om` never changes it. Display-only options that may grow (such as a marcher's `shape`) accept any text, and readers fall back for values they don't know. Fields the exporter always writes are required, so readers never need defaults. Unknown fields are allowed but dropped when read, so a tool that rewrites a file with an older package loses fields it doesn't know.

### Tempo Data

### Beats

The `tempoSections` array contains a list of objects with a `tempo` and `numberOfBeats`.
This is the core of the tempo data that everything else is based on.

> **NOTE** - Start `tempoSections` with the first counted beat (beat 1). The first page sits on beat 0, which has no duration, so it needs no tempo section. This is what OpenMarch writes.
>
> Older files, and an earlier version of this README, begin with a section of tempo `0` and 1 beat standing for that first page. Readers must still accept it, and this package's readers and `showStateAt` give the same result either way. Don't write it: phones (OTM) up to at least 0.1.6 can't step through counts in a file that has one, because every count after it lands at an infinite time.

This is a simple example of tempo groups:

```json
{
  "tempoSections": [
    // 8 bars of 120 BPM, assuming 4/4
    {
      "tempo": 120,
      "numberOfBeats": 32
    },
    // 30 bars of 120 BPM, assuming 4/4
    {
      "tempo": 144,
      "numberOfBeats": 120
    }
]}
```

#### Tempo Changes

During a tempo change, like an accelerando or ritardando, the tempo typically shifts gradually and then settles at the new tempo -

```json
{
  "tempoSections": [
    {
      "tempo": 120,
      "numberOfBeats": 21
    },
    // Start ritardando
    {
      "tempo": 112,
      "numberOfBeats": 1
    },
    {
      "tempo": 104,
      "numberOfBeats": 1
    },
    {
      "tempo": 96,
      "numberOfBeats": 1
    },
    // Settle into new tempo
    {
      "tempo": 88,
      "numberOfBeats": 36
    }
]}
```

It is important to note that the tempo change may not always be exactly even like this.
It's up to the developer how much control they want to give the user, but from OpenMarch, tempos like this can be expected from a manual user entry -

```json
{
  "tempoSections": [
    {
      "tempo": 120,
      "numberOfBeats": 20
    },
    // Start ritardando, unevenly
    {
      "tempo": 115,
      "numberOfBeats": 21
    },
    {
      "tempo": 106,
      "numberOfBeats": 1
    },
    {
      "tempo": 97,
      "numberOfBeats": 1
    },
    {
      "tempo": 92,
      "numberOfBeats": 1
    },
    // Settle into new tempo
    {
      "tempo": 88,
      "numberOfBeats": 36
    }
]}
```

### Measures

The `measures` array contains a list of objects with a `startBeatIndex`, `name`, and optionally `rehearsalMark`.
The index is from the 0-based index of the beats from `tempoSections`.
Note that since the first beat has a tempo of 0, we start the measures from index 1.

This is a simple example of six 4/4 measures -

```json
{
  "measures": [
    {
      "startBeatIndex": 1,
      "startBeatIndex": "Measure 1"
    },
    {
      "startBeatIndex": 5,
      "name": "Measure 2"
    },
    {
      "startBeatIndex": 9,
      "name": "Measure 3"
    },
    {
      "startBeatIndex": 13,
      "name": "Measure 4"
    },
    {
      "startBeatIndex": 17,
      "name": "Measure 5",
      // Optional rehearsal mark. Can be any string
      "rehearsalMark": "A"
    },
    {
      "startBeatIndex": 21,
      "name": "Measure 6"
    }
  ]}
```

Note how the `startBeatIndex`'s are spaced out by 4.
This is what makes the measures 4/4 in the _OpenMarch Universal Standard_!

For maximum flexibility, this schema does not enforce the concept of "time signatures."
Rather, it only denotes the tempo of beats + how many of those beats there are (`tempoSections`), and where the measures start `measures`.
From there the time signature can be _inferred_.

You may ask "How can I tell the difference between something like 3/4 and 3/2 then?"
The simple answer is - you don't.
This schema is not designed to be used in a notation software or DAW, but rather the simplest information needed for a marching arts show.

> If a designer wants to change a 4/4 measure to have steps on every half note, they should denote the measure as having two beats per measure.

#### Mixed meter

Mixed meters are supported in this schema, but they may look a bit strange at first glance.
Once you see a few examples, it's quite simple.

Say we have 4 measures of 4/4 at 120 BPM, then 4 bars of 7/8 (2+2+3) where the quarter note is 100 BPM -

```json
{
  "tempoSections": [
    // 4 bars of 4/4
    // -- m1-m4
    {
      tempo: 120,
      numberOfBeats: 16
    },
    // 4 bars of 7/8, QN=100
    // -- m5
    {
      tempo: 100,
      numberOfBeats: 2
    },
    {
      tempo: 150,
      numberOfBeats: 1
    },
    // -- m6
    {
      tempo: 100,
      numberOfBeats: 2
    },
    {
      tempo: 150,
      numberOfBeats: 1
    },
    // -- m7
    {
      tempo: 100,
      numberOfBeats: 2
    },
    {
      tempo: 150,
      numberOfBeats: 1
    },
    // -- m8
    {
      tempo: 100,
      numberOfBeats: 2
    },
    {
      tempo: 150,
      numberOfBeats: 1
    }
  ],
  "measures": [
    {
      startBeatIndex: 1,
      name: "Measure 1"
    },
    {
      startBeatIndex: 5,
      name: "Measure 2"
    },
    {
      startBeatIndex: 9,
      name: "Measure 3"
    },
    {
      startBeatIndex: 13,
      name: "Measure 4"
    },
    // Start of 7/8
    {
      startBeatIndex: 17,
      name: "Measure 5"
    },
    // three beats after, since 7/8 is technically three "big beats"
    {
      startBeatIndex: 20,
      name: "Measure 6"
    },
    {
      startBeatIndex: 23,
      name: "Measure 7"
    },
    {
      startBeatIndex: 26,
      name: "Measure 8"
    },
  ]
}
```

When building a detector for if a measure is mixed meter or a tempo change, we use a two-step check. **A measure is mixed-meter when -**

- There are two distinct tempos in a measure - `t1` & `t2`
- The tempos have a relationship of `n * 1.5`
  - E.g. assuming `t1` is the shorter tempo - A measure is mixed meter given `t1 * 1.5 == t2`

### Coordinate System

Coordinates use a step-based system.
The positive and negative directions are the same as an algebraic coordinate plane.

- `xSteps`: Horizontal position from center
  - (0 = 50 yard line, negative = audience's left)
- `ySteps`: Vertical position from the y-origin
  - Configurable as `0 = front sideline` or `0 = center`
  - Positive = towards back-field always
- `rotation_degrees`: Optional facing direction (0 = toward front sideline)

### Exact paths

`exactPaths` (optional, since schema `0.3.0`) stores how a marcher really walks during a move, curves and speed changes included, so a reader can play a show exactly as OpenMarch does without OpenMarch's path engine. Readers that don't know the field draw straight lines between sets, as before. Files without the field are unchanged and still valid.

Where the marcher is, page by page (rule EP-R2; a page is the walk into a set, from its `startBeatIndex` to the next page's):

- **A page with an exact path for the marcher:** between a path's `startTick` and `endTick` the marcher follows it. On the page's other counts the marcher **stands still**: at the end of the path before, or, before the page's first path, at that path's start. OpenMarch writes no path for a hold, so "4 counts in place, then a 4-count curve" is one path over the last 4 counts.
- **A page with no exact path for the marcher:** a straight line between the sets, as before.

The format comes from OpenMarch's ADR 0018 and the rules (EP-1 to EP-6, EP-R, and for `.om` EP-P1 to EP-P3 and EP-R2) from its timeline spec, Appendix M. This package is the shared copy: use its functions instead of writing the math yourself.

```json
{
  "exactPaths": [
    {
      "marcherId": "1",
      "startTick": 480,
      "endTick": 4320,
      "path": {
        "v": 1,
        "from": [-8, 20],
        "shapes": [{ "kind": "arc", "to": [8, 20], "bend": 0.5 }],
        "keys": [{ "tick": 0, "u": 0 }, { "tick": 3840, "u": 1 }]
      }
    }
  ]
}
```

#### Placing a path in time

Each entry belongs to one marcher (`marcherId`, the same ids as `coordinates`) and carries its own **start and end tick**. It isn't tied to a page: when a page boundary moves, the path itself stays where it is in time. Which counts around it are holds can change, though, since that depends on which page they fall in (see above).

- There are **480 ticks per beat** (`TICKS_PER_BEAT`), the MIDI PPQ that DAWs use.
- Ticks count from the start of the show, on the same beat scale as `startBeatIndex`: beat `b` is tick `b × 480`. A walk into a page usually starts at `startBeatIndex × 480` and ends where the next page starts.
- The path's own key ticks count from `startTick`, so `endTick` is `startTick` plus the last key's tick.
- A path may start or end anywhere, even in another page than the one it starts in. Its first point is where the marcher is when it starts, and its last where the marcher is when it ends.

#### The path

A path starts at `from` and continues through `shapes`, each starting where the last one ended:

- **`points`**: straight lines through a list of points. Each point is a corner; a single straight leg is a list of one point.
- **`arc`**: a circular arc to `to`. `bend` is the signed sagitta over the chord: the arc's middle is `M + bend·c·n`, with `M` the chord's midpoint, `c` its length and `n = (−dy, dx)/c` the chord direction turned +90°. With `.om`'s y up the field, a positive `bend` on a chord along +x bows toward the back. `0 < |bend| ≤ 1/2`, so at most a half turn.
- **`cubic`**: a cubic Bézier curve to `to`, through the controls `c1` and `c2`.

Every straight leg, arc and cubic is one **piece**, counted from 0 across the path. **`keys`** say when the marcher is where: at `tick` the marcher is at place `u`, the piece number plus the share of that piece's length (`1.5` is halfway along the second piece; the end is the number of pieces). Between keys the marcher walks at a steady speed, measured along the real curve: a cubic by its true length, not by its Bézier parameter. Two keys with the same `u` are a hold.

#### Coordinates and arcs

Points are in steps on the same axes as `coordinates`: x from the center of the field (negative toward the audience's left), y from the y-origin toward the back of the field. That y points *up* the field, the opposite of OpenMarch's on-screen y and of SVG. When converting to y-down, negate each y **and each arc's `bend`**: flipping y mirrors the side the arc bows to.

#### Rules

Validating a show applies these rules. Each break of a rule has a message starting with the rule's id, and its `path` points at the field. Problems found by the rule checks also carry `params.rule`. Data of the wrong shape (a missing field, an unknown `kind`, a point that isn't `[x, y]`) gets Zod's usual shape errors. `schema.json` carries the limits a JSON Schema can express (lengths, whole ticks, the `bend` range); the rest need this package.

| Rule | |
| --- | --- |
| EP-1 | Every coordinate, `bend`, `tick` and `u` is a finite number; `v` is 1. |
| EP-2 | A path has at least one shape; a `points` shape has at least one point. A repeated point is a leg of length 0. |
| EP-3 | An arc has `0 < \|bend\| ≤ 1/2` and doesn't end where it starts. |
| EP-4 | A cubic's length is its true arc length. |
| EP-5 | At least two keys. The first is `{tick: 0, u: 0}`; the last key's `u` is the number of pieces. Ticks are whole and strictly increase; `u` never decreases. |
| EP-6 | The path goes somewhere: its length is at least 10⁻⁹ (`EXACT_MIN_LENGTH`) and finite. |
| EP-P1 | `startTick` is a whole number, 0 or more. |
| EP-P2 | `endTick` is `startTick` plus the last key's tick. |
| EP-P3 | One marcher's paths don't overlap in time. One may start on the tick another ends. |

`checkExactPath(path)` returns a single path's problems as `{ rule, message, path }`.

#### Changing the format later

`v` stays `1`, and the shapes stay `points`, `arc` and `cubic`. A reader with package 0.5.0 refuses a whole show whose exact paths break a rule, including an unknown `v` or `kind`; from 0.6.0 a reader skips that performer's paths instead ([Reading and checking](#reading-and-checking)), so they walk straight lines. Either way an incompatible change would lose today's readers the paths, so it goes in a **new top-level field** instead, which today's readers drop while still reading `exactPaths`. Validation stays strict, so a writer's mistake is caught rather than silently ignored.

#### Playing paths

```typescript
import { createExactPathReader, exactPlayer, TICKS_PER_BEAT } from '@openmarch/schema';

// A whole show: by marcher and show tick (fractional ticks are fine).
// Follows the paths and stands still on a page's uncovered counts.
const reader = createExactPathReader(show);
const xy = reader.positionAt('1', beat * TICKS_PER_BEAT); // [x, y], or undefined: no path this page, draw a straight line

// One path: ticks from the path's own start
for (const entry of show.exactPaths ?? []) {
  const player = exactPlayer(entry.path);
  player.pointAt(1920);
}
```

Building a player measures the path, so build it once and call `pointAt` for each frame. `createExactPathReader` does this for you.

[`examples/exact-paths.om`](examples/exact-paths.om) has a show with one path of each shape, a hold inside a path, a path that starts after 4 counts standing still, and a marcher with no exact paths.

### Tracks

Cues that change through the show are **tracks** (since schema `0.4.0`): a performer's facing and visibility, and a prop's size, facing and visibility. Every track has the same shape and rules, so a later cue type (a look, equipment, a horn position) is one more track of the same kind.

A track is a list of keys in tick order (480 ticks per beat, from the start of the show):

```json
[
  { "tick": 2400, "easeTicks": 960, "degrees": 180 }
]
```

- **A key is its result:** its value is fully in place on its `tick`. Besides `tick` and `easeTicks`, a key holds the track's own value fields (here `degrees`).
- **`easeTicks`** (default 0) is how long the change into the key takes, ending on its tick. 0 changes on the tick.
- **Before the first key**, a track has its type's default, and the first key eases in from it. The track above faces front until count 3, turns to the back over 2 counts, and faces back from count 5. A type with no default (a prop's `size`) has its first key's value before it.
- **Each track type interpolates one of two ways:**
  - **linear:** numbers change at an even speed (per tick) over the next key's `easeTicks`.
  - **step:** the value switches on the next key's tick. During that key's `easeTicks` a reader that can show the change (a fade, a horn coming down) may, using how far through it is; one that can't shows the old value until the tick.
- **Where tracks live:** a performer's tracks are top-level fields, one per type, each a list of `{ "marcherId", "keys" }`. A prop's tracks are fields on the prop. Readers drop a type they don't know, so adding one never breaks an older reader.

| Track | Where | Value | Interpolation | Default |
| ----- | ----- | ----- | ------------- | ------- |
| `facing` | performers, props | `degrees` | linear | 0 (front) |
| `visible` | performers, props | `visible` | step | `true` (shown) |
| `size` | props (required) | `widthSteps`, `depthSteps` | linear | none |

`schema.json` gives each track's interpolation and default in its `description`, in fixed words (`Interpolation: linear`, `Before the first key: 0, easing into the first key.`), so a reader in another language can read them instead of this table. (They aren't `x-` keywords, which validators in strict mode refuse.)

| Rule | |
| ---- | --- |
| TR-1 | A track has at least one key. Leave an empty optional track out. |
| TR-2 | Ticks are whole, 0 or more, and strictly increase. |
| TR-3 | `easeTicks` is whole, 0 or more, and no longer than the gap to the key before it, or for the first key, than its tick (an ease never starts before the show). |
| TR-4 | A top-level performer track has at most one entry per marcher. |

A reader skips a track or entry that breaks a rule and reads the rest ([Reading and checking](#reading-and-checking)).

```typescript
import { linearAt, steppedAt, TICKS_PER_BEAT } from '@openmarch/schema';

const tick = beat * TICKS_PER_BEAT;
linearAt(keys, tick, (k) => k.degrees, 0); // a linear track's number, with its default
const { value, next, progress } = steppedAt(keys, tick, (k) => k.visible, true); // a step track
```

#### Adding a cue type later

1. Write its key with `trackKeySchema({ ...its value fields })`. Values that aren't numbers are names or ids as free strings, never a closed list, so a later value never makes a reader refuse the show.
2. Pick its interpolation (linear for numbers that blend, step for everything else) and its default.
3. For performers, make its list with `performerTracksSchema` and add it to `PERFORMER_TRACKS` (`src/tracks/registry.ts`). The show schema and `schema.json` take their fields from that list. For props, add it as an optional `trackSchema` field on the prop.
4. Document it here, in the table above.

Three rules keep older readers right:

- **A new field on a key never changes what the existing fields mean.** A reader that drops it must still get the right answer. So a momentary cue (a toss that comes back) is written as two keys, the change and the return, never as one key with a length.
- **A writer works values out before writing them.** OpenMarch's "direction of travel" or "toward a point" facings are written as the degrees they come to, sampled as keys. A default that depends on the section (a bass drum facing side 2, a section's equipment) is written as a key at tick 0 for each performer. OpenMarch writes a section's facing default only in a show where at least one Facing cue turns a performer (a Facing cue that turns only props doesn't count), so a show without such a cue has no `facing` and reads as before `0.4.0`.
- **A value that needs more than a name to draw** (a look's colors, an equipment picture) goes in a table the keys point to, added with the cue type.

### Facing

`facing` (optional, since schema `0.4.0`) says where each performer faces through the show. It is a linear [track](#tracks) per performer, keyed by tick, not by page, so a turn can start and land on any count. Readers that don't know the field drop it.

```json
{
  "facing": [
    {
      "marcherId": "1",
      "keys": [
        { "tick": 2400, "easeTicks": 960, "degrees": 180 }
      ]
    }
  ]
}
```

That performer faces the front, turns to the back over the 2 counts before count 5, and is facing back on count 5.

- **Degrees:** 0 front, 90 side 2 (the audience's right), 180 back, 270 or -90 side 1, anticlockwise seen from above. They are not wrapped: 350 then 370 turns 20 degrees, and 0 then 360 is a full spin. The writer picks which way round by the numbers it writes.
- **Before the first key**, and with no entry, a performer faces the front. A section that starts facing a side gets a key at tick 0 (from OpenMarch, in a show where at least one Facing cue turns a performer; see [Tracks](#tracks)).
- A prop's facing uses the same keys, on the prop (`props.items[].facing`).

`rotation_degrees` on a coordinate is an older, per-page field that OpenMarch doesn't write. A reader that knows `facing` ignores it.

```typescript
import { facingAt, TICKS_PER_BEAT } from '@openmarch/schema';

const entry = show.facing?.find((f) => f.marcherId === '1');
const degrees = entry ? facingAt(entry.keys, beat * TICKS_PER_BEAT) : 0;
```

### Visible

`visible` (optional, since schema `0.4.0`) says when each performer is drawn. It is a step [track](#tracks) per performer: shown before the first key and with no entry, then each key's value from its tick on. A hidden performer is not drawn and has no label. Only a `visible` entry hides a performer: the older per-page `performerAppearance` `visible` is not used for hiding, in any file. Phones have always drawn those performers, so an older show looks as it did; OpenMarch's Visible cues are written here instead.

```json
{ "visible": [{ "marcherId": "3", "keys": [{ "tick": 4320, "visible": false }] }] }
```

A prop's visibility uses the same keys, on the prop. Reader: `visibleAt(keys, tick)`.

### Props

`props` (optional, since schema `0.4.0`) holds the footprint of what stands or lies on the field besides the performers: tarps, platforms, backdrops, and placed equipment such as a marimba. Readers that don't know the field drop it and show the performers as before. Files without it are unchanged and still valid.

Props are kept apart from `performers`, `coordinates` and `exactPaths`, with their own ids (a prop and a performer may share one), so an older reader never draws a prop as a marcher.

```json
{
  "props": {
    "items": [
      {
        "id": "1",
        "label": "Tarp",
        "fillRgba": "rgba(40, 90, 160, 0.6)",
        "rings": [{ "points": [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]] }],
        "size": [
          { "tick": 0, "widthSteps": 16, "depthSteps": 8 },
          { "tick": 4320, "easeTicks": 1920, "widthSteps": 16, "depthSteps": 16 }
        ]
      }
    ],
    "coordinates": [{ "propId": "1", "pageId": "1", "xSteps": 0, "ySteps": 20 }],
    "exactPaths": []
  }
}
```

#### The footprint

`rings` is the prop seen from above: one or more rings, each straight lines through points, in order. There are no other shape kinds: a rectangle is four points, a circle is a ring of points around it, an arc is its points filled to the chord, and a 3D model is the outline of its shadow, which may take several rings. A prop keeps its rings for the whole show.

Each point is `[x, y]` in the prop's own frame, as a share of its width (x, toward the audience's right) and depth (y, toward the back), from -0.5 to 0.5.

**Drawing it**, as OpenMarch does:

- **Fill every ring on its own** in `fillRgba`. There are no holes: a ring inside another is drawn on top of it.
- **Outline every ring.** `closed` (default true) says whether the outline joins the last point back to the first. An open ring is still filled.
- **Color:** `fillRgba`, written `rgba(r, g, b, a)` with or without spaces. Left out, or one a reader can't read: `rgba(128,128,128,0.6)`.
- **Order:** props are drawn under the performers, in the order of `items`.

#### Where a prop is

A prop moves as a marcher does. `props.coordinates` gives its **center** on every page, on the same axes as `coordinates`, and it travels in a straight line between pages. Every prop has a coordinate on every page (PR-3). `props.exactPaths` is the same format as the show's [`exactPaths`](#exact-paths), with the prop's id as `marcherId`, and gives its real walk where it has one. `createExactPathReader({ pages: show.pages, exactPaths: show.props?.exactPaths })` plays them.

#### How a prop changes

Three [tracks](#tracks) on the prop: `size` (required), `facing` and `visible`. `visible` is the only way a prop is absent: one that comes on part way through has a key that hides it at tick 0.

To place a prop at a tick: scale its rings by the width and depth, turn them by the facing `degrees` anticlockwise seen from above, and move them to the center. With `.om`'s y up the field, the point `(x, y)` goes to `(x cos − y sin, x sin + y cos)`. In a y-down system (OpenMarch on screen, SVG) negate the turn along with y. The rings never change, so a reader can build them once and move them with a matrix.

#### Rules

A prop that breaks a rule is skipped by a reader, and the rest of the show is read ([Reading and checking](#reading-and-checking)). Strict validation, which a writer uses on its own output, refuses it, and each problem names its rule. The [track rules](#tracks) TR-1 to TR-3 apply to the prop's tracks too.

| Rule | |
| ---- | --- |
| PR-1 | Prop ids are unique. |
| PR-2 | A prop has at least one ring. A ring has at least 3 points when closed and 2 when open, each within -0.5 to 0.5 (a rounding error of up to 1e-9 over is allowed). |
| PR-3 | Every prop has exactly one coordinate on every page, and every coordinate names a prop in `items` and a page in `pages`. |
| PR-4 | Every exact path's `marcherId` names a prop in `items`. The exact path rules apply too. |

`checkProps(props)` checks PR-1, PR-2, PR-4 and the part of PR-3 within `props`; `checkShow(show)` checks the rest of PR-3 against the pages. The track rules are checked by validation.

#### Reading a prop

```typescript
import { propStateAt, TICKS_PER_BEAT } from '@openmarch/schema';

for (const prop of show.props?.items ?? []) {
  const state = propStateAt(prop, beat * TICKS_PER_BEAT);
  if (!state.visible) continue;
  prop.rings; state.widthSteps; state.depthSteps; state.facingDegrees;
}
```

[`examples/props.om`](examples/props.om) has a tarp that grows, a round platform that turns and follows an exact path, a backdrop drawn as an arc that is hidden until set 2, and a marimba of two rings; and a performer who is hidden from set 2.

#### Changing the format later

A reader drops keys it doesn't know on a prop or a ring, so a later version can add optional ones (a height, artwork, true curves beside the points) and today's readers still draw the footprint. `rings` stays points: a richer outline goes in a new key, with `rings` still holding the straight-line version. The same holds in `schema.json`. The cost is that a misspelled optional key is dropped without an error, and its default applies.

#### Writing from OpenMarch

- Every Outline type is written as points, as OpenMarch draws it: a circle as its ring of points, an arc as its points (closed, filled to its chord), a freehand line open or closed as drawn. A ring that comes down to 2 points is written open.
- A prop drawn as a 3D model is written as its outline from above, at the size OpenMarch draws it: a built-in model at its real size, an imported one at its single scale. OpenMarch places and turns a model about its own origin, which often isn't the middle of its outline (a podium tower's outline sits 0.4 m behind it). So the box is **centred on the model's origin**, and is twice the farthest outline point on each axis: with `halfX` the largest `|x|` and `halfY` the largest `|y|` of the outline, divide each point by `2·halfX` and `2·halfY`, and write those as `size`. A prop's coordinate is then the model's origin, and its rings turn about it as in OpenMarch. A model's `size` is that drawing box, not a measurement: it can be larger than the model. A model is never stretched, so its `size` changes only when OpenMarch scales it.
- `easeTicks` is the turning or resizing time itself. OpenMarch stores a transition that counts the cue's own count too, so it is (transition − 1) × 480.
- An ease never starts before the key before it (TR-3). Where OpenMarch starts a change before the last one has landed, write the keys so each ease fits, from the in-between value OpenMarch shows.
- OpenMarch's own points have y down the screen, and a model's z points toward the audience: convert both to `.om`'s y up the field, as for the field.
- Sizes are steps: meters ÷ 0.0254 ÷ `inchesPerStep`.
- Check the file with `validateOpenMarchData` before it leaves OpenMarch, and tell the director about anything it refuses.

#### Not in this version

Height, artwork on a prop (a tarp's printed image) and 3D models. A reader draws the footprint in `fillRgba`.

**Cropping is planned, not in this version.** OpenMarch will let a tarp crop instead of stretch when its size changes: the tarp stays put on the floor and the part shown grows or shrinks from an edge, as it unrolls or folds. Until then, a cropping tarp is written as the part shown: its `size` and center are that part's, so every reader draws an unroll in the right place (a tarp that isn't a rectangle is stretched to it). Cropping will come as an optional `crop` track on the prop, added with that feature in OpenMarch, for readers that draw the tarp's artwork. Don't use the name `crop` for anything else.

### Drawing a show

What a reader draws at a moment (`tick`, 480 per beat from the start of the show; playback turns time into ticks through `tempoSections`):

1. **The field**, from `metadata.performanceArea`.
2. **Each prop** whose `visible` is true at the tick, under the performers, in the order of `items`: its center from `props.coordinates` (a straight line between the sets around the tick, or its exact path where `createExactPathReader` gives one), its size and facing from `propStateAt`, then its rings filled and outlined as in [The footprint](#the-footprint).
3. **Each performer** whose `visible` is true at the tick: its spot from `coordinates` (a straight line between sets, or its exact path), its facing from `facingAt`, and its look from `performerAppearance` (whose `visible` doesn't hide anyone).

Everything above is the format's to say. What a reader chooses: how a performer's dot and facing look, line widths, labels and colors other than `fillRgba`, whether it shows a step track's change while it eases, and what it tells the user about parts it skipped. A reader should tell the user when it skips a part (`skipped` names the prop by its id, and by its label where the file gives one), so a missing prop doesn't go unexplained.

#### One moment, worked out: `showStateAt`

`showStateAt(show, tick, read)` works all of that out for one moment, so every reader draws the same thing. Pass it a show as `readOpenMarchShow` gives it, and the read result as the third argument, which says which `omSchemaVersion` the file itself carried (see below). It returns plain numbers:

```typescript
import { createShowStateReader, readOpenMarchShow, showStateAt, TICKS_PER_BEAT } from '@openmarch/schema';

const read = readOpenMarchShow(JSON.parse(text));
if (read.success) {
  const state = showStateAt(read.data, beat * TICKS_PER_BEAT, read);
  state.performers; // [{ id, xSteps, ySteps, facingDegrees, visible }], in `performers` order
  state.props;      // [{ id, label, fill, visible, xSteps, ySteps, facingDegrees, widthSteps, depthSteps, rings }], in `items` order

  // Many moments of one show: prepare it once
  const reader = createShowStateReader(read.data, read);
  reader.stateAt(tick);
}
```

- **Where.** A performer or prop follows its exact path where there is one, and otherwise walks a straight line from set to set. Pages are taken in `startBeatIndex` order. The walk into a set runs from its page's start to where the next page starts (in a file older than `0.4.0`, the pages' durations time the walks instead: see below); the last page's walk lasts its `counts` where it has them (from `0.4.0`), and otherwise its `duration`, timed by `tempoSections` (a tempo-0 first beat may be listed or left out). Before the second page everyone stands on the first set, and after the last walk on the last set.
- **Straight-line speed depends on the file's `omSchemaVersion`**, so a show saved before `0.4.0` looks as it always has on a phone (within the limits below):
  - **`0.4.0` and later:** a steady speed in ticks, as OpenMarch plays it, so a tempo change in the middle of a move doesn't change the step size (`straightLineAt`).
  - **Before `0.4.0`, or no version:** the phones' (OTM's) own timing for these files (`straightLineByTimeAt`). The tick is put on the music clock: `beatTimeAtTick`, seconds from the first counted beat timed by `tempoSections`, which is where a phone stands when stepped to that count (a phone's own count list stops working after a listed tempo-0 first beat; the music clock leaves that beat out). Which walk and how far along it come from that time and the pages' `duration`s, at a steady speed in playback time (`pageTimesMs`): the walk into set 2 starts at 0 s, each walk lasts its page's `duration` (the first page's isn't used), and a phone moves on to the next walk 1 ms before it starts (`PAGE_SWITCH_EARLY_MS`). Inside a move with a tempo change, the slower counts cover more ground. Where the durations don't add up to the tempo, the walks follow the durations, not the ticks: a performer can still be walking into a set after its page's tick has passed. [`examples/tempo-durations.om`](examples/tempo-durations.om) is such a file.
  - **When the older rule matches a phone.** In a file whose page `duration`s add up to its `tempoSections` (each page's `duration` is the time of its counts at their tempos), which is what OpenMarch writes, the music clock and the durations agree at every page start, and the rule gives what a phone draws at every tick, whether it is stepped to a count or playing.
  - **Where it can differ.** Only in a file whose durations don't add up to its tempo, such as a hand-made or hand-edited one:
    - **A page's first count reached with Next page.** A phone then jumps to the page's start on the durations' clock, where the walk into the set before has ended, so performers stand on that set. The rule puts the tick on the music clock, where they may still be walking into it (or have started the next walk).
    - **Exact paths and tracks** (`0.3.x` files can carry exact paths; facing, visible and a prop's size are tracks) are read at the tick itself. A phone reads them at the tick its page time maps to after scaling that time into the page's beats, which is a different tick inside a page whose duration is off. Only straight lines, performers' and props' alike, follow the phones' clock.
    - The fixture for `tempo-durations.om` holds the rule, not a phone: at its `page 4 starts` moment (tick 8160, 10 s on the music clock, where the durations put page 4 at 10.5 s) marcher T1 is still walking into set 3, while a phone stepped there with Next page shows T1 on set 3.
  - `straightLinesInTicks(version)` says which, from the version the file carried. The two agree in a move with one tempo whose page durations add up to it, as OpenMarch writes them.
  - **A file with no `omSchemaVersion` counts as older.** Reading fills a missing version with the schema's default (`SCHEMA_VERSION`), so the parsed show can't tell such a file from a new one. `readOpenMarchShow` also returns `fileSchemaVersion`, what the file itself carried (`undefined` when nothing), and `fileSchemaVersionOf(json)` gives the same from the raw JSON. **Always pass the read result** (or `{ fileSchemaVersion }`) as the last argument of `showStateAt` and `createShowStateReader`. Without it they go by `show.omSchemaVersion`, which a file without a version has as the default, so it walks in ticks. They can't catch that themselves: OpenMarch writes that same version into new files, so the default looks the same whether the file carried it or not. [`examples/no-version.om`](examples/no-version.om) is `straight-lines.om` without a version, and its fixture matches.
- **The last page's walk.** In a file from `0.4.0` whose last page has `counts`, as OpenMarch writes it, the walk into the last set lasts that many counts, and everyone then holds on the last set to the end of the show. Otherwise, and in every older file, it lasts the last page's `duration`. Without `counts`, nothing in a file says in how many counts OpenMarch walks into the last set: OpenMarch writes the last page's `duration` to the end of the music, while its last move is usually shorter (8 counts, say, with 40 counts of music left). Its exact paths end where its last move does, so every mover OpenMarch writes a path for arrives on time; a performer without a path on the last page (a reader skipped it) walks until the music ends. [`examples/fallbacks.om`](examples/fallbacks.om) has both, and [`examples/last-move.om`](examples/last-move.om) has `counts`.
- **When coordinates are missing** (reader fallbacks; validation doesn't catch these): a page with no coordinate for a performer or prop keeps the spot of the page before it; before its first coordinate it stands on that first one; with none at all, it stands at `(0, 0)`. Of two coordinates for one page, the first is used. Coordinates, exact paths and tracks are matched to a performer by `String(id)`.
- **Facing and visible.** From the tracks, with their defaults. Only a `visible` track hides a performer; the older `performerAppearance` `visible` doesn't. `rotation_degrees` is ignored.
- **Hidden** performers and props are included with `visible: false` and placed as usual, so a reader can skip them or draw them faint.
- **Prop rings** come placed on the field: each point scaled by the width and depth, turned by the facing and moved to the center, as OpenMarch draws it. `fill` is `fillRgba`, or `DEFAULT_PROP_FILL`.

**Axes.** Everything is in steps on the axes of `coordinates`: x from the center of the field, positive toward the audience's right (side 2); y from the y-origin, positive toward the back. That is y up, as on a drill chart with the audience at the bottom. A screen or SVG has y down, so negate y when drawing. Facing is in degrees: 0 toward the audience, 90 toward side 2, turning anticlockwise seen from above. A prop's own point `[x, y]` (as it faces front: x toward the audience's right, y toward the back) with width `w`, depth `d` and facing `f` lands at `center + (x·w·cos f − y·d·sin f, x·w·sin f + y·d·cos f)`. On a y-down screen, negate y and the turn together: the picture is the same, so the prop still turns anticlockwise by `f` as you look at the screen. In screen coordinates, where a positive angle turns clockwise, that is a turn by `−f`, which is how OpenMarch draws it (facing 90 is drawn at rotation −90).

**For a UI thread.** The maths is in small pure functions that take numbers and flat arrays, with no Zod and no closures, so an app can copy them into a worklet: `straightLineAt` and `straightLineByTimeAt` (pick one per show with `straightLinesInTicks`), `linearTrackAt`, `steppedTrackAt`, `placePropPoint`, `pageIndexAt`, `walkShare`, `easeShareAt`, and for timing `beatStartsMs`, `beatTimeAtTick`, `tickAtBeatTime`, `lastPageEndTick`, and the phones' page clock for older files, `pageTimesMs` and `pageAtTimeMs`. Exact paths have their own player (`createExactPathReader`).

**Expected results.** [`fixtures/show-state/`](fixtures/show-state/) has one file per example show (`examples/<name>.om` gives `fixtures/show-state/<name>.json`), shipped in the package (`@openmarch/schema/fixtures/show-state/props.json`). Each holds `source` (the example), `straightLines` (`"ticks"` or `"time"`: which straight-line rule the show's version picks), `moments` (each `tick` and `why` it was picked: the start, each page start, mid-move, inside an ease, before a track's first key, on a key, along an exact path, after the last page) and `states` (`showStateAt` at each, in the same order). A reader in any language can play the example and compare: within 1e-9 for straight lines, tracks and props, and within 0.01 step for a position on a curved exact path, where a reader may measure a cubic's length its own way (a table, say) as long as it stays within that. The files come from `bun run generate-fixtures`. The tests check `showStateAt` against them and against values worked out by hand, so a wrong change can't regenerate its way through.

The examples cover an older file (`straight-lines.om`, 0.2.0: playback-time straight lines, an appearance that doesn't hide), the same file without a version (`no-version.om`), an older file whose page durations don't add up to its tempo (`tempo-durations.om`), exact paths (`exact-paths.om`), props and tracks (`props.om`), the reader fallbacks (`fallbacks.om`), and a trimmed show exported by OpenMarch (`openmarch-export.om`); see [`examples/README.md`](examples/README.md).

**Importing them.** Every example also ships as `examples/<name>.om.json`, the same bytes under a name that Node, Jest, Metro and other bundlers load as JSON. A `.om` file is not JavaScript, so `require('@openmarch/schema/examples/props.om')` fails in a bundler: import the `.om.json` copy, or read the `.om` with `fs` where there is a file system.

```typescript
import fixture from '@openmarch/schema/fixtures/show-state/props.json';
import show from '@openmarch/schema/examples/props.om.json';
```

### Performance Area

The performance area defines the field layout including:

- Checkpoints for x/y axes (yard lines, hashes, sidelines)
- Step size in inches (e.g., 22.5" for 8-to-5)
- Field dimensions

## File Extensions

The OpenMarch Public Schema uses these file formats for saving and sharing shows:

| Extension | Name | Description |
| --------- | ---- | ----------- |
| `.om` | OpenMarch | Uncompressed JSON file containing show data |
| `.omz` | OpenMarch Zipped | Compressed JSON file for smaller file sizes |
| `.omt` | OpenMarch Tempo | Timing data only (metadata, pages, tempo, measures); no performers or coordinates |
| `.ompb` | OpenMarch Playback | Gzipped playback copy of a show for viewer apps: per-marcher moves and per-page path drawings |
| `.omp` | OpenMarch Package (Coming soon) | Compressed archive containing show data plus audio files and images |

> Note - the OpenMarch desktop app uses the `.dots` file extension which is not the same thing.
> A `.dots` an SQLite database file that is highly optimized for editing and interactivity.
> The [main OpenMarch repo](https://github.com/OpenMarch/OpenMarch) includes scripts for converting `.dots` files to-and-from `.om` files.

## Installation

```bash
npm install @openmarch/schema
```

## Usage

### Reading and writing files

The package supports both `.om` (raw JSON) and `.omz` (gzipped) formats. Format is detected automatically when reading.

**Reading** — pass file bytes as an `ArrayBuffer`; the reader decompresses gzip when needed and validates the result:

```typescript
import { fromOpenMarchSchemaFile } from '@openmarch/schema';

// Get bytes from your environment (e.g. Node, Bun, or browser)
const bytes = await file.arrayBuffer(); // or readFileSync(..., { encoding: null })
const schema = await fromOpenMarchSchemaFile(bytes);

// Access the data from the file
console.log(schema.performers, schema.coordinates);
```

**Writing** — use `toOpenMarchFile` with `compressed: false` for `.om` or `compressed: true` for `.omz`:

```typescript
import { toOpenMarchFile } from '@openmarch/schema';

const bytes = await toOpenMarchFile(schema, { compressed: true }); // .omz
// or
const bytes = await toOpenMarchFile(schema, { compressed: false }); // .om

// Write bytes with your environment's API (e.g. fs.writeFile, Bun.write, or Blob/File in browser)
await Bun.write('show.omz', bytes);
```

### Reading and writing OpenMarch Tempo (.omt) files

The `.omt` format stores only timing data (metadata, pages, tempo sections, optional measures). Use it when you need to share or edit timing without performer or coordinate data.

```typescript
import { fromOpenMarchTempoDataFile, toOpenMarchTempoDataFile } from '@openmarch/schema';

// Read .omt file (supports raw JSON or gzipped)
const bytes = await file.arrayBuffer();
const tempo = await fromOpenMarchTempoDataFile(bytes);

// Write .omt file
const out = await toOpenMarchTempoDataFile(tempo, { compressed: false });
await Bun.write('show.omt', out);
```

### Reading and writing OpenMarch Playback (.ompb) files

`.ompb` files are always gzipped when written. Reading detects gzip, so plain JSON also works. Both directions validate against the schema and every checker rule, so a file that breaks a rule is never written.

```typescript
import { fromOpenMarchPlaybackFile, toOpenMarchPlaybackFile } from '@openmarch/schema';

const playback = await fromOpenMarchPlaybackFile(await file.arrayBuffer());

const bytes = await toOpenMarchPlaybackFile(playback);
await Bun.write('show.ompb', bytes);
```

[`examples/`](examples/) has valid `.ompb` files (gzipped, plus a readable `.json` copy of each) for testing a reader in any language.

To check data without throwing, use `safeValidateOpenMarchPlaybackData(data)`. It returns `{ success: true, data }` or `{ success: false, issues }`, where each issue has a stable `code` (such as `coverage.gap` or `point.missingAtPage`), a `path` into the file, a `message`, and the `marcherId` when the problem is about one marcher. Match on `code`, not on `message`. The throwing functions throw a `PlaybackValidationError` with the same `issues`.

```typescript
import { safeValidateOpenMarchPlaybackData } from '@openmarch/schema';

const result = safeValidateOpenMarchPlaybackData(data);
if (!result.success) {
  for (const issue of result.issues) console.log(issue.code, issue.marcherId, issue.message);
}
```

### Reading and checking

A reader and a writer treat a broken file differently.

- **Readers skip what's broken in the optional parts added since `0.3.0`.** A prop, a prop's `facing` or `visible` track or color, a prop's coordinate or exact path, a performer's entry in a track (`facing`, `visible`), a performer's exact paths, or a page's `counts` that break a rule are skipped, and the rest of the show is read. A skipped track means its default (front, shown), a skipped color the default gray, and a page that loses its `counts` is timed as if it had none. A prop that loses a page's coordinate is skipped, and a skipped prop's coordinates and paths go with it. A prop whose exact path is skipped walks straight between those sets; of two paths that overlap in time, the later is skipped. When one of a performer's top-level exact paths breaks a rule (overlapping another of theirs included), **all** of that performer's paths are skipped, so they walk straight lines rather than standing still through the move that broke; each skipped entry is listed. Of two entries with one id, the first is kept. Anything else that breaks a rule (performers, pages, coordinates, tempo) still refuses the whole show, as before.
- **Writers check strictly.** `validateOpenMarchData` and `safeValidateOpenMarchData` refuse anything that breaks a stated rule (EP, PR, TR), so a writer catches its own mistake before the file leaves it. The only references they check across fields are inside `props` (PR-3, PR-4). They don't check that a coordinate, exact path or track entry names a performer or page, that every performer has a coordinate on every page, or that performer and page ids are unique: a reader's fallbacks cover those ([Drawing a show](#one-moment-worked-out-showstateat)), and a file that relies on them still passes.

```typescript
import { readOpenMarchShow, safeValidateOpenMarchData } from '@openmarch/schema';

// A reader: what was skipped, and why
const result = readOpenMarchShow(JSON.parse(text));
if (result.success) {
  result.data;    // the show, without the broken parts
  result.skipped; // [{ path: ['props', 'items', 3], id: '4', label: 'Marimba 1', message: 'PR-2: point [0.502, 0.1] is outside -0.5 to 0.5' }]
}

// A writer: before saving or uploading
const check = safeValidateOpenMarchData(show);
```

`parseOpenMarchSchema`, `safeParseOpenMarchSchema` and `fromOpenMarchSchemaFile` read as a reader, skipping the same parts without listing them.

Each skipped part has `path` (where it was) and `message` (why, with the rule's id). It also has `id` when the part names its owner as a string: the prop's id for anything under `props` (a prop, its track or color, a coordinate's `propId`, an exact path's `marcherId`), the page's `id` for a page's `counts`, otherwise the performer's `marcherId` (an exact path, a track entry). A part under `props` also has the prop's `label` when the file gives one and the prop's own entry is readable: for a skipped prop, its track or color, and for a coordinate or exact path of a prop that was kept. A part that names no one has no `id`: a field that isn't a list, an entry that isn't an object, or one without a string id.

**In another language**, with `schema.json`: a prop, a prop coordinate and each performer track entry are named in `$defs` (`Prop`, `PropCoordinate`, `FacingEntry`, `VisibleEntry`), and an exact path entry is `#/properties/exactPaths/items`. Check each one against its definition and drop those that fail (for an exact path, every path of that performer), then check the rest of the show against the whole schema. The rules JSON Schema can't express (ticks that increase, eases that fit, paths that don't overlap, unique ids, references, every page) are the reader's to check, as `readOpenMarchShow` does.

### Validating Show Data

```typescript
import { parseOpenMarch, safeParseOpenMarch, isOpenMarch } from '@openmarch/schema';

// Throws on invalid data
const show = parseOpenMarch(jsonData);

// Returns { success: true, data } or { success: false, error }
const result = safeParseOpenMarch(jsonData);

// Type guard
if (isOpenMarch(data)) {
  // data is typed as OpenMarch
}
```

### Using Types

```typescript
import type { OpenMarch, Performer, Page, Coordinate } from '@openmarch/schema';
```

### Accessing Schemas Directly

```typescript
import { OpenMarchSchema, PerformerSchema, PageSchema } from '@openmarch/schema';

// Use for custom validation logic
const performer = PerformerSchema.parse(data);
```

### Validating OpenMarch Tempo (.omt) data

```typescript
import {
  parseOpenMarchTempoDataSchema,
  safeParseOpenMarchTempoDataSchema,
  isValidOpenMarchTempoData,
} from '@openmarch/schema';

// Throws on invalid data
const tempo = parseOpenMarchTempoDataSchema(jsonString);

// Returns { success: true, data } or { success: false, error }
const result = safeParseOpenMarchTempoDataSchema(jsonString);

// Type guard
if (isValidOpenMarchTempoData(data)) {
  // data is typed as OpenMarchTempoData
}
```

### JSON Schema

Generated JSON Schemas are available at `schema.json` (full show), `schema-tempo.json` (tempo-only) and `schema-playback.json` (`.ompb`) for use with other languages and tools. `schema-playback.json` describes the shape only: the checker's rules need this package.

They are JSON Schema 2020-12 and compile with a validator's default settings, Ajv's strict mode included (`new Ajv2020().compile(schema)`).

`schema.json` and `schema-tempo.json` allow fields they don't know at the top level (and, for tempo, in `metadata`), as this package's reader does, so files from a newer version still validate. Fields inside known objects stay strict, except under `props` and the performer tracks (`facing`, `visible`): there, keys the schema doesn't know are allowed and a key with a default may be left out, so a later version can add to them. The cost is that a misspelled optional key there is not caught and its default applies.

## Development

```bash
bun install          # Install dependencies
bun test             # Run tests
bun run build        # Build to dist/
bun run generate-schema  # Regenerate schema.json, schema-tempo.json and schema-playback.json
bun run generate-examples  # Regenerate the example .ompb files in examples/
bun run generate-fixtures  # Regenerate fixtures/show-state/ (what showStateAt gives for each example) and the examples' .om.json copies
```

**Publishing a pre-release** (a version such as `0.6.0-next.1`): `npm publish --tag next`. Without `--tag`, npm points `latest` at the pre-release, and every plain `npm install @openmarch/schema` gets the draft. Publish the release itself (`0.6.0`) without a tag.

`SCHEMA_VERSION` (the file format, written as `omSchemaVersion`, now `0.4.0`) and the package version (`0.6.0`) are separate numbers: the format changes only when files change.
