import { Router } from "express";
import * as auth from "../controllers/auth.js";
import { asyncHandler } from "../lib/errors.js";
import { requireAuth } from "../middleware/auth.js";
import { validateRequest } from "../middleware/validate-request.js";
import { passwordResetRateLimit } from "../middleware/password-reset-rate-limit.js";
import {
  login,
  passwordResetConfirmation,
  passwordResetRequest,
  register,
  registerConfirmation,
} from "../validators/auth.js";

const router = Router();

// POST /auth/register — público; envía un código y solo permite autorregistro con rol cliente.
router.post(
  "/register",
  passwordResetRateLimit,
  validateRequest(register),
  asyncHandler(auth.register),
);
// POST /auth/register/confirm — público; valida el código y activa la cuenta cliente.
router.post(
  "/register/confirm",
  passwordResetRateLimit,
  validateRequest(registerConfirmation),
  asyncHandler(auth.confirmRegistration),
);
// POST /auth/login — público; correo válido y contraseña requerida.
router.post("/login", validateRequest(login), asyncHandler(auth.login));
// POST /auth/password-reset/request — público; código temporal para cualquier rol, sin revelar si el correo existe.
router.post(
  "/password-reset/request",
  passwordResetRateLimit,
  validateRequest(passwordResetRequest),
  asyncHandler(auth.requestPasswordReset),
);
// POST /auth/password-reset/confirm — público; código de seis dígitos de un solo uso y nueva contraseña.
router.post(
  "/password-reset/confirm",
  passwordResetRateLimit,
  validateRequest(passwordResetConfirmation),
  asyncHandler(auth.confirmPasswordReset),
);
// GET /auth/me — requiere Bearer JWT válido y cuenta activa.
router.get("/me", requireAuth, asyncHandler(auth.me));

export default router;
