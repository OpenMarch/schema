// Public API for facing in `.om` files: the format, its rules (FC-1 to FC-3)
// and how to read a facing at a tick (FC-R).
export {
	checkFacing,
	type FacingEntry,
	type FacingKey,
	type FacingProblem,
	type FacingRule,
	facingAt,
} from "./facing";
export { FacingEntrySchema, FacingKeySchema, FacingListSchema } from "./schema";
