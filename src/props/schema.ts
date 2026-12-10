import { z } from "zod";
import { ExactPathListSchema } from "../exact-path/schema";
import { FacingKeySchema } from "../facing/schema";
import { PropColorSchema } from "../rgba";
import { trackKeySchema, trackSchema } from "../tracks/schema";
import { VisibleKeySchema } from "../visible/schema";
import { checkProps, type Prop, type PropRule, type PropsData } from "./props";

// The rules a shape can't express are checked by `checkProps`, so every
// problem names its rule. `.meta()` only adds the same limits to the JSON
// Schema, for readers in other languages.

const finite = z.number({ error: "must be a finite number" });

/** The box limit, with room for the rounding of a writer that divides by the box size (PR-2) */
const BOX = { minimum: -0.5 - 1e-9, maximum: 0.5 + 1e-9 } as const;

const PropPointSchema = z.tuple([finite, finite]).meta({
	minItems: 2,
	maxItems: 2,
	items: false,
	prefixItems: [
		{ type: "number", ...BOX },
		{ type: "number", ...BOX },
	],
	description:
		"[x, y] in the prop's own frame: a share of its width (x, toward the audience's right) and depth (y, toward the back), each -0.5 to 0.5 (PR-2)",
});

export const PropRingSchema = z
	.object({
		points: z.array(PropPointSchema).meta({
			minItems: 2,
			description:
				"Straight lines through these points, in order: at least 3 when closed, 2 when open (PR-2)",
		}),
		closed: z.boolean().default(true).meta({
			description:
				"Whether the ring's outline joins the last point back to the first. Every ring is filled either way, on its own",
		}),
	})
	.meta({
		// a closed ring needs 3 points (closed is true when left out)
		if: { properties: { closed: { const: true } } },
		// biome-ignore lint/suspicious/noThenProperty: JSON Schema's if/then keyword, not a promise
		then: { properties: { points: { type: "array", minItems: 3 } } },
	});

export const PropSizeKeySchema = trackKeySchema({
	widthSteps: finite.positive().meta({
		description: "Size across, along the prop's own x, in steps",
	}),
	depthSteps: finite.positive().meta({
		description: "Size front to back, along the prop's own y, in steps",
	}),
});

/** A prop's visibility key: the same as a performer's */
export const PropVisibleKeySchema = VisibleKeySchema;

export const PropSchema = z
	.object({
		id: z.string().meta({
			description:
				"Unique among props (PR-1). Props have their own ids, apart from performers': a prop and a performer may share one",
		}),
		label: z.string().meta({ description: 'Shown on the prop, such as "P1"' }),
		fillRgba: PropColorSchema.optional().meta({
			description:
				"The prop's fill color. Left out: rgba(128,128,128,0.6). A reader that can't read it uses that color instead of skipping the prop",
		}),
		rings: z.array(PropRingSchema).meta({
			minItems: 1,
			description:
				"The prop's footprint seen from above: one or more rings of points in its own frame, each filled on its own. It keeps this shape for the whole show; `size` stretches it (PR-2)",
		}),
		size: trackSchema(
			PropSizeKeySchema,
			"linear",
			"The prop's width and depth over time.",
		),
		facing: trackSchema(
			FacingKeySchema,
			"linear",
			"Where the prop's front points over time, as a performer's facing: it turns the whole footprint about its center. Left out: front (0).",
			0,
		).optional(),
		visible: trackSchema(
			PropVisibleKeySchema,
			"step",
			"Whether the prop is drawn over time. Left out: shown.",
			true,
		).optional(),
	})
	.meta({ id: "Prop" });

export const PropCoordinateSchema = z
	.object({
		propId: z.string(),
		pageId: z.string(),
		xSteps: finite.meta({
			description: "The prop's center, on the same axes as `coordinates`",
		}),
		ySteps: finite,
	})
	.meta({ id: "PropCoordinate" });

/**
 * Props and placed equipment (since schema 0.4.0): each one's footprint on
 * the field. A prop moves as a marcher does: `coordinates` gives its center
 * on each page, it travels in a straight line between pages, and `exactPaths`
 * (with the prop's id as `marcherId`) gives its real walk where it has one.
 * Its size, facing and visibility are keyed by tick on the prop. Rules PR-1
 * to PR-4 and, for its tracks, TR-1 to TR-3 apply; see the README.
 */
export const PropsSchema = z
	.object({
		items: z.array(PropSchema),
		coordinates: z.array(PropCoordinateSchema).meta({
			description:
				"Each prop's center on each page, as `coordinates` is for performers: one for every prop on every page (PR-3)",
		}),
		exactPaths: ExactPathListSchema.optional().meta({
			description:
				"Exact paths for props: the same format and rules as the show's `exactPaths`, with a prop's id as `marcherId` (PR-4)",
		}),
	})
	.superRefine((props, ctx) => {
		for (const problem of checkProps(props))
			ctx.addIssue({
				code: "custom",
				message: `${problem.rule}: ${problem.message}`,
				path: problem.path,
				params: { rule: problem.rule satisfies PropRule },
			});
	});

// Parsed data must fit the hand-written types the functions take.
type Assert<T extends true> = T;
type _PropFits = Assert<
	z.output<typeof PropSchema> extends Prop ? true : false
>;
type _PropsFit = Assert<
	z.output<typeof PropsSchema> extends PropsData ? true : false
>;
