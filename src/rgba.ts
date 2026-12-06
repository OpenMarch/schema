import { z } from "zod";

export const RgbaSchema = z
	.string()
	.regex(/^rgba\(\d{1,3},\d{1,3},\d{1,3},(?:0(?:\.\d+)?|1(?:\.0+)?)\)$/, {
		message:
			"Must be a valid rgba color string - e.g. 'rgba(255,255,255,0.98)' (alpha 0–1)",
	});
