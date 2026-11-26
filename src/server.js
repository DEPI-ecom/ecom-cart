require("dotenv").config();

const express = require("express");
const helmet = require("helmet");
const authenticate = require("./auth");
const cartRoutes = require("./cart.routes");
const { initializeDatabase, pool } = require("./db");

const app = express();

app.use(helmet());
app.use(express.json({ limit: "100kb" }));

app.get("/health", (req, res) => {
  res.status(200).json({ status: "ok", service: "ecom-cart" });
});

app.use(authenticate);
app.use(cartRoutes);

app.use((req, res) => {
  res.status(404).json({
    error: { code: "NOT_FOUND", message: "Route not found." }
  });
});

app.use((error, req, res, next) => {
  console.error(error);

  const status = error.status || 500;
  res.status(status).json({
    error: {
      code: error.code || (status === 500 ? "INTERNAL_SERVER_ERROR" : "SERVICE_ERROR"),
      message: status === 500 ? "An unexpected error occurred." : error.message
    }
  });
});

const port = Number(process.env.PORT || 3003);

async function start() {
  if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET is required.");
  }

  await initializeDatabase();

  const server = app.listen(port, () => {
    console.log(`ecom-cart listening on port ${port}`);
  });

  const shutdown = async () => {
    server.close(async () => {
      await pool.end();
      process.exit(0);
    });
  };

  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

start().catch((error) => {
  console.error("Failed to start ecom-cart:", error);
  process.exit(1);
});
