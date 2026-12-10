import { z } from 'zod';

/** One problem with a request, without the value that caused it. */
export const issueSchema = z.object({
  path: z.string(),
  message: z.string(),
});
export type Issue = z.infer<typeof issueSchema>;

/** The body of every error the server answers. `issues` comes with a 400. */
export const apiErrorSchema = z.object({
  statusCode: z.number().int(),
  message: z.string(),
  issues: z.array(issueSchema).optional(),
});
export type ApiError = z.infer<typeof apiErrorSchema>;
