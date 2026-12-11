// Checks that need more than one part of the show, which a field's own schema
// can't see. `OpenMarchSchema` stays a plain object (so `.omit()`, `.pick()`
// and `.extend()` work); the read and validate functions add these checks.

import { z } from "zod";
import { checkPropPages } from "./props/props";
import { OpenMarchSchema } from "./schema";
import type { OpenMarchShowData } from "./types";

/** The problems across fields in a show that already fits `OpenMarchSchema` */
export function checkShow(show: OpenMarchShowData): z.core.$ZodIssue[] {
	if (!show.props) return [];
	const pageIds = show.pages.map((p) => p.id);
	return checkPropPages(show.props, pageIds).map((problem) => ({
		code: "custom" as const,
		message: `${problem.rule}: ${problem.message}`,
		path: ["props", ...problem.path],
		params: { rule: problem.rule },
		input: undefined,
	}));
}

/** `OpenMarchSchema.safeParse` plus the checks across fields */
export function safeParseShow(
	data: unknown,
):
	| { success: true; data: OpenMarchShowData }
	| { success: false; error: z.ZodError } {
	const result = OpenMarchSchema.safeParse(data);
	if (!result.success) return result;
	const issues = checkShow(result.data);
	return issues.length
		? { success: false, error: new z.ZodError(issues) }
		: result;
}

/** `OpenMarchSchema.parse` plus the checks across fields */
export function parseShow(data: unknown): OpenMarchShowData {
	const result = safeParseShow(data);
	if (!result.success) throw result.error;
	return result.data;
}
