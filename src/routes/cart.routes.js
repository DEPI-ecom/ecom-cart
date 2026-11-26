import { Router } from 'express';
import { requireAuth } from '../middleware/auth.middleware.js';
import { getCart, addItem, updateItem, removeItem, clearCart } from '../controllers/cart.controller.js';

const router = Router();
router.use(requireAuth);
router.get('/', getCart);
router.post('/items', addItem);
router.put('/items/:itemId', updateItem);
router.delete('/items/:itemId', removeItem);
router.delete('/', clearCart);
export default router;

// Used by the Order service during checkout (it forwards the customer's JWT).
export const internalRouter = Router();
internalRouter.use(requireAuth);
internalRouter.get('/', getCart);
internalRouter.delete('/', clearCart);