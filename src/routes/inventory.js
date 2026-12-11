import { Router } from "express";
import * as inventory from "../controllers/inventory.js";
import { asyncHandler } from "../lib/errors.js";
import { requireAuth, requirePermission } from "../middleware/auth.js";
import { validateRequest } from "../middleware/validate-request.js";
import {
  adjustment,
  createPurchaseOrder,
  createSupplier,
  inventoryAudit,
  listLots,
  productMinimum,
  purchaseOrderPath,
  purchaseOrderPayment,
  receivePurchaseOrder,
  supplierPath,
  updateSupplier,
} from "../validators/inventory.js";

const router = Router();

// GET /inventory — inventory:read; lista existencias y alertas de bajo stock.
router.get("/", requireAuth, requirePermission("inventory:read"), asyncHandler(inventory.listInventory));
// GET /inventory/movements — inventory:read; consulta los 200 movimientos más recientes.
router.get("/movements", requireAuth, requirePermission("inventory:read"), asyncHandler(inventory.listMovements));
// POST /inventory/adjustments — inventory:manage; cantidad entera distinta de cero y motivo obligatorio.
router.post(
  "/adjustments",
  requireAuth,
  requirePermission("inventory:manage"),
  validateRequest(adjustment),
  asyncHandler(inventory.adjustStock),
);
// PATCH /inventory/products/:id/stock-minimum — inventory:manage; ID y mínimo entero no negativo.
router.patch(
  "/products/:id/stock-minimum",
  requireAuth,
  requirePermission("inventory:manage"),
  validateRequest(productMinimum),
  asyncHandler(inventory.updateStockMinimum),
);
// GET /inventory/lots — inventory:read; filtros includeExpired y expiringInDays.
router.get("/lots", requireAuth, requirePermission("inventory:read"), validateRequest(listLots), asyncHandler(inventory.listLots));

// GET /inventory/suppliers — inventory:read; consulta proveedores.
router.get("/suppliers", requireAuth, requirePermission("inventory:read"), asyncHandler(inventory.listSuppliers));
// POST /inventory/suppliers — inventory:manage; nombre requerido, NIT/teléfono/correo opcionales.
router.post(
  "/suppliers",
  requireAuth,
  requirePermission("inventory:manage"),
  validateRequest(createSupplier),
  asyncHandler(inventory.createSupplier),
);
// PATCH /inventory/suppliers/:id — inventory:manage; UUID y estado activos/inactivos.
router.patch(
  "/suppliers/:id",
  requireAuth,
  requirePermission("inventory:manage"),
  validateRequest(updateSupplier),
  asyncHandler(inventory.updateSupplier),
);

// GET /inventory/purchase-orders — inventory:read; lista órdenes de compra y estado.
router.get("/purchase-orders", requireAuth, requirePermission("inventory:read"), asyncHandler(inventory.listPurchaseOrders));
// GET /inventory/purchase-orders/:id — inventory:read; detalle con proveedor, costo y cantidades recibidas.
router.get(
  "/purchase-orders/:id",
  requireAuth,
  requirePermission("inventory:read"),
  validateRequest(purchaseOrderPath),
  asyncHandler(inventory.getPurchaseOrder),
);
// POST /inventory/purchase-orders — inventory:manage; 1–100 líneas únicas con proveedor, cantidad y costo.
router.post(
  "/purchase-orders",
  requireAuth,
  requirePermission("inventory:manage"),
  validateRequest(createPurchaseOrder),
  asyncHandler(inventory.createPurchaseOrder),
);
// PATCH /inventory/purchase-orders/:id/payment — inventory:manage; solo permite conciliar un pago pendiente como pagado.
router.patch(
  "/purchase-orders/:id/payment",
  requireAuth,
  requirePermission("inventory:manage"),
  validateRequest(purchaseOrderPayment),
  asyncHandler(inventory.markPurchasePaymentPaid),
);
// POST /inventory/purchase-orders/:id/receive — inventory:manage; recepción parcial o completa y vencimiento opcional.
router.post(
  "/purchase-orders/:id/receive",
  requireAuth,
  requirePermission("inventory:manage"),
  validateRequest(receivePurchaseOrder),
  asyncHandler(inventory.receivePurchaseOrder),
);
// POST /inventory/audits — inventory:manage; 1–1000 productos únicos con conteos enteros no negativos.
router.post(
  "/audits",
  requireAuth,
  requirePermission("inventory:manage"),
  validateRequest(inventoryAudit),
  asyncHandler(inventory.createInventoryAudit),
);

export default router;
