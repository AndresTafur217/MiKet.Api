import { httpError } from "../lib/errors.js";

const requestWindowMs = 15 * 60 * 1000;
const requestLimit = 10;
const requestsByIp = new Map();
const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [ip, request] of requestsByIp) {
    if (now - request.startedAt >= requestWindowMs) requestsByIp.delete(ip);
  }
}, requestWindowMs);
cleanupTimer.unref();

export function passwordResetRateLimit(req, _res, next) {
  const now = Date.now();
  const request = requestsByIp.get(req.ip);
  if (!request || now - request.startedAt >= requestWindowMs) {
    requestsByIp.set(req.ip, { startedAt: now, count: 1 });
  } else if (request.count >= requestLimit) {
    return next(httpError(429, "Demasiados intentos. Espera unos minutos antes de volver a intentarlo."));
  } else {
    request.count += 1;
  }

  return next();
}
