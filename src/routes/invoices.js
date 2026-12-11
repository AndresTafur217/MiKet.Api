import { Router } from "express";
import * as sales from "../controllers/sales.js";
import { asyncHandler } from "../lib/errors.js";
import { requireAuth, requirePermission } from "../middleware/auth.js";
import { validateRequest } from "../middleware/validate-request.js";
import { invoicePath, invoiceUpdate } from "../validators/sales.js";

const router = Router();

// GET /invoices — invoices:read; consulta facturas solicitadas por el sistema.
router.get("/", requireAuth, requirePermission("invoices:read"), asyncHandler(sales.listInvoices));
// GET /invoices/:saleId — propietario de la venta o invoices:read; UUID de venta.
router.get(
  "/:saleId",
  requireAuth,
  validateRequest(invoicePath),
  asyncHandler(sales.getInvoice),
);
// PATCH /invoices/:saleId — invoices:manage; actualiza metadatos/estado de emisión y validación.
// No transmite ni valida la factura ante DIAN; requiere integrar un proveedor autorizado.
router.patch(
  "/:saleId",
  requireAuth,
  requirePermission("invoices:manage"),
  validateRequest(invoiceUpdate),
  asyncHandler(sales.updateInvoice),
);

export default router;
