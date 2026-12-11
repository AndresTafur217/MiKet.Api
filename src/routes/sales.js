import { Router } from "express";
import * as sales from "../controllers/sales.js";
import { asyncHandler } from "../lib/errors.js";
import { requireAuth, requirePermission } from "../middleware/auth.js";
import { validateRequest } from "../middleware/validate-request.js";
import { createOrder, createPosSale, orderStatus, saleReferencePath } from "../validators/sales.js";

const router = Router();

// POST /orders — orders:create; valida líneas únicas, cantidades, pago, domicilio y factura solicitada.
router.post(
  "/orders",
  requireAuth,
  requirePermission("orders:create"),
  validateRequest(createOrder),
  asyncHandler(sales.createOrder),
);
// GET /orders — autenticado; el cliente ve sus pedidos y el personal orders:read:all ve los del negocio.
router.get("/orders", requireAuth, asyncHandler(sales.listOrders));
// GET /orders/:id — propietario o orders:read:all; acepta UUID interno u orden MK-AAAAMMDD-secuencia.
router.get(
  "/orders/:id",
  requireAuth,
  validateRequest(saleReferencePath),
  asyncHandler(sales.getOrder),
);
// PATCH /orders/:saleId/status — orders:manage; UUID y transición válida según pago/estado actual.
router.patch(
  "/orders/:saleId/status",
  requireAuth,
  requirePermission("orders:manage"),
  validateRequest(orderStatus),
  asyncHandler(sales.updateOrderStatus),
);

// POST /sales/pos — sales:create_pos; valida comprador opcional, productos, cantidades y método de pago.
router.post(
  "/sales/pos",
  requireAuth,
  requirePermission("sales:create_pos"),
  validateRequest(createPosSale),
  asyncHandler(sales.createPosSale),
);
// GET /sales — el usuario ve sus ventas; sales:read/orders:read:all consulta el registro del negocio.
router.get("/sales", requireAuth, asyncHandler(sales.listSales));
// GET /sales/:id — propietario o permiso de lectura; acepta UUID interno o número MK de venta.
router.get(
  "/sales/:id",
  requireAuth,
  validateRequest(saleReferencePath),
  asyncHandler(sales.getSale),
);

export default router;
