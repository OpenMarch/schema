// Public API for props in `.om` files: the format, its rules (PR-1 to PR-6)
// and how to read a prop's outline at a tick (PR-R).
export {
	checkProps,
	type Prop,
	type PropCoordinate,
	type PropOutlineKey,
	type PropPoint,
	type PropProblem,
	type PropRotationKey,
	type PropRule,
	type PropShape,
	type PropState,
	type PropsData,
	type PropVisibleKey,
	propStateAt,
} from "./props";
export {
	PropCoordinateSchema,
	PropOutlineKeySchema,
	PropRotationKeySchema,
	PropSchema,
	PropShapeSchema,
	PropsSchema,
	PropVisibleKeySchema,
} from "./schema";
