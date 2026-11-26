import { describe, it, expect, vi, beforeEach } from 'vitest';

const http = { get: vi.fn() };
vi.mock('../src/clients/http.js', async (importOriginal) => ({
    ...(await importOriginal()),
    internalClient: vi.fn(() => http)
}));

import { internalClient, unwrap, dependencyError } from '../src/clients/http.js';
import { getProduct } from '../src/clients/catalog.client.js';

const axiosError = (status) => Object.assign(new Error('axios'), { response: status ? { status } : undefined });

beforeEach(() => { http.get.mockReset(); internalClient.mockClear(); });

describe('http helpers', () => {
    it('unwrap prefers response.data.data and falls back to response.data', () => {
        expect(unwrap({ data: { data: { a: 1 } } })).toEqual({ a: 1 });
        expect(unwrap({ data: { a: 1 } })).toEqual({ a: 1 });
        expect(unwrap(undefined)).toBeUndefined();
    });

    it('dependencyError builds a 503 DEPENDENCY_UNAVAILABLE with the cause', () => {
        const cause = new Error('boom');
        expect(dependencyError(cause, 'Catalog')).toMatchObject({ statusCode: 503, code: 'DEPENDENCY_UNAVAILABLE', cause });
    });
});

describe('getProduct', () => {
    it('maps data.product (stock -> stockQuantity)', async () => {
        http.get.mockResolvedValue({ data: { data: { product: { id: 'p1', name: 'Mug', price: '9.99', stock: 14, imageUrl: null } } } });
        expect(await getProduct('p1')).toEqual({ id: 'p1', name: 'Mug', price: '9.99', imageUrl: null, stockQuantity: 14 });
        expect(internalClient).toHaveBeenCalledWith('http://catalog.test');
        expect(http.get).toHaveBeenCalledWith('/products/p1');
    });

    it('404 -> PRODUCT_NOT_FOUND', async () => {
        http.get.mockRejectedValue(axiosError(404));
        await expect(getProduct('p1')).rejects.toMatchObject({ statusCode: 404, code: 'PRODUCT_NOT_FOUND' });
    });

    it('network/5xx errors and malformed responses -> 503 DEPENDENCY_UNAVAILABLE', async () => {
        http.get.mockRejectedValueOnce(axiosError());
        await expect(getProduct('p1')).rejects.toMatchObject({ statusCode: 503, code: 'DEPENDENCY_UNAVAILABLE' });
        http.get.mockResolvedValueOnce({ data: { data: {} } });
        await expect(getProduct('p1')).rejects.toMatchObject({ statusCode: 503, code: 'DEPENDENCY_UNAVAILABLE' });
    });
});