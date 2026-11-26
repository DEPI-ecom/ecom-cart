import { z } from 'zod';

export const addItemSchema = z.object({
    productId: z.string().uuid(),
    quantity: z.number().int().min(1).max(999)
});
export const updateItemSchema = z.object({
    quantity: z.number().int().min(1).max(999)
});
export const itemIdSchema = z.string().uuid();

export function parse(schema, value) {
    const result = schema.safeParse(value);
    if (result.success) return result.data;
    const e = new Error('The request contains invalid fields.');
    e.statusCode = 400;
    e.code = 'VALIDATION_ERROR';
    e.details = result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
    throw e;
}