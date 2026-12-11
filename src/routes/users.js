import { Router } from "express";
import * as users from "../controllers/users.js";
import { asyncHandler } from "../lib/errors.js";
import { requireAuth, requirePermission } from "../middleware/auth.js";
import { validateRequest } from "../middleware/validate-request.js";
import {
  address,
  addressForUser,
  addressDefault,
  addressPath,
  createUser,
  deletableRolePath,
  profile,
  roleBody,
  roleUpdate,
  updateUser,
  updateManagedAddress,
  userPath,
} from "../validators/users.js";

const router = Router();

// GET /users — users:read o users:manage; lista usuarios sin exponer contraseñas ni hashes.
router.get("/users", requireAuth, requirePermission("users:read"), asyncHandler(users.listUsers));
// GET /roles — users:read o users:manage; consulta roles para asignarlos.
router.get("/roles", requireAuth, requirePermission("users:read"), asyncHandler(users.listRoles));
// POST /roles — users:manage; crea roles con permisos reconocidos y salario no negativo.
router.post(
  "/roles",
  requireAuth,
  requirePermission("users:manage"),
  validateRequest(roleBody),
  asyncHandler(users.createRole),
);
// PATCH /roles/:name — users:manage; actualiza permisos/salario; no renombra roles iniciales.
router.patch(
  "/roles/:name",
  requireAuth,
  requirePermission("users:manage"),
  validateRequest(roleUpdate),
  asyncHandler(users.updateRole),
);
// DELETE /roles/:name — users:manage; solo permite eliminar roles no iniciales ni asignados.
router.delete(
  "/roles/:name",
  requireAuth,
  requirePermission("users:manage"),
  validateRequest(deletableRolePath),
  asyncHandler(users.deleteRole),
);
// POST /users — users:create o users:manage; crea usuario con un rol existente y datos validados.
router.post(
  "/users",
  requireAuth,
  requirePermission("users:create"),
  validateRequest(createUser),
  asyncHandler(users.createUser),
);
// PATCH /users/:id — users:update o users:manage; cambia estado/rol y datos de identidad.
router.patch(
  "/users/:id",
  requireAuth,
  requirePermission("users:update"),
  validateRequest(updateUser),
  asyncHandler(users.updateUser),
);
// GET /addresses — users:manage; lista direcciones para administración con sus propietarios.
router.get(
  "/addresses",
  requireAuth,
  requirePermission("users:manage"),
  asyncHandler(users.listAllAddresses),
);
// GET /users/:userId/addresses — users:manage; consulta las direcciones de un usuario.
router.get(
  "/users/:userId/addresses",
  requireAuth,
  requirePermission("users:manage"),
  validateRequest(userPath),
  asyncHandler(users.listUserAddresses),
);
// POST /users/:userId/addresses — users:manage; crea una dirección para un usuario existente.
router.post(
  "/users/:userId/addresses",
  requireAuth,
  requirePermission("users:manage"),
  validateRequest(addressForUser),
  asyncHandler(users.createAddressForUser),
);
// PATCH /addresses/:id — users:manage; edita dirección y propietario con serialización de predeterminadas.
router.patch(
  "/addresses/:id",
  requireAuth,
  requirePermission("users:manage"),
  validateRequest(updateManagedAddress),
  asyncHandler(users.updateManagedAddress),
);
// DELETE /addresses/:id — users:manage; elimina una dirección de cualquier usuario.
router.delete(
  "/addresses/:id",
  requireAuth,
  requirePermission("users:manage"),
  validateRequest(addressPath),
  asyncHandler(users.deleteManagedAddress),
);

// PATCH /me/profile — usuario autenticado; actualiza solamente su propio perfil.
router.patch(
  "/me/profile",
  requireAuth,
  validateRequest(profile),
  asyncHandler(users.updateProfile),
);
// GET /me/addresses — usuario autenticado; consulta únicamente sus direcciones.
router.get("/me/addresses", requireAuth, asyncHandler(users.listAddresses));
// POST /me/addresses — usuario autenticado; valida ciudad, dirección y datos opcionales.
router.post(
  "/me/addresses",
  requireAuth,
  validateRequest(address),
  asyncHandler(users.createAddress),
);
// PATCH /me/addresses/:id/default — usuario autenticado; UUID propio y booleano isDefault.
router.patch(
  "/me/addresses/:id/default",
  requireAuth,
  validateRequest(addressDefault),
  asyncHandler(users.setDefaultAddress),
);
// DELETE /me/addresses/:id — usuario autenticado; solo elimina una dirección propia.
router.delete(
  "/me/addresses/:id",
  requireAuth,
  validateRequest(addressPath),
  asyncHandler(users.deleteAddress),
);

export default router;
