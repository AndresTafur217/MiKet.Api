import { Router } from "express";
import * as sales from "../controllers/sales.js";
import { asyncHandler } from "../lib/errors.js";
import { requireAuth, requirePermission } from "../middleware/auth.js";
import { validateRequest } from "../middleware/validate-request.js";
import { paymentConfirmation, paymentFailure, paymentPath } from "../validators/sales.js";

const router = Router();

// GET /payments — payments:read; lista los movimientos recientes de pago.
router.get("/", requireAuth, requirePermission("payments:read"), asyncHandler(sales.listPayments));
// GET /payments/:saleId — propietario del pedido o payments:read; requiere UUID de venta.
router.get(
  "/:saleId",
  requireAuth,
  validateRequest(paymentPath),
  asyncHandler(sales.getPayment),
);
// POST /payments/:saleId/confirm — payments:manage; conciliación administrativa y monto exacto.
// En producción debe reemplazarse por una notificación firmada del proveedor de pagos.
router.post(
  "/:saleId/confirm",
  requireAuth,
  requirePermission("payments:manage"),
  validateRequest(paymentConfirmation),
  asyncHandler(sales.confirmPayment),
);
// POST /payments/:saleId/fail — payments:manage; marca el pago fallido y libera el stock reservado.
router.post(
  "/:saleId/fail",
  requireAuth,
  requirePermission("payments:manage"),
  validateRequest(paymentFailure),
  asyncHandler(sales.failPayment),
);

export default router;
