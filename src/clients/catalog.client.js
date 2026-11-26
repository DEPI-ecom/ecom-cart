import { env } from '../config/env.js';
import { internalClient, unwrap, dependencyError } from './http.js';

// Uses Catalog's public product endpoint (the /internal/* routes are not implemented yet).
export async function getProduct(productId) {
    try {
        const response = await internalClient(env.CATALOG_SERVICE_URL).get(`/products/${productId}`);
        const product = unwrap(response)?.product;
        if (!product) throw new Error('Malformed catalog response');
        return {
            id: product.id,
            name: product.name,
            price: product.price,
            imageUrl: product.imageUrl ?? null,
            stockQuantity: Number(product.stock)
        };
    } catch (error) {
        if (error.response?.status === 404) {
            const e = new Error('Product was not found.');
            e.statusCode = 404; e.code = 'PRODUCT_NOT_FOUND'; throw e;
        }
        throw dependencyError(error, 'Catalog');
    }
}