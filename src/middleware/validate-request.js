import { httpError } from "../lib/errors.js";

export function validateRequest(schema) {
  return (req, _res, next) => {
    try {
      const body = req.body ?? {};
      if (typeof body !== "object" || Array.isArray(body)) {
        throw httpError(400, "El cuerpo de la solicitud debe ser un objeto JSON.");
      }
      req.validated = schema({ body, params: req.params, query: req.query });
      next();
    } catch (error) {
      next(error);
    }
  };
}
