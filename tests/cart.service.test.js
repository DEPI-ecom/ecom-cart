import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../src/config/database.js', () => ({
    prisma: {
        cart: { findUnique: vi.fn(), upsert: vi.fn() },
        cartItem: { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(), deleteMany: vi.fn() }
    }
}));
vi.mock('../src/clients/catalog.client.js', () => ({ getProduct: vi.fn() }));

import { prisma } from '../src/config/database.js';
import { getProduct } from '../src/clients/catalog.client.js';
import { getCart, addItem, updateItem, removeItem, clearCart } from '../src/services/cart.service.js';

const product = (extra = {}) => ({ id: 'p1', name: 'Mug', price: '10.50', imageUrl: null, stockQuantity: 5, ...extra });
const notFound = () => Object.assign(new Error('nf'), { statusCode: 404, code: 'PRODUCT_NOT_FOUND' });

beforeEach(() => {
    vi.resetAllMocks();
    getProduct.mockResolvedValue(product());
    prisma.cart.findUnique.mockResolvedValue(null);
    prisma.cart.upsert.mockResolvedValue({ id: 'c1', userId: 'u1' });
    prisma.cartItem.findUnique.mockResolvedValue(null);
});

describe('getCart', () => {
    it('returns an empty cart when the user has none', async () => {
        expect(await getCart('u1')).toEqual({ id: null, items: [], subtotal: '0.00', currency: 'USD' });
        expect(getProduct).not.toHaveBeenCalled();
    });

    it('computes line totals and subtotal with exact decimals', async () => {
        prisma.cart.findUnique.mockResolvedValue({
            id: 'c1', items: [
                { id: 'i1', productId: 'p1', quantity: 3 },
                { id: 'i2', productId: 'p2', quantity: 1 }
            ]
        });
        getProduct.mockImplementation(async (id) => (id === 'p1' ? product({ price: '0.10' }) : product({ id: 'p2', price: '79.99' })));

        const cart = await getCart('u1');
        expect(cart.items[0]).toMatchObject({ id: 'i1', quantity: 3, lineTotal: '0.30' });
        expect(cart.items[0].product).toMatchObject({ name: 'Mug', price: '0.10', stockQuantity: 5 });
        expect(cart.subtotal).toBe('80.29');
        expect(cart.id).toBe('c1');
    });

    it('fetches each distinct product only once', async () => {
        prisma.cart.findUnique.mockResolvedValue({ id: 'c1', items: [{ id: 'i1', productId: 'p1', quantity: 1 }, { id: 'i2', productId: 'p1', quantity: 2 }] });
        await getCart('u1');
        expect(getProduct).toHaveBeenCalledTimes(1);
    });

    it('shows product: null and excludes it from the subtotal when Catalog no longer has it', async () => {
        prisma.cart.findUnique.mockResolvedValue({ id: 'c1', items: [{ id: 'i1', productId: 'gone', quantity: 2 }] });
        getProduct.mockRejectedValue(notFound());
        const cart = await getCart('u1');
        expect(cart.items[0]).toMatchObject({ product: null, lineTotal: '0.00' });
        expect(cart.subtotal).toBe('0.00');
    });

    it('propagates Catalog outages (503)', async () => {
        prisma.cart.findUnique.mockResolvedValue({ id: 'c1', items: [{ id: 'i1', productId: 'p1', quantity: 1 }] });
        getProduct.mockRejectedValue(Object.assign(new Error('down'), { statusCode: 503, code: 'DEPENDENCY_UNAVAILABLE' }));
        await expect(getCart('u1')).rejects.toMatchObject({ statusCode: 503 });
    });
});

describe('addItem', () => {
    it('creates a new line (created: true) and creates the cart if needed', async () => {
        const { created } = await addItem('u1', { productId: 'p1', quantity: 2 });
        expect(created).toBe(true);
        expect(prisma.cart.upsert).toHaveBeenCalledWith({ where: { userId: 'u1' }, create: { userId: 'u1' }, update: {} });
        expect(prisma.cartItem.create).toHaveBeenCalledWith({ data: { cartId: 'c1', productId: 'p1', quantity: 2 } });
    });

    it('adds to an existing line (created: false)', async () => {
        prisma.cartItem.findUnique.mockResolvedValue({ id: 'i1', quantity: 2 });
        const { created } = await addItem('u1', { productId: 'p1', quantity: 2 });
        expect(created).toBe(false);
        expect(prisma.cartItem.update).toHaveBeenCalledWith({ where: { id: 'i1' }, data: { quantity: 4 } });
        expect(prisma.cartItem.create).not.toHaveBeenCalled();
    });

    it('allows exactly the available stock', async () => {
        await expect(addItem('u1', { productId: 'p1', quantity: 5 })).resolves.toBeDefined();
    });

    it('409 INSUFFICIENT_STOCK when the new quantity exceeds stock, and writes nothing', async () => {
        prisma.cartItem.findUnique.mockResolvedValue({ id: 'i1', quantity: 4 });
        await expect(addItem('u1', { productId: 'p1', quantity: 2 })).rejects.toMatchObject({ statusCode: 409, code: 'INSUFFICIENT_STOCK' });
        expect(prisma.cartItem.update).not.toHaveBeenCalled();
        expect(prisma.cartItem.create).not.toHaveBeenCalled();
    });

    it('404 PRODUCT_NOT_FOUND and no cart is created', async () => {
        getProduct.mockRejectedValue(notFound());
        await expect(addItem('u1', { productId: 'x', quantity: 1 })).rejects.toMatchObject({ statusCode: 404, code: 'PRODUCT_NOT_FOUND' });
        expect(prisma.cart.upsert).not.toHaveBeenCalled();
    });
});

describe('updateItem', () => {
    it('sets the quantity on an item owned by the user', async () => {
        prisma.cartItem.findFirst.mockResolvedValue({ id: 'i1', productId: 'p1', quantity: 1 });
        await updateItem('u1', 'i1', 3);
        expect(prisma.cartItem.findFirst).toHaveBeenCalledWith({ where: { id: 'i1', cart: { userId: 'u1' } } });
        expect(prisma.cartItem.update).toHaveBeenCalledWith({ where: { id: 'i1' }, data: { quantity: 3 } });
    });

    it('404 CART_ITEM_NOT_FOUND for a missing or foreign item', async () => {
        prisma.cartItem.findFirst.mockResolvedValue(null);
        await expect(updateItem('u1', 'i1', 3)).rejects.toMatchObject({ statusCode: 404, code: 'CART_ITEM_NOT_FOUND' });
    });

    it('409 INSUFFICIENT_STOCK and no update', async () => {
        prisma.cartItem.findFirst.mockResolvedValue({ id: 'i1', productId: 'p1', quantity: 1 });
        await expect(updateItem('u1', 'i1', 6)).rejects.toMatchObject({ statusCode: 409, code: 'INSUFFICIENT_STOCK' });
        expect(prisma.cartItem.update).not.toHaveBeenCalled();
    });
});

describe('removeItem / clearCart', () => {
    it('removes an owned item', async () => {
        prisma.cartItem.findFirst.mockResolvedValue({ id: 'i1' });
        await removeItem('u1', 'i1');
        expect(prisma.cartItem.delete).toHaveBeenCalledWith({ where: { id: 'i1' } });
    });

    it('404 when removing a missing or foreign item', async () => {
        prisma.cartItem.findFirst.mockResolvedValue(null);
        await expect(removeItem('u1', 'i1')).rejects.toMatchObject({ code: 'CART_ITEM_NOT_FOUND' });
        expect(prisma.cartItem.delete).not.toHaveBeenCalled();
    });

    it('clears only the caller\'s items', async () => {
        await clearCart('u1');
        expect(prisma.cartItem.deleteMany).toHaveBeenCalledWith({ where: { cart: { userId: 'u1' } } });
    });
});