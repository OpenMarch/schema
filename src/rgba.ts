import { z } from "zod";

export const RgbaSchema = z
	.string()
	.regex(/^rgba\(\d{1,3},\d{1,3},\d{1,3},(?:0(?:\.\d+)?|1(?:\.0+)?)\)$/, {
		message:
			"Must be a valid rgba color string - e.g. 'rgba(255,255,255,0.98)' (alpha 0–1)",
	});

/**
 * A prop's color: `rgba(r, g, b, a)` with or without spaces after the commas,
 * as OpenMarch writes it, channels 0 to 255 and alpha 0 to 1.
 */
export const PropColorSchema = z
	.string()
	.regex(
		/^rgba\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*(?:0(?:\.\d+)?|1(?:\.0+)?)\s*\)$/,
		{
			message:
				"Must be an rgba color - e.g. 'rgba(40, 90, 160, 0.6)' (alpha 0–1)",
		},
	);
