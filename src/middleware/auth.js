import jwt from "jsonwebtoken";
import { pool } from "../db/pool.js";
import { asyncHandler, httpError } from "../lib/errors.js";

export const requireAuth = asyncHandler(async (req, _res, next) => {
  const token = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) throw httpError(401, "Debes iniciar sesión.");

  let claims;
  try {
    claims = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    throw httpError(401, "La sesión no es válida o ha expirado.");
  }

  const { rows } = await pool.query(
    `SELECT u.id, u.first_name, u.last_name, u.email, u.phone, u.role_id, u.token_version,
            r.name AS role, r.permissions
     FROM users u JOIN roles r ON r.id = u.role_id
     WHERE u.id = $1 AND u.status = 'active'`,
    [claims.sub],
  );
  if (!rows[0]) throw httpError(401, "La cuenta no existe o está inactiva.");
  if ((claims.ver ?? 0) !== rows[0].token_version) {
    throw httpError(401, "La sesión fue revocada. Inicia sesión nuevamente.");
  }

  req.user = rows[0];
  next();
});

export function requirePermission(permission) {
  return (req, _res, next) => {
    if (!req.user) return next(httpError(401, "Debes iniciar sesión."));
    if (!req.user.permissions.includes("*") && !req.user.permissions.includes(permission)) {
      return next(httpError(403, "No tienes permiso para realizar esta acción."));
    }
    return next();
  };
}
