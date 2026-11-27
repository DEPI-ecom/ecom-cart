import { z } from 'zod';

// IDs for users, products and addresses come from the User and Catalog services,
// which generate cuids. Accept any safe id string instead of requiring a UUID.
const idSchema = z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/, 'Invalid id');

export const addItemSchema = z.object({
    productId: idSchema,
    quantity: z.number().int().min(1).max(999)
});
export const updateItemSchema = z.object({
    quantity: z.number().int().min(1).max(999)
});
export const itemIdSchema = idSchema;

export function parse(schema, value) {
    const result = schema.safeParse(value);
    if (result.success) return result.data;
    const e = new Error('The request contains invalid fields.');
    e.statusCode = 400;
    e.code = 'VALIDATION_ERROR';
    e.details = result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
    throw e;
}