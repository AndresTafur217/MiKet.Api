import { httpError } from "./errors.js";

export const MAX_DATABASE_INTEGER = 2_147_483_647;
export const MAX_DATABASE_MONEY = 9_999_999_999.99;
export const MAX_DATABASE_MONEY_CENTS = 999_999_999_999;

export function positiveId(value, label = "identificador") {
  if (
    (typeof value !== "number" && typeof value !== "string")
    || (typeof value === "string" && !/^\d+$/.test(value.trim()))
  ) {
    throw httpError(400, `${label} no es válido.`);
  }
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1 || id > MAX_DATABASE_INTEGER) {
    throw httpError(400, `${label} no es válido.`);
  }
  return id;
}

export function requiredText(value, label, maxLength = 200) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maxLength) {
    throw httpError(400, `${label} es obligatorio y debe tener máximo ${maxLength} caracteres.`);
  }
  return value.trim();
}

export function optionalText(value, label, maxLength = 200) {
  if (value == null || value === "") return null;
  return requiredText(value, label, maxLength);
}

export function uuid(value, label = "identificador") {
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw httpError(400, `${label} no es válido.`);
  }
  return value.toLowerCase();
}

export function positiveInteger(value, label, { allowZero = false } = {}) {
  if (
    (typeof value !== "number" && typeof value !== "string")
    || (typeof value === "string" && !/^\d+$/.test(value.trim()))
  ) {
    throw httpError(400, `${label} debe ser un número entero${allowZero ? " no negativo" : " positivo"}.`);
  }
  const number = Number(value);
  if (
    !Number.isSafeInteger(number)
    || number > MAX_DATABASE_INTEGER
    || (allowZero ? number < 0 : number < 1)
  ) {
    throw httpError(400, `${label} debe ser un número entero${allowZero ? " no negativo" : " positivo"}.`);
  }
  return number;
}

export function nonNegativeMoney(value, label) {
  if (
    (typeof value !== "number" && typeof value !== "string")
    || (typeof value === "string" && !value.trim())
  ) {
    throw httpError(400, `${label} debe ser un valor monetario no negativo con máximo dos decimales.`);
  }
  const amount = Number(value);
  if (
    !Number.isFinite(amount)
    || amount < 0
    || amount > MAX_DATABASE_MONEY
    || Number(amount.toFixed(2)) !== amount
  ) {
    throw httpError(400, `${label} debe ser un valor monetario no negativo con máximo dos decimales.`);
  }
  return amount;
}

export function validateOrderItems(items) {
  if (!Array.isArray(items) || items.length === 0 || items.length > 100) {
    throw httpError(400, "El pedido debe contener entre 1 y 100 productos.");
  }

  const seen = new Set();
  return items.map((item) => {
    const productId = positiveId(item?.productId, "El producto");
    const quantity = positiveInteger(item?.quantity, "La cantidad");
    if (seen.has(productId)) throw httpError(400, "No repitas productos; consolida sus cantidades.");
    seen.add(productId);
    return { productId, quantity };
  });
}
