import { z } from "zod";

const responseMetadataSchema = z.object({
	service: z.literal("control-plane"),
	checkedAt: z.iso.datetime(),
});

export const healthResponseSchema = responseMetadataSchema.extend({
	status: z.literal("ok"),
});

export const readyResponseSchema = responseMetadataSchema.extend({
	status: z.literal("ready"),
});

export const notReadyResponseSchema = responseMetadataSchema.extend({
	status: z.literal("not_ready"),
});

export const readinessResponseSchema = z.discriminatedUnion("status", [
	readyResponseSchema,
	notReadyResponseSchema,
]);

export const apiErrorResponseSchema = z.object({
	code: z.string().min(1),
	errorId: z.string().min(1),
	message: z.string().min(1),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
export type ReadinessResponse = z.infer<typeof readinessResponseSchema>;
export type ApiErrorResponse = z.infer<typeof apiErrorResponseSchema>;

export const healthResponseJsonSchema = z.toJSONSchema(healthResponseSchema, {
	target: "draft-7",
});

export const readyResponseJsonSchema = z.toJSONSchema(readyResponseSchema, {
	target: "draft-7",
});

export const notReadyResponseJsonSchema = z.toJSONSchema(
	notReadyResponseSchema,
	{
		target: "draft-7",
	},
);
