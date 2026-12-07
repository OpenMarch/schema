import { z } from "zod";
import { ExactPathListSchema } from "../exact-path/schema";
import { FacingKeySchema } from "../facing/schema";
import { RgbaSchema } from "../rgba";
import { checkProps, type Prop, type PropRule, type PropsData } from "./props";

// The rules a shape can't express are checked by `checkProps`, so every
// problem names its rule. `.meta()` only adds the same limits to the JSON
// Schema, for readers in other languages.

const finite = z.number({ error: "must be a finite number" });
const tick = (description: string) =>
	z.number().meta({ type: "integer", minimum: 0, description });

const PropPointSchema = z.tuple([finite, finite]).meta({
	minItems: 2,
	maxItems: 2,
	items: false,
	description:
		"[x, y] in the prop's own frame: a share of its width (x, toward the audience's right) and depth (y, toward the back), each -0.5 to 0.5 (PR-4)",
});

export const PropRingSchema = z.object({
	points: z.array(PropPointSchema).meta({
		minItems: 2,
		description: "Straight lines through these points, in order (PR-4)",
	}),
	closed: z.boolean().default(true).meta({
		description:
			"True joins the last point to the first and can be filled. False is an open line, such as a backdrop drawn as an arc",
	}),
});

export const PropSizeKeySchema = z.object({
	tick: tick(
		"When this size is fully in place: whole ticks from the start of the show, 480 per beat (PR-2)",
	),
	easeTicks: z.number().default(0).meta({
		type: "integer",
		minimum: 0,
		description:
			"How long the change takes, in ticks: it runs at an even speed and ends on `tick`. 0 changes on the tick. No longer than the gap to the key before (PR-3)",
	}),
	widthSteps: finite.positive().meta({
		description: "Size across, along the prop's own x, in steps",
	}),
	depthSteps: finite.positive().meta({
		description: "Size front to back, along the prop's own y, in steps",
	}),
});

export const PropVisibleKeySchema = z.object({
	tick: tick("The tick the prop is shown or hidden on (PR-2)"),
	visible: z.boolean(),
});

export const PropSchema = z.object({
	id: z.string().meta({
		description:
			"Unique among props (PR-1). Props have their own ids, apart from performers': a prop and a performer may share one",
	}),
	label: z.string().meta({ description: 'Shown on the prop, such as "P1"' }),
	fillRgba: RgbaSchema.optional(),
	underPerformers: z.boolean().default(false).meta({
		description:
			"True draws the prop under the performers, as for a tarp they march over. False draws it over them",
	}),
	rings: z.array(PropRingSchema).meta({
		minItems: 1,
		description:
			"The prop's footprint seen from above: one or more rings of points in its own frame. It keeps this shape for the whole show; `size` stretches it (PR-4)",
	}),
	size: z.array(PropSizeKeySchema).meta({
		minItems: 1,
		description:
			"The prop's width and depth over time. Before the first key: the first key's size",
	}),
	facing: z.array(FacingKeySchema).optional().meta({
		minItems: 1,
		description:
			"Where the prop's front points over time, as a performer's facing: it turns the whole footprint about its center. Left out: front (0)",
	}),
	visible: z.array(PropVisibleKeySchema).optional().meta({
		minItems: 1,
		description:
			"When the prop is shown and hidden. Left out, and before the first key: shown",
	}),
});

export const PropCoordinateSchema = z.object({
	propId: z.string(),
	pageId: z.string(),
	xSteps: finite.meta({
		description: "The prop's center, on the same axes as `coordinates`",
	}),
	ySteps: finite,
});

/**
 * Props and placed equipment (since schema 0.4.0): each one's footprint on
 * the field. A prop moves as a marcher does: `coordinates` gives its center
 * on each page, it travels in a straight line between pages, and `exactPaths`
 * (with the prop's id as `marcherId`) gives its real walk where it has one.
 * Its size, facing and visibility are keyed by tick on the prop. Rules PR-1
 * to PR-6 apply; see the README.
 */
export const PropsSchema = z
	.object({
		items: z.array(PropSchema),
		coordinates: z.array(PropCoordinateSchema).meta({
			description:
				"Each prop's center on each page, as `coordinates` is for performers (PR-5)",
		}),
		exactPaths: ExactPathListSchema.optional().meta({
			description:
				"Exact paths for props: the same format and rules as the show's `exactPaths`, with a prop's id as `marcherId` (PR-6)",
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
