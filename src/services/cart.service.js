import { Prisma } from '@prisma/client';
import { prisma } from '../config/database.js';
import { env } from '../config/env.js';
import { getProduct } from '../clients/catalog.client.js';

const fail = (message, statusCode, code) => Object.assign(new Error(message), { statusCode, code });

function assertStock(product, quantity) {
    if (quantity > product.stockQuantity) {
        throw fail(`Insufficient stock for product ${product.id}.`, 409, 'INSUFFICIENT_STOCK');
    }
}

async function findOwnedItem(userId, itemId) {
    const item = await prisma.cartItem.findFirst({ where: { id: itemId, cart: { userId } } });
    if (!item) throw fail('Cart item was not found.', 404, 'CART_ITEM_NOT_FOUND');
    return item;
}

// Products deleted/deactivated in Catalog map to null; other Catalog errors propagate.
async function loadProducts(productIds) {
    const entries = await Promise.all([...new Set(productIds)].map(async (id) => {
        try {
            return [id, await getProduct(id)];
        } catch (error) {
            if (error.code === 'PRODUCT_NOT_FOUND') return [id, null];
            throw error;
        }
    }));
    return new Map(entries);
}

function buildCart(cart, products) {
    let subtotal = new Prisma.Decimal(0);
    const items = (cart?.items ?? []).map((item) => {
        const product = products.get(item.productId) ?? null;
        const price = product ? new Prisma.Decimal(product.price) : null;
        const lineTotal = price ? price.mul(item.quantity) : new Prisma.Decimal(0);
        subtotal = subtotal.add(lineTotal);
        return {
            id: item.id,
            productId: item.productId,
            quantity: item.quantity,
            product: product && {
                name: product.name,
                price: price.toFixed(2),
                imageUrl: product.imageUrl,
                stockQuantity: product.stockQuantity
            },
            lineTotal: lineTotal.toFixed(2)
        };
    });
    return { id: cart?.id ?? null, items, subtotal: subtotal.toFixed(2), currency: env.DEFAULT_CURRENCY.toUpperCase() };
}

export async function getCart(userId) {
    const cart = await prisma.cart.findUnique({
        where: { userId },
        include: { items: { orderBy: { createdAt: 'asc' } } }
    });
    const products = await loadProducts((cart?.items ?? []).map((i) => i.productId));
    return buildCart(cart, products);
}

export async function addItem(userId, { productId, quantity }) {
    const product = await getProduct(productId);
    const cart = await prisma.cart.upsert({ where: { userId }, create: { userId }, update: {} });
    const existing = await prisma.cartItem.findUnique({
        where: { cartId_productId: { cartId: cart.id, productId } }
    });
    const newQuantity = (existing?.quantity ?? 0) + quantity;
    assertStock(product, newQuantity);

    if (existing) {
        await prisma.cartItem.update({ where: { id: existing.id }, data: { quantity: newQuantity } });
    } else {
        await prisma.cartItem.create({ data: { cartId: cart.id, productId, quantity } });
    }
    return { cart: await getCart(userId), created: !existing };
}

export async function updateItem(userId, itemId, quantity) {
    const item = await findOwnedItem(userId, itemId);
    assertStock(await getProduct(item.productId), quantity);
    await prisma.cartItem.update({ where: { id: item.id }, data: { quantity } });
    return getCart(userId);
}

export async function removeItem(userId, itemId) {
    const item = await findOwnedItem(userId, itemId);
    await prisma.cartItem.delete({ where: { id: item.id } });
}

export async function clearCart(userId) {
    await prisma.cartItem.deleteMany({ where: { cart: { userId } } });
}