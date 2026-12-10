import {
  BadRequestException,
  ForbiddenException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { z } from 'zod';

import { invalidRequest, toApiError } from './api-error.js';

describe('toApiError', () => {
  it('keeps the status and message of an HTTP exception', () => {
    expect(toApiError(new ForbiddenException('Not yours'))).toEqual({
      statusCode: 403,
      message: 'Not yours',
    });
    expect(toApiError(new UnprocessableEntityException('No such line'))).toEqual({
      statusCode: 422,
      message: 'No such line',
    });
  });

  it('keeps the issues of an invalid request', () => {
    const parsed = z.object({ lineId: z.string() }).safeParse({ lineId: 7 });
    if (parsed.success) throw new Error('expected a failure');
    const error = invalidRequest(parsed.error);

    expect(toApiError(new BadRequestException(error))).toEqual(error);
    expect(error.issues).toEqual([
      { path: 'lineId', message: 'Invalid input: expected string, received number' },
    ]);
  });

  it('tells nothing about an unexpected error', () => {
    expect(toApiError(new Error('connection string postgres://secret'))).toEqual({
      statusCode: 500,
      message: 'Something went wrong',
    });
  });
});
