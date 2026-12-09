import { z } from "zod";
import { skipBrokenParts } from "./read";
import { OpenMarchSchema, OpenMarchTempoDataSchema } from "./schema";
import type { OpenMarchShowData, OpenMarchTempoData } from "./types";

export type ValidationResult<T> =
	| { success: true; data: T }
	| { success: false; error: z.ZodError };

/**
 * Parse and validate a JSON string into a type-safe OpenMarchSchema object,
 * as a reader: a prop, track or performer track entry that breaks a rule is
 * skipped (see `readOpenMarchShow`, which also lists what it skipped). To
 * check a show strictly, as a writer, use `validateOpenMarchData`.
 * @param jsonString - The JSON string to parse and validate
 * @returns The parsed and validated OpenMarchSchema object
 * @throws {SyntaxError} If the JSON is invalid
 * @throws {z.ZodError} If the data doesn't match the schema
 */
export function parseOpenMarchSchema(jsonString: string): OpenMarchShowData {
	const data = JSON.parse(jsonString);
	return OpenMarchSchema.parse(skipBrokenParts(data).data);
}

/**
 * Safely parse and validate a JSON string into a type-safe OpenMarchSchema object,
 * as a reader, skipping broken props and tracks like `parseOpenMarchSchema`.
 * Returns a result object instead of throwing errors.
 * @param jsonString - The JSON string to parse and validate
 * @returns A result object with success status and either data or error
 */
export function safeParseOpenMarchSchema(
	jsonString: string,
): ValidationResult<OpenMarchShowData> {
	try {
		const data = JSON.parse(jsonString);
		const result = OpenMarchSchema.safeParse(skipBrokenParts(data).data);
		if (result.success) {
			return { success: true, data: result.data };
		}
		return { success: false, error: result.error };
	} catch (e) {
		if (e instanceof SyntaxError) {
			return {
				success: false,
				error: new z.ZodError([
					{
						code: "custom",
						path: [],
						message: `Invalid JSON: ${e.message}`,
					},
				]),
			};
		}
		throw e;
	}
}

/**
 * Validate an already-parsed object against the OpenMarch schema, strictly:
 * anything that breaks a rule, props and tracks included, fails. Writers use
 * this to check their output.
 * @param data - The object to validate
 * @returns The validated OpenMarchSchema object
 * @throws {z.ZodError} If the data doesn't match the schema
 */
export function validateOpenMarchData(data: unknown): OpenMarchShowData {
	return OpenMarchSchema.parse(data);
}

/**
 * Safely validate an already-parsed object against the OpenMarch schema.
 * Returns a result object instead of throwing errors.
 * @param data - The object to validate
 * @returns A result object with success status and either data or error
 */
export function safeValidateOpenMarchData(
	data: unknown,
): ValidationResult<OpenMarchShowData> {
	return OpenMarchSchema.safeParse(data);
}

/**
 * Check if data is a valid OpenMarch schema object.
 * Type guard function for use in conditionals.
 * @param data - The data to check
 * @returns True if the data is a valid OpenMarchSchema
 */
export function isValidOpenMarchData(data: unknown): data is OpenMarchShowData {
	return OpenMarchSchema.safeParse(data).success;
}

/**
 * Parse and validate a JSON string into a type-safe OpenMarchTempoData object.
 * @param jsonString - The JSON string to parse and validate
 * @returns The parsed and validated OpenMarchTempoData object
 * @throws {SyntaxError} If the JSON is invalid
 * @throws {z.ZodError} If the data doesn't match the schema
 */
export function parseOpenMarchTempoDataSchema(
	jsonString: string,
): OpenMarchTempoData {
	const data = JSON.parse(jsonString);
	return OpenMarchTempoDataSchema.parse(data);
}

/**
 * Safely parse and validate a JSON string into a type-safe OpenMarchTempoData object.
 * Returns a result object instead of throwing errors.
 * @param jsonString - The JSON string to parse and validate
 * @returns A result object with success status and either data or error
 */
export function safeParseOpenMarchTempoDataSchema(
	jsonString: string,
): ValidationResult<OpenMarchTempoData> {
	try {
		const data = JSON.parse(jsonString);
		const result = OpenMarchTempoDataSchema.safeParse(data);
		if (result.success) {
			return { success: true, data: result.data };
		}
		return { success: false, error: result.error };
	} catch (e) {
		if (e instanceof SyntaxError) {
			return {
				success: false,
				error: new z.ZodError([
					{
						code: "custom",
						path: [],
						message: `Invalid JSON: ${e.message}`,
					},
				]),
			};
		}
		throw e;
	}
}

/**
 * Validate an already-parsed object against the OpenMarch Tempo schema.
 * @param data - The object to validate
 * @returns The validated OpenMarchTempoData object
 * @throws {z.ZodError} If the data doesn't match the schema
 */
export function validateOpenMarchTempoData(data: unknown): OpenMarchTempoData {
	return OpenMarchTempoDataSchema.parse(data);
}

/**
 * Safely validate an already-parsed object against the OpenMarch Tempo schema.
 * Returns a result object instead of throwing errors.
 * @param data - The object to validate
 * @returns A result object with success status and either data or error
 */
export function safeValidateOpenMarchTempoData(
	data: unknown,
): ValidationResult<OpenMarchTempoData> {
	return OpenMarchTempoDataSchema.safeParse(data);
}

/**
 * Check if data is a valid OpenMarch Tempo schema object.
 * Type guard function for use in conditionals.
 * @param data - The data to check
 * @returns True if the data is a valid OpenMarchTempoData
 */
export function isValidOpenMarchTempoData(
	data: unknown,
): data is OpenMarchTempoData {
	return OpenMarchTempoDataSchema.safeParse(data).success;
}

/**
 * Get human-readable validation error messages.
 * @param error - The ZodError to format
 * @returns An array of formatted error messages
 */
export function formatValidationErrors(error: z.ZodError): string[] {
	return error.issues.map((e) => {
		const path = e.path.length > 0 ? `${e.path.join(".")}: ` : "";
		return `${path}${e.message}`;
	});
}
