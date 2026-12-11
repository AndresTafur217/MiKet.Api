import { httpError } from "../lib/errors.js";
import {
  nonNegativeMoney,
  optionalText,
  positiveId,
  positiveInteger,
  requiredText,
  uuid,
  validateOrderItems,
} from "../lib/validation.js";

export function email(value, label = "El correo") {
  const normalized = requiredText(value, label, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    throw httpError(400, `${label} no es válido.`);
  }
  return normalized;
}

export function password(value, { requireMinimum = true } = {}) {
  const minimumLength = requireMinimum ? 8 : 1;
  if (
    typeof value !== "string"
    || value.length < minimumLength
    || Buffer.byteLength(value, "utf8") > 72
  ) {
    throw httpError(400, requireMinimum
      ? "La contraseña debe tener entre 8 y 72 bytes UTF-8."
      : "La contraseña es obligatoria y no puede superar 72 bytes UTF-8.");
  }
  return value;
}

export function optionalEmail(value) {
  if (value == null || value === "") return null;
  return email(value);
}

export function imageUrl(value) {
  const url = optionalText(value, "La imagen", 2048);
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("unsupported protocol");
  } catch {
    throw httpError(400, "La imagen debe ser una URL HTTP o HTTPS válida.");
  }
  return url;
}

export function booleanValue(value, label) {
  if (typeof value !== "boolean") throw httpError(400, `${label} debe ser true o false.`);
  return value;
}

export function dateOnly(value, label = "La fecha") {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw httpError(400, `${label} debe tener formato YYYY-MM-DD.`);
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw httpError(400, `${label} no es una fecha válida.`);
  }
  return value;
}

export function optionalBoolean(value, label, fallback = false) {
  if (value === undefined) return fallback;
  return booleanValue(value, label);
}

export function productId(value) {
  return positiveId(value, "El producto");
}

export function purchaseLines(items) {
  if (!Array.isArray(items) || items.length === 0 || items.length > 100) {
    throw httpError(400, "La operación debe contener entre 1 y 100 productos.");
  }
  return items.map((item) => {
    const id = productId(item?.productId);
    return {
      productId: id,
      supplierId: uuid(item?.supplierId, "El proveedor"),
      quantity: positiveInteger(item?.quantity, "La cantidad"),
      unitCost: item?.unitCost === undefined ? undefined : nonNegativeMoney(item.unitCost, "El costo unitario"),
    };
  });
}

export {
  httpError,
  nonNegativeMoney,
  optionalText,
  positiveId,
  positiveInteger,
  requiredText,
  uuid,
  validateOrderItems,
};
