import { z } from 'zod';

/** `GET /v1/health`: the service is running. */
export const healthResponseSchema = z.object({ status: z.literal('ok') });
export type HealthResponse = z.infer<typeof healthResponseSchema>;

/**
 * `GET /v1/health/ready`: the service can reach its database. When it cannot,
 * the API answers 503 with an error response whose code is `not_ready`.
 */
export const readinessResponseSchema = z.object({ status: z.literal('ready') });
export type ReadinessResponse = z.infer<typeof readinessResponseSchema>;
