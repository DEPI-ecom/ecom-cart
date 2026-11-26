# ecom-cart

Marketly Cart microservice. Implements the cart API from `API_doc.md`.

## Requirements

- Node.js 20+
- PostgreSQL 15+
- ecom-catalog running with `GET /internal/products/:id`
- The same JWT signing secret used by ecom-user

## Run locally

1. Create a database:

   ```sql
   CREATE DATABASE ecom_cart;
   ```

2. Copy `.env.example` to `.env` and set `JWT_SECRET` to the exact secret used by ecom-user.

3. Install and run:

   ```bash
   npm install
   npm run dev
   ```

The service listens on `http://localhost:3003`. Tables are created automatically on startup.

## Endpoints

| Method | Path | Description |
|---|---|---|
| GET | `/health` | Liveness |
| GET | `/cart` | Get current user's cart |
| POST | `/cart/items` | Add product |
| PUT | `/cart/items/:itemId` | Change quantity |
| DELETE | `/cart/items/:itemId` | Remove item |
| DELETE | `/cart` | Clear cart |
| GET | `/internal/cart` | Internal order-service access |
| DELETE | `/internal/cart` | Internal order-service access |

All routes except `/health` require `Authorization: Bearer <token>`.

### Add item example

```http
POST /cart/items
Authorization: Bearer <access-token>
Content-Type: application/json

{
  "productId": "PRODUCT_UUID",
  "quantity": 1
}
```

## Docker

Build:

```bash
docker build -t ecom-cart .
```

Run on a Docker network where PostgreSQL and ecom-catalog are reachable:

```bash
docker run --rm --name ecom-cart \
  --network marketly \
  -p 3003:3003 \
  -e PORT=3003 \
  -e DATABASE_URL=postgresql://marketly:marketly_dev_password@postgres:5432/ecom_cart \
  -e JWT_SECRET=YOUR_USER_SERVICE_JWT_SECRET \
  -e CATALOG_SERVICE_URL=http://ecom-catalog:3002 \
  ecom-cart
```

Change the catalog hostname/port to match the actual ecom-catalog deployment.

## Notes

- Cart subtotal is informational. Order Service must recalculate price and stock at checkout.
- Cart stores product IDs and quantities only. Product details are fetched from Catalog when the cart is read.
- Stock is checked when adding/updating an item, but this is not a stock reservation.
- The `USD` currency follows the current API contract example.
- Internal routes are protected by the same customer JWT in this prototype. Keep them off the public gateway.
