import express from "express";
import { pool } from "./db/pool.js";
import { errorHandler } from "./lib/errors.js";
import authRoutes from "./routes/auth.js";
import cartRoutes from "./routes/cart.js";
import catalogRoutes from "./routes/catalog.js";
import invoicesRoutes from "./routes/invoices.js";
import inventoryRoutes from "./routes/inventory.js";
import paymentsRoutes from "./routes/payments.js";
import reportsRoutes from "./routes/reports.js";
import salesRoutes from "./routes/sales.js";
import userRoutes from "./routes/users.js";

export function createApp() {
  const app = express();
  const allowedOrigins = (process.env.CORS_ORIGINS || "http://localhost:5173,http://localhost:5174")
    .split(",").map((origin) => origin.trim()).filter(Boolean);

  app.disable("x-powered-by");
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && allowedOrigins.includes(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    }
    if (req.method === "OPTIONS") return res.sendStatus(204);
    return next();
  });
  app.use(express.json({ limit: "1mb" }));

  app.get("/health", (_req, res) => res.json({ status: "ok", service: "miket-api" }));
  app.get("/health/ready", async (_req, res) => {
    try {
      await pool.query("SELECT 1");
      return res.json({ status: "ready", database: "connected" });
    } catch (error) {
      console.error("La comprobación de PostgreSQL falló:", error.message);
      return res.status(503).json({ status: "not_ready", database: "disconnected" });
    }
  });

  app.use("/api/v1/auth", authRoutes);
  app.use("/api/v1/cart", cartRoutes);
  app.use("/api/v1/payments", paymentsRoutes);
  app.use("/api/v1/invoices", invoicesRoutes);
  app.use("/api/v1/reports", reportsRoutes);
  app.use("/api/v1", catalogRoutes);
  app.use("/api/v1", userRoutes);
  app.use("/api/v1", salesRoutes);
  app.use("/api/v1/inventory", inventoryRoutes);
  app.use((_req, res) => res.status(404).json({ error: "Ruta no encontrada." }));
  app.use(errorHandler);
  return app;
}
