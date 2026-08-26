import { z } from 'zod';

/**
 * The API's contract, written down once and asserted everywhere.
 *
 * `.strict()` is the point of this file: if the API starts returning an extra
 * field nobody agreed to, the tests fail. A hand-written
 * `expect(body.title).toBe(...)` would silently pass.
 */
export const bookSchema = z
  .object({
    id: z.number().int().positive(),
    title: z.string().min(1).max(120),
    author: z.string().min(1),
    year: z.number().int().min(1400).max(2100),
  })
  .strict();

export const bookListSchema = z
  .object({
    items: z.array(bookSchema),
    total: z.number().int().nonnegative(),
  })
  .strict();

export const loginSuccessSchema = z
  .object({
    token: z.string().min(1),
    tokenType: z.literal('Bearer'),
    expiresIn: z.number().int().positive(),
  })
  .strict();

export const errorSchema = z
  .object({
    error: z.string().min(1),
  })
  .strict();

export const validationErrorSchema = z
  .object({
    error: z.literal('Validation failed'),
    errors: z
      .array(
        z
          .object({
            field: z.enum(['title', 'author', 'year']),
            message: z.string().min(1),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

export type Book = z.infer<typeof bookSchema>;
