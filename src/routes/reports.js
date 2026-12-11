import { Router } from "express";
import * as sales from "../controllers/sales.js";
import { asyncHandler } from "../lib/errors.js";
import { requireAuth, requirePermission } from "../middleware/auth.js";
import { validateRequest } from "../middleware/validate-request.js";
import { salesReport } from "../validators/sales.js";

const router = Router();

// GET /reports/sales — reports:read; resumen diario de ventas pagadas y rango inclusivo from/to.
router.get(
  "/sales",
  requireAuth,
  requirePermission("reports:read"),
  validateRequest(salesReport),
  asyncHandler(sales.salesReport),
);

export default router;
