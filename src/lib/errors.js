export function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

export function asyncHandler(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

export function errorHandler(error, _req, res, _next) {
  if (error.code === "23505") {
    return res.status(409).json({ error: "Ya existe un registro con esos datos." });
  }
  if (error.code === "23503") {
    return res.status(409).json({ error: "El registro está relacionado con otros datos." });
  }

  const status = Number(error.status) || 500;
  if (status >= 500) console.error(error);
  return res.status(status).json({
    error: status >= 500 ? "Error interno del servidor." : error.message,
  });
}
