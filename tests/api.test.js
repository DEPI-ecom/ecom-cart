import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';

vi.mock('../src/config/database.js', () => ({ prisma: {} }));
vi.mock('../src/services/cart.service.js', () => ({
    getCart: vi.fn(), addItem: vi.fn(), updateItem: vi.fn(), removeItem: vi.fn(), clearCart: vi.fn()
}));

import app from '../src/app.js';
import * as svc from '../src/services/cart.service.js';

const UUID = '3f2b8c1e-5d4a-4b7e-9a1c-0d2e4f6a8b10';
const token = jwt.sign({ sub: 'u1', role: 'CUSTOMER' }, process.env.JWT_SECRET);
const auth = { Authorization: `Bearer ${token}` };
const cart = { id: 'c1', items: [], subtotal: '0.00', currency: 'USD' };

beforeEach(() => vi.resetAllMocks());

describe('infra', () => {
    it('GET /health', async () => {
        const res = await request(app).get('/health');
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ status: 'ok', service: 'ecom-cart' });
    });

    it('GET /metrics exposes prometheus text', async () => {
        const res = await request(app).get('/metrics');
        expect(res.status).toBe(200);
        expect(res.text).toContain('http_requests_total');
    });

    it('unknown route -> 404 NOT_FOUND', async () => {
        const res = await request(app).get('/nope');
        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe('NOT_FOUND');
    });

    it('echoes X-Request-Id or generates one', async () => {
        expect((await request(app).get('/health').set('x-request-id', 'abc')).headers['x-request-id']).toBe('abc');
        expect((await request(app).get('/health')).headers['x-request-id']).toBeTruthy();
    });
});

describe('auth (public and internal routes)', () => {
    it.each([['get', '/cart'], ['delete', '/cart'], ['get', '/internal/cart'], ['delete', '/internal/cart']])(
        '401 without a token: %s %s', async (method, path) => {
            const res = await request(app)[method](path);
            expect(res.status).toBe(401);
            expect(res.body.error.code).toBe('UNAUTHORIZED');
        });

    it('401 for an invalid token or a token without a subject', async () => {
        expect((await request(app).get('/cart').set('Authorization', 'Bearer garbage')).status).toBe(401);
        const noSub = jwt.sign({ role: 'CUSTOMER' }, process.env.JWT_SECRET);
        expect((await request(app).get('/cart').set('Authorization', `Bearer ${noSub}`)).status).toBe(401);
    });
});

describe('GET /cart and /internal/cart', () => {
    it.each(['/cart', '/internal/cart'])('200 returns the cart for the token user: %s', async (path) => {
        svc.getCart.mockResolvedValue(cart);
        const res = await request(app).get(path).set(auth);
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ data: cart });
        expect(svc.getCart).toHaveBeenCalledWith('u1');
    });
});

describe('POST /cart/items', () => {
    const post = (body) => request(app).post('/cart/items').set(auth).send(body);

    it('201 when a new line is created', async () => {
        svc.addItem.mockResolvedValue({ cart, created: true });
        const res = await post({ productId: UUID, quantity: 2 });
        expect(res.status).toBe(201);
        expect(res.body.data).toEqual(cart);
        expect(svc.addItem).toHaveBeenCalledWith('u1', { productId: UUID, quantity: 2 });
    });

    it('200 when an existing line is increased', async () => {
        svc.addItem.mockResolvedValue({ cart, created: false });
        expect((await post({ productId: UUID, quantity: 1 })).status).toBe(200);
    });

    it.each([
        [{ productId: 'bad.id', quantity: 1 }, 'productId'],
        [{ productId: 'a'.repeat(65), quantity: 1 }, 'productId'],
        [{ productId: '', quantity: 1 }, 'productId'],
        [{ productId: UUID, quantity: 0 }, 'quantity'],
        [{ productId: UUID, quantity: 1.5 }, 'quantity'],
        [{ productId: UUID, quantity: '2' }, 'quantity'],
        [{ productId: UUID }, 'quantity']
    ])('400 VALIDATION_ERROR for %j', async (body, field) => {
        const res = await post(body);
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
        expect(res.body.error.details.map((d) => d.field)).toContain(field);
        expect(svc.addItem).not.toHaveBeenCalled();
    });

    it('maps service errors (404 PRODUCT_NOT_FOUND, 409 INSUFFICIENT_STOCK)', async () => {
        svc.addItem.mockRejectedValueOnce(Object.assign(new Error('Product was not found.'), { statusCode: 404, code: 'PRODUCT_NOT_FOUND' }));
        expect((await post({ productId: UUID, quantity: 1 })).body.error.code).toBe('PRODUCT_NOT_FOUND');
        svc.addItem.mockRejectedValueOnce(Object.assign(new Error('Insufficient stock'), { statusCode: 409, code: 'INSUFFICIENT_STOCK' }));
        expect((await post({ productId: UUID, quantity: 1 })).status).toBe(409);
    });

    it('hides internal details on 500', async () => {
        svc.addItem.mockRejectedValue(new Error('secret db detail'));
        const res = await post({ productId: UUID, quantity: 1 });
        expect(res.status).toBe(500);
        expect(res.body.error.code).toBe('INTERNAL_SERVER_ERROR');
        expect(JSON.stringify(res.body)).not.toContain('secret db detail');
    });
});

describe('PUT /cart/items/:itemId', () => {
    it('200 returns the updated cart', async () => {
        svc.updateItem.mockResolvedValue(cart);
        const res = await request(app).put(`/cart/items/${UUID}`).set(auth).send({ quantity: 3 });
        expect(res.status).toBe(200);
        expect(svc.updateItem).toHaveBeenCalledWith('u1', UUID, 3);
    });

    it('400 for a bad id or a non-positive quantity (zero must use DELETE)', async () => {
        expect((await request(app).put('/cart/items/bad.id').set(auth).send({ quantity: 1 })).status).toBe(400);
        expect((await request(app).put(`/cart/items/${UUID}`).set(auth).send({ quantity: 0 })).status).toBe(400);
        expect(svc.updateItem).not.toHaveBeenCalled();
    });

    it('404 CART_ITEM_NOT_FOUND is passed through', async () => {
        svc.updateItem.mockRejectedValue(Object.assign(new Error('Cart item was not found.'), { statusCode: 404, code: 'CART_ITEM_NOT_FOUND' }));
        const res = await request(app).put(`/cart/items/${UUID}`).set(auth).send({ quantity: 1 });
        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe('CART_ITEM_NOT_FOUND');
    });
});

describe('DELETE endpoints', () => {
    it('DELETE /cart/items/:itemId -> 204', async () => {
        const res = await request(app).delete(`/cart/items/${UUID}`).set(auth);
        expect(res.status).toBe(204);
        expect(svc.removeItem).toHaveBeenCalledWith('u1', UUID);
    });

    it('DELETE /cart/items/:itemId -> 400 for a bad id, 404 for a missing item', async () => {
        expect((await request(app).delete('/cart/items/bad.id').set(auth)).status).toBe(400);
        svc.removeItem.mockRejectedValue(Object.assign(new Error('nf'), { statusCode: 404, code: 'CART_ITEM_NOT_FOUND' }));
        expect((await request(app).delete(`/cart/items/${UUID}`).set(auth)).status).toBe(404);
    });

    it.each(['/cart', '/internal/cart'])('DELETE %s clears the cart -> 204', async (path) => {
        const res = await request(app).delete(path).set(auth);
        expect(res.status).toBe(204);
        expect(svc.clearCart).toHaveBeenCalledWith('u1');
    });
});