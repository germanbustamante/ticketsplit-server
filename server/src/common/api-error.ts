import { HttpException } from '@nestjs/common';
import { apiErrorSchema, type ApiError } from '@ticketsplit/contract';
import type { z } from 'zod';

/** A body that does not match its schema: each problem by path, never echoing the value back. */
export function invalidRequest(error: z.ZodError): ApiError {
  return {
    statusCode: 400,
    message: 'Invalid request',
    issues: error.issues.map((issue) => ({
      path: issue.path.map(String).join('.'),
      message: issue.message,
    })),
  };
}

/**
 * What a client is told about an error outside HTTP (a WebSocket acknowledgement): the same
 * shape and status as the REST API would answer. Anything that is not an HttpException is a bug,
 * and the client learns nothing about it.
 */
export function toApiError(error: unknown): ApiError {
  if (error instanceof HttpException) {
    const response = apiErrorSchema.safeParse(error.getResponse());
    if (response.success && response.data.issues !== undefined) return response.data;
    return { statusCode: error.getStatus(), message: error.message };
  }
  return { statusCode: 500, message: 'Something went wrong' };
}
