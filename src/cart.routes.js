const express = require("express");
const { randomUUID } = require("crypto");
const { pool, getOrCreateCart } = require("./db");

const router = express.Router();

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function toCents(value) {
  const text = String(value);
  if (!/^\d+(\.\d{1,2})?$/.test(text)) {
    throw new Error("Catalog returned an invalid product price.");
  }
  const [whole, fraction = ""] = text.split(".");
  return Number(whole) * 100 + Number((fraction + "00").slice(0, 2));
}

function money(cents) {
  return (cents / 100).toFixed(2);
}

async function getProduct(productId, authorization) {
  const baseUrl = process.env.CATALOG_SERVICE_URL;
  if (!baseUrl) {
    const error = new Error("CATALOG_SERVICE_URL is not configured.");
    error.status = 503;
    throw error;
  }

  let response;
  try {
    response = await fetch(
      `${baseUrl.replace(/\/$/, "")}/internal/products/${productId}`,
      {
        headers: authorization ? { Authorization: authorization } : {},
        signal: AbortSignal.timeout(5000)
      }
    );
  } catch (error) {
    const dependencyError = new Error("Catalog Service is unavailable.");
    dependencyError.status = 503;
    throw dependencyError;
  }

  if (response.status === 404) {
    const error = new Error("Product was not found.");
    error.status = 404;
    error.code = "PRODUCT_NOT_FOUND";
    throw error;
  }

  if (!response.ok) {
    const error = new Error("Catalog Service returned an error.");
    error.status = 503;
    throw error;
  }

  const body = await response.json();
  const product = body.data?.product || body.data;

  if (!product || product.id !== productId) {
    const error = new Error("Catalog returned an invalid product response.");
    error.status = 503;
    throw error;
  }

  return product;
}

async function buildCart(userId, authorization) {
  const cart = await getOrCreateCart(userId);
  const result = await pool.query(
    `SELECT id, product_id, quantity
     FROM cart_items
     WHERE cart_id = $1
     ORDER BY created_at ASC`,
    [cart.id]
  );

  const items = await Promise.all(result.rows.map(async (row) => {
    const product = await getProduct(row.product_id, authorization);
    const unitPriceCents = toCents(product.price);
    const lineTotalCents = unitPriceCents * row.quantity;

    return {
      id: row.id,
      productId: row.product_id,
      quantity: row.quantity,
      product: {
        name: product.name,
        price: money(unitPriceCents),
        imageUrl: product.imageUrl || null,
        stockQuantity: Number(product.stockQuantity)
      },
      lineTotal: money(lineTotalCents)
    };
  }));

  const subtotalCents = items.reduce(
    (sum, item) => sum + toCents(item.lineTotal),
    0
  );

  return {
    id: cart.id,
    items,
    subtotal: money(subtotalCents),
    currency: "USD"
  };
}

async function ensureStock(product, requestedQuantity) {
  const available = Number(product.stockQuantity);
  if (!Number.isInteger(available) || requestedQuantity > available) {
    const error = new Error("The requested quantity is not available.");
    error.status = 409;
    error.code = "INSUFFICIENT_STOCK";
    throw error;
  }
}

// GET /cart and internal GET /internal/cart
async function getCart(req, res, next) {
  try {
    const cart = await buildCart(req.user.id, req.headers.authorization);
    res.status(200).json({ data: cart });
  } catch (error) {
    next(error);
  }
}

router.get("/cart", getCart);
router.get("/internal/cart", getCart);

// POST /cart/items
router.post("/cart/items", async (req, res, next) => {
  try {
    const { productId, quantity } = req.body || {};

    if (!isUuid(productId) || !Number.isInteger(quantity) || quantity < 1) {
      return res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "productId must be a UUID and quantity must be a positive integer."
        }
      });
    }

    const product = await getProduct(productId, req.headers.authorization);
    const cart = await getOrCreateCart(req.user.id);

    const existing = await pool.query(
      `SELECT id, quantity FROM cart_items
       WHERE cart_id = $1 AND product_id = $2`,
      [cart.id, productId]
    );

    const newQuantity = (existing.rows[0]?.quantity || 0) + quantity;
    await ensureStock(product, newQuantity);

    if (existing.rows.length) {
      await pool.query(
        `UPDATE cart_items
         SET quantity = $1, updated_at = NOW()
         WHERE id = $2`,
        [newQuantity, existing.rows[0].id]
      );
      const updatedCart = await buildCart(req.user.id, req.headers.authorization);
      return res.status(200).json({ data: updatedCart });
    }

    await pool.query(
      `INSERT INTO cart_items (id, cart_id, product_id, quantity)
       VALUES ($1, $2, $3, $4)`,
      [randomUUID(), cart.id, productId, quantity]
    );

    const updatedCart = await buildCart(req.user.id, req.headers.authorization);
    return res.status(201).json({ data: updatedCart });
  } catch (error) {
    next(error);
  }
});

// PUT /cart/items/:itemId
router.put("/cart/items/:itemId", async (req, res, next) => {
  try {
    const { itemId } = req.params;
    const { quantity } = req.body || {};

    if (!isUuid(itemId) || !Number.isInteger(quantity) || quantity < 1) {
      return res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "itemId must be a UUID and quantity must be a positive integer."
        }
      });
    }

    const cart = await getOrCreateCart(req.user.id);
    const itemResult = await pool.query(
      `SELECT id, product_id
       FROM cart_items
       WHERE id = $1 AND cart_id = $2`,
      [itemId, cart.id]
    );

    if (!itemResult.rows.length) {
      return res.status(404).json({
        error: { code: "CART_ITEM_NOT_FOUND", message: "Cart item was not found." }
      });
    }

    const product = await getProduct(
      itemResult.rows[0].product_id,
      req.headers.authorization
    );
    await ensureStock(product, quantity);

    await pool.query(
      `UPDATE cart_items SET quantity = $1, updated_at = NOW() WHERE id = $2`,
      [quantity, itemId]
    );

    const updatedCart = await buildCart(req.user.id, req.headers.authorization);
    res.status(200).json({ data: updatedCart });
  } catch (error) {
    next(error);
  }
});

// DELETE /cart/items/:itemId
router.delete("/cart/items/:itemId", async (req, res, next) => {
  try {
    if (!isUuid(req.params.itemId)) {
      return res.status(400).json({
        error: { code: "VALIDATION_ERROR", message: "itemId must be a UUID." }
      });
    }

    const cart = await getOrCreateCart(req.user.id);
    await pool.query(
      "DELETE FROM cart_items WHERE id = $1 AND cart_id = $2",
      [req.params.itemId, cart.id]
    );
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

// DELETE /cart and internal DELETE /internal/cart
async function clearCart(req, res, next) {
  try {
    const cart = await getOrCreateCart(req.user.id);
    await pool.query("DELETE FROM cart_items WHERE cart_id = $1", [cart.id]);
    res.status(204).send();
  } catch (error) {
    next(error);
  }
}

router.delete("/cart", clearCart);
router.delete("/internal/cart", clearCart);

module.exports = router;
