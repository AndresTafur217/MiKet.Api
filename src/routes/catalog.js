import { Router } from "express";
import * as catalog from "../controllers/catalog.js";
import { asyncHandler } from "../lib/errors.js";
import { requireAuth, requirePermission } from "../middleware/auth.js";
import { validateRequest } from "../middleware/validate-request.js";
import {
  categoryBody,
  categoryPathId,
  favoriteProductId,
  listProducts,
  productBody,
  productId,
  updateProduct,
} from "../validators/catalog.js";

const router = Router();

// GET /categories — público; no requiere cuerpo ni parámetros.
router.get("/categories", asyncHandler(catalog.listCategories));
// POST /categories — catalog:manage; valida nombre obligatorio y descripción opcional.
router.post(
  "/categories",
  requireAuth,
  requirePermission("catalog:manage"),
  validateRequest(categoryBody),
  asyncHandler(catalog.createCategory),
);
// PATCH /categories/:id — catalog:manage; valida ID entero, nombre y descripción.
router.patch(
  "/categories/:id",
  requireAuth,
  requirePermission("catalog:manage"),
  validateRequest(({ params, body }) => ({ id: categoryPathId({ params }).id, ...categoryBody({ body }) })),
  asyncHandler(catalog.updateCategory),
);

// GET /products — público; valida filtros, paginación y ordenamiento.
router.get("/products", validateRequest(listProducts), asyncHandler(catalog.listProducts));
// GET /products/:id — público; valida ID entero positivo.
router.get("/products/:id", validateRequest(productId), asyncHandler(catalog.getProduct));
// POST /products — catalog:manage; valida nombre, precio, stock, categoría, SKU e imagen.
router.post(
  "/products",
  requireAuth,
  requirePermission("catalog:manage"),
  validateRequest(productBody),
  asyncHandler(catalog.createProduct),
);
// PATCH /products/:id — catalog:manage; reemplaza los campos editables y valida el ID.
router.patch(
  "/products/:id",
  requireAuth,
  requirePermission("catalog:manage"),
  validateRequest(updateProduct),
  asyncHandler(catalog.updateProduct),
);
// DELETE /products/:id — catalog:manage; desactiva sin borrar historial de ventas.
router.delete(
  "/products/:id",
  requireAuth,
  requirePermission("catalog:manage"),
  validateRequest(productId),
  asyncHandler(catalog.deactivateProduct),
);

// GET /favorites — autenticado; cada usuario solo consulta sus favoritos.
router.get(
  "/favorites",
  requireAuth,
  requirePermission("favorites:manage"),
  asyncHandler(catalog.listFavorites),
);
// PUT /favorites/:productId — autenticado; ID entero positivo, operación idempotente.
router.put(
  "/favorites/:productId",
  requireAuth,
  requirePermission("favorites:manage"),
  validateRequest(favoriteProductId),
  asyncHandler(catalog.addFavorite),
);
// DELETE /favorites/:productId — autenticado; elimina únicamente el favorito propio.
router.delete(
  "/favorites/:productId",
  requireAuth,
  requirePermission("favorites:manage"),
  validateRequest(favoriteProductId),
  asyncHandler(catalog.removeFavorite),
);

export default router;
