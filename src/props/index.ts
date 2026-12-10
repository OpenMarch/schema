// Public API for props in `.om` files: the format, its rules (PR-1 to PR-4)
// and how to read a prop at a tick (PR-R).
export {
	checkProp,
	checkProps,
	DEFAULT_PROP_FILL,
	type Prop,
	type PropCoordinate,
	type PropPoint,
	type PropProblem,
	type PropRing,
	type PropRule,
	type PropSizeKey,
	type PropState,
	type PropsData,
	type PropVisibleKey,
	propStateAt,
} from "./props";
export {
	PropCoordinateSchema,
	PropRingSchema,
	PropSchema,
	PropSizeKeySchema,
	PropsSchema,
	PropVisibleKeySchema,
} from "./schema";
