import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';

import { ZodValidationPipe } from './zod-validation.pipe.js';

describe('ZodValidationPipe', () => {
  const pipe = new ZodValidationPipe(
    z.object({ name: z.string().trim().min(1), age: z.number().int().default(0) }),
  );

  it('returns the parsed value', () => {
    expect(pipe.transform({ name: '  Ana ' })).toEqual({ name: 'Ana', age: 0 });
  });

  it('answers 400 with every issue by path and without the values', () => {
    let error: unknown;
    try {
      pipe.transform({ name: '', age: 'secret-value' });
    } catch (caught) {
      error = caught;
    }
    if (!(error instanceof BadRequestException)) throw new Error('expected a BadRequestException');
    const body = error.getResponse();
    expect(body).toMatchObject({
      statusCode: 400,
      message: 'Invalid request',
      issues: [
        { path: 'name', message: expect.any(String) },
        { path: 'age', message: expect.any(String) },
      ],
    });
    expect(JSON.stringify(body)).not.toContain('secret-value');
  });
});
