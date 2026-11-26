import * as cartService from '../services/cart.service.js';
import { parse, addItemSchema, updateItemSchema, itemIdSchema } from '../validators/cart.validator.js';

const handle = (fn) => async (req, res, next) => {
    try { await fn(req, res); } catch (error) { next(error); }
};

export const getCart = handle(async (req, res) => {
    res.json({ data: await cartService.getCart(req.user.id) });
});

export const addItem = handle(async (req, res) => {
    const body = parse(addItemSchema, req.body);
    const { cart, created } = await cartService.addItem(req.user.id, body);
    res.status(created ? 201 : 200).json({ data: cart });
});

export const updateItem = handle(async (req, res) => {
    const itemId = parse(itemIdSchema, req.params.itemId);
    const { quantity } = parse(updateItemSchema, req.body);
    res.json({ data: await cartService.updateItem(req.user.id, itemId, quantity) });
});

export const removeItem = handle(async (req, res) => {
    const itemId = parse(itemIdSchema, req.params.itemId);
    await cartService.removeItem(req.user.id, itemId);
    res.status(204).end();
});

export const clearCart = handle(async (req, res) => {
    await cartService.clearCart(req.user.id);
    res.status(204).end();
});