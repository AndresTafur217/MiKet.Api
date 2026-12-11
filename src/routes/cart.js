import { Router } from "express";
import * as cart from "../controllers/cart.js";
import { asyncHandler } from "../lib/errors.js";
import { requireAuth, requirePermission } from "../middleware/auth.js";
import { validateRequest } from "../middleware/validate-request.js";
import { cartProductPath, setCartQuantity } from "../validators/cart.js";

const router = Router();

// GET /cart — cliente autenticado; retorna sus productos, disponibilidad y total actualizado.
router.get("/", requireAuth, requirePermission("cart:manage"), asyncHandler(cart.getCart));
// PUT /cart/items/:productId — cliente autenticado; ID entero y cantidad positiva dentro del stock vigente.
router.put(
  "/items/:productId",
  requireAuth,
  requirePermission("cart:manage"),
  validateRequest(setCartQuantity),
  asyncHandler(cart.setCartItem),
);
// DELETE /cart/items/:productId — cliente autenticado; elimina solamente su línea de carrito.
router.delete(
  "/items/:productId",
  requireAuth,
  requirePermission("cart:manage"),
  validateRequest(cartProductPath),
  asyncHandler(cart.removeCartItem),
);
// DELETE /cart — cliente autenticado; vacía solamente su carrito.
router.delete("/", requireAuth, requirePermission("cart:manage"), asyncHandler(cart.clearCart));

export default router;
