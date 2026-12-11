import { httpError } from "../lib/errors.js";
import {
  nonNegativeMoney,
  dateOnly,
  optionalEmail,
  optionalText,
  positiveId,
  positiveInteger,
  purchaseLines,
  requiredText,
  uuid,
} from "./common.js";
import { MAX_DATABASE_INTEGER, MAX_DATABASE_MONEY_CENTS } from "../lib/validation.js";

export const productMinimum = ({ params, body }) => ({
  id: positiveId(params.id, "El producto"),
  minimum: positiveInteger(body.minimum, "El mínimo de stock", { allowZero: true }),
});

export const adjustment = ({ body }) => {
  if (
    (typeof body.quantity !== "number" && typeof body.quantity !== "string")
    || (typeof body.quantity === "string" && !/^-?\d+$/.test(body.quantity.trim()))
  ) {
    throw httpError(400, "La cantidad de ajuste debe ser un entero distinto de cero.");
  }
  const quantity = Number(body.quantity);
  if (!Number.isSafeInteger(quantity) || quantity === 0 || Math.abs(quantity) > MAX_DATABASE_INTEGER) {
    throw httpError(400, "La cantidad de ajuste debe ser un entero distinto de cero.");
  }
  return {
    productId: positiveId(body.productId, "El producto"),
    quantity,
    reason: requiredText(body.reason, "El motivo", 250),
  };
};

function supplierBody(body) {
  const email = optionalEmail(body.email);
  const firstName = optionalText(body.firstName, "El nombre del proveedor", 80);
  const lastName = optionalText(body.lastName, "Los apellidos del proveedor", 100);
  const name = optionalText(body.name, "El nombre del proveedor", 160)
    || [firstName, lastName].filter(Boolean).join(" ");
  if (!name) throw httpError(400, "El nombre del proveedor es obligatorio.");
  const categoryIds = body.categoryIds === undefined ? [] : body.categoryIds;
  if (!Array.isArray(categoryIds) || categoryIds.length > 100) {
    throw httpError(400, "categoryIds debe ser una lista de hasta 100 categorías.");
  }
  const normalizedCategoryIds = categoryIds.map((id) => positiveId(id, "La categoría"));
  if (new Set(normalizedCategoryIds).size !== normalizedCategoryIds.length) {
    throw httpError(400, "No repitas categorías del proveedor.");
  }
  return {
    name,
    firstName,
    lastName,
    categoryIds: normalizedCategoryIds,
    taxId: optionalText(body.taxId, "El NIT", 40),
    email,
    phone: optionalText(body.phone, "El teléfono", 30),
  };
}

export const createSupplier = ({ body }) => supplierBody(body);
export const updateSupplier = ({ params, body }) => {
  const status = body.status;
  if (!["active", "inactive"].includes(status)) throw httpError(400, "El estado debe ser active o inactive.");
  return { id: uuid(params.id, "El proveedor"), ...supplierBody(body), status };
};

export const supplierPath = ({ params }) => ({ id: uuid(params.id, "El proveedor") });

export const createPurchaseOrder = ({ body }) => {
  const items = purchaseLines(body.items);
  if (items.some((item) => item.unitCost === undefined)) {
    throw httpError(400, "El costo unitario es obligatorio para cada producto.");
  }
  const totalCents = items.reduce((sum, item) => sum + Math.round(item.unitCost * 100) * item.quantity, 0);
  if (!Number.isSafeInteger(totalCents) || totalCents > MAX_DATABASE_MONEY_CENTS) {
    throw httpError(400, "El total de la compra supera el máximo permitido.");
  }
  const distinctSupplierProducts = new Set(items.map((item) => `${item.productId}:${item.supplierId}`));
  if (distinctSupplierProducts.size !== items.length) {
    throw httpError(400, "No repitas el mismo producto para el mismo proveedor.");
  }
  const paymentMethod = requiredText(body.paymentMethod ?? "Transferencia bancaria", "El método de pago", 40);
  if (![
    "Transferencia bancaria",
    "Tarjeta débito o crédito",
    "PSE",
    "Consignación bancaria",
    "Transferencia",
    "Tarjeta",
  ].includes(paymentMethod)) {
    throw httpError(400, "El método de pago de la compra no es válido.");
  }
  const paymentStatus = body.paymentStatus ?? "pending";
  const normalizedPaymentStatus = ({ Pendiente: "pending", Pagado: "paid" }[paymentStatus] ?? paymentStatus);
  if (!["pending", "paid"].includes(normalizedPaymentStatus)) {
    throw httpError(400, "paymentStatus debe ser pending o paid.");
  }
  return { items, paymentMethod, paymentStatus: normalizedPaymentStatus };
};

export const purchaseOrderPath = ({ params }) => ({ orderId: uuid(params.id, "El pedido de compra") });

export const purchaseOrderPayment = ({ params, body }) => {
  const status = body.status;
  if (!["paid", "Pagado"].includes(status)) {
    throw httpError(400, "El estado del pago de compra solo puede cambiar a paid.");
  }
  return { orderId: uuid(params.id, "El pedido de compra"), status: "paid" };
};

export const receivePurchaseOrder = ({ params, body }) => {
  const items = body.items;
  if (items !== undefined && (!Array.isArray(items) || items.length === 0)) {
    throw httpError(400, "Indica los productos y cantidades recibidos.");
  }
  const normalized = items?.map((item) => ({
    purchaseOrderItemId: uuid(item?.purchaseOrderItemId, "La línea de compra"),
    quantity: positiveInteger(item?.quantity, "La cantidad recibida"),
    expiryDate: item?.expiryDate == null || item.expiryDate === ""
      ? null
      : dateOnly(String(item.expiryDate), "La fecha de vencimiento"),
  }));
  if (normalized && new Set(normalized.map((item) => item.purchaseOrderItemId)).size !== normalized.length) {
    throw httpError(400, "No repitas líneas de compra recibidas.");
  }
  return { orderId: uuid(params.id, "El pedido de compra"), items: normalized };
};

export const listLots = ({ query }) => {
  const days = query.expiringInDays === undefined
    ? 30
    : positiveInteger(query.expiringInDays, "Los días para vencimiento", { allowZero: true });
  if (days > 3650) throw httpError(400, "El rango de vencimiento no puede superar 3650 días.");
  if (query.includeExpired !== undefined && !["true", "false"].includes(query.includeExpired)) {
    throw httpError(400, "includeExpired debe ser true o false.");
  }
  return { days, includeExpired: query.includeExpired === "true" };
};

export const inventoryAudit = ({ body }) => {
  const counts = body.counts;
  if (!Array.isArray(counts) || counts.length === 0 || counts.length > 1000) {
    throw httpError(400, "El inventario físico debe incluir entre 1 y 1000 productos.");
  }
  const normalized = counts.map((count) => ({
    productId: positiveId(count?.productId, "El producto"),
    stock: positiveInteger(count?.stock, "El conteo físico", { allowZero: true }),
  }));
  if (new Set(normalized.map((count) => count.productId)).size !== normalized.length) {
    throw httpError(400, "No repitas productos en el conteo.");
  }
  return { counts: normalized };
};
