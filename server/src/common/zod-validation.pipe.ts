import { BadRequestException, type PipeTransform } from '@nestjs/common';
import type { ApiError } from '@ticketsplit/contract';
import type { z } from 'zod';

/**
 * Validates a request body against its schema in the contract and hands the handler the parsed,
 * typed value (trimmed, defaults applied). A bad body is a 400 that lists each problem by path,
 * never echoing the value back.
 */
export class ZodValidationPipe<Schema extends z.ZodType> implements PipeTransform<
  unknown,
  z.output<Schema>
> {
  constructor(private readonly schema: Schema) {}

  transform(value: unknown): z.output<Schema> {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    throw new BadRequestException({
      statusCode: 400,
      message: 'Invalid request',
      issues: result.error.issues.map((issue) => ({
        path: issue.path.map(String).join('.'),
        message: issue.message,
      })),
    } satisfies ApiError);
  }
}
