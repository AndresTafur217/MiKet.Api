import { httpError } from "../lib/errors.js";
import {
  dateOnly,
  nonNegativeMoney,
  optionalText,
  requiredText,
  uuid,
  validateOrderItems,
} from "./common.js";

const paymentMethods = [
  "Efectivo",
  "Tarjeta",
  "PSE",
  "Transferencia",
  "Tarjeta débito o crédito",
  "Transferencia bancaria",
  "Consignación bancaria",
];

function saleBody(body, { online }) {
  if (typeof body.invoiceRequested !== "undefined" && typeof body.invoiceRequested !== "boolean") {
    throw httpError(400, "invoiceRequested debe ser un valor booleano.");
  }
  const methods = online ? paymentMethods.filter((method) => method !== "Efectivo") : paymentMethods;
  const rawPaymentStatus = body.paymentStatus ?? "paid";
  const paymentStatus = online
    ? "pending_payment"
    : ({ Pagada: "paid", Pendiente: "pending_payment" }[rawPaymentStatus] ?? rawPaymentStatus);
  if (!online && !["paid", "pending_payment"].includes(paymentStatus)) {
    throw httpError(400, "paymentStatus debe ser paid o pending_payment.");
  }
  const payments = online || body.payments === undefined
    ? [{
      method: requiredText(body.paymentMethod, "El método de pago", 40),
      amount: null,
    }]
    : (() => {
      if (!Array.isArray(body.payments) || body.payments.length === 0 || body.payments.length > 4) {
        throw httpError(400, "La venta debe incluir entre 1 y 4 medios de pago.");
      }
      const entries = body.payments.map((payment) => ({
        method: requiredText(payment?.method, "El método de pago", 40),
        amount: nonNegativeMoney(payment?.amount, "El monto del pago"),
      }));
      if (new Set(entries.map((payment) => payment.method)).size !== entries.length) {
        throw httpError(400, "No repitas medios de pago en la misma venta.");
      }
      return entries;
    })();
  if (payments.some((payment) => !methods.includes(payment.method))) {
    throw httpError(400, "El método de pago no está permitido para esta venta.");
  }
  if (!online && paymentStatus === "pending_payment" && payments.length !== 1) {
    throw httpError(400, "Una venta POS pendiente solo puede registrar un pago pendiente.");
  }
  return {
    items: online && body.items === undefined ? null : validateOrderItems(body.items),
    payments,
    paymentStatus,
    invoiceRequested: body.invoiceRequested === true,
  };
}

export const createOrder = ({ body }) => ({
  ...saleBody(body, { online: true }),
  addressId: body.addressId ? uuid(body.addressId, "La dirección") : null,
  useSavedCart: body.items === undefined,
});

export const createPosSale = ({ body }) => {
  const customerId = body.customerId == null || body.customerId === ""
    ? null
    : uuid(String(body.customerId), "El cliente");
  const addressId = body.addressId ? uuid(body.addressId, "La dirección") : null;
  if (addressId && !customerId) throw httpError(400, "Un domicilio POS requiere un cliente registrado.");
  return {
    ...saleBody(body, { online: false }),
    customerId,
    addressId,
  };
};

export const saleReferencePath = ({ params }) => {
  const reference = requiredText(params.id, "La venta", 40);
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(reference)
    && !/^MK-\d{8}-\d{6,}$/.test(reference)
  ) {
    throw httpError(400, "El identificador de venta o pedido no es válido.");
  }
  return { reference };
};

export const orderStatus = ({ params, body }) => {
  const status = body.status;
  if (!["preparing", "ready", "shipped", "delivered", "cancelled"].includes(status)) {
    throw httpError(400, "Estado de pedido no válido.");
  }
  return { saleId: uuid(params.saleId, "El pedido"), status };
};

export const paymentConfirmation = ({ params, body }) => ({
  saleId: uuid(params.saleId, "La venta"),
  externalReference: body.externalReference == null
    ? null
    : requiredText(body.externalReference, "La referencia de pago", 150),
  amount: nonNegativeMoney(body.amount, "El monto"),
});

export const paymentFailure = ({ params, body }) => ({
  saleId: uuid(params.saleId, "La venta"),
  reason: optionalText(body.reason, "El motivo", 250) || "Pago rechazado durante la validación manual.",
});

export const paymentPath = ({ params }) => ({ saleId: uuid(params.saleId, "La venta") });

export const invoicePath = ({ params }) => ({ saleId: uuid(params.saleId, "La venta") });

export const invoiceUpdate = ({ params, body }) => {
  const status = body.status;
  if (!["issued", "validated", "rejected", "cancelled"].includes(status)) {
    throw httpError(400, "Estado de factura no válido.");
  }
  const prefix = body.prefix == null ? null : requiredText(body.prefix, "El prefijo", 20);
  const invoiceNumber = body.invoiceNumber == null ? null : requiredText(body.invoiceNumber, "El número de factura", 40);
  const cufe = body.cufe == null ? null : requiredText(body.cufe, "El CUFE", 150);
  if (["issued", "validated"].includes(status) && (!prefix || !invoiceNumber)) {
    throw httpError(400, "Una factura emitida debe incluir prefijo y número.");
  }
  if (status === "validated" && !cufe) throw httpError(400, "Una factura validada debe incluir el CUFE.");
  return { saleId: uuid(params.saleId, "La venta"), status, prefix, invoiceNumber, cufe };
};

export const salesReport = ({ query }) => {
  const from = query.from == null ? null : dateOnly(query.from, "La fecha inicial");
  const to = query.to == null ? null : dateOnly(query.to, "La fecha final");
  if (from && to && from > to) throw httpError(400, "La fecha inicial no puede superar la fecha final.");
  return { from, to };
};
