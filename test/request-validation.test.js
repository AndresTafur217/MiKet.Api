import test from "node:test";
import assert from "node:assert/strict";
import { createOrder, createPosSale, invoiceUpdate, salesReport } from "../src/validators/sales.js";
import { adjustment, createPurchaseOrder, createSupplier } from "../src/validators/inventory.js";
import { listProducts } from "../src/validators/catalog.js";
import { roleBody, roleUpdate, userPath } from "../src/validators/users.js";
import {
  passwordResetConfirmation,
  passwordResetRequest,
  register,
  registerConfirmation,
} from "../src/validators/auth.js";

test("el catálogo normaliza paginación y rechaza rangos de precio invertidos", () => {
  assert.deepEqual(listProducts({ query: { page: "2", limit: "50", available: "true" } }), {
    page: 2,
    limit: 50,
    search: null,
    categoryId: null,
    minPrice: null,
    maxPrice: null,
    available: true,
    sort: "name",
  });
  assert.equal(listProducts({ query: { available: "false" } }).available, false);
  assert.equal(listProducts({ query: {} }).available, null);
  assert.throws(() => listProducts({ query: { minPrice: "100", maxPrice: "20" } }), { status: 400 });
});

test("el checkout puede usar el carrito guardado y no acepta efectivo en pedidos virtuales", () => {
  assert.deepEqual(createOrder({ body: { paymentMethod: "PSE" } }), {
    items: null,
    payments: [{ method: "PSE", amount: null }],
    paymentStatus: "pending_payment",
    invoiceRequested: false,
    addressId: null,
    useSavedCart: true,
  });
  assert.equal(createOrder({
    body: {
      paymentMethod: "Tarjeta débito o crédito",
      items: [{ productId: 1, quantity: 1 }],
    },
  }).payments[0].method, "Tarjeta débito o crédito");
  assert.throws(
    () => createOrder({ body: { paymentMethod: "Efectivo", items: [{ productId: 1, quantity: 1 }] } }),
    { status: 400 },
  );
});

test("el POS valida pagos mixtos, estados y domicilio asociado al cliente", () => {
  const sale = createPosSale({ body: {
    items: [{ productId: 1, quantity: 2 }],
    paymentStatus: "paid",
    payments: [
      { method: "Efectivo", amount: 100 },
      { method: "Tarjeta débito o crédito", amount: 50 },
    ],
  } });
  assert.equal(sale.payments.length, 2);
  assert.throws(
    () => createPosSale({
      body: { items: [{ productId: 1, quantity: 1 }], paymentMethod: "Efectivo", addressId: "9f4f879b-a4d3-4f20-9b9d-16a11ea9a3b6" },
    }),
    { status: 400 },
  );
  assert.throws(
    () => createPosSale({
      body: { items: [{ productId: 1, quantity: 1 }], paymentStatus: "pending_payment", payments: [
        { method: "Efectivo", amount: 1 },
        { method: "PSE", amount: 1 },
      ] },
    }),
    { status: 400 },
  );
});

test("cada línea de compra requiere proveedor, cantidad y costo válidos", () => {
  const firstSupplier = "9f4f879b-a4d3-4f20-9b9d-16a11ea9a3b6";
  const secondSupplier = "7f89c8c0-85c1-4cc7-94ef-142ea4bd188f";
  assert.throws(
    () => createPurchaseOrder({ body: { items: [{ productId: 3, quantity: 1, unitCost: 1.5, supplierId: "bad" }] } }),
    { status: 400 },
  );
  assert.throws(
    () => createPurchaseOrder({ body: { items: [{ productId: 3, quantity: 1, supplierId: firstSupplier }] } }),
    { status: 400 },
  );
  const purchase = createPurchaseOrder({ body: { paymentMethod: "Transferencia bancaria", paymentStatus: "Pendiente", items: [
    { productId: 3, quantity: 1, unitCost: 1.5, supplierId: firstSupplier },
    { productId: 3, quantity: 2, unitCost: 1.25, supplierId: secondSupplier },
  ] } });
  assert.equal(purchase.items.length, 2);
  assert.equal(purchase.paymentStatus, "pending");
  assert.throws(
    () => createPurchaseOrder({ body: { items: [
      { productId: 3, quantity: 2_147_483_647, unitCost: 9_999_999_999.99, supplierId: firstSupplier },
    ] } }),
    { status: 400 },
  );
  assert.throws(
    () => createPurchaseOrder({ body: { items: [
      { productId: 3, quantity: 1, unitCost: 1.5, supplierId: firstSupplier },
      { productId: 3, quantity: 2, unitCost: 1.25, supplierId: firstSupplier },
    ] } }),
    { status: 400 },
  );
});

test("proveedores y roles validan sus relaciones y permisos", () => {
  const supplier = createSupplier({ body: {
    firstName: "Distribuciones",
    lastName: "Central",
    categoryIds: ["1", "2"],
  } });
  assert.equal(supplier.name, "Distribuciones Central");
  assert.deepEqual(supplier.categoryIds, [1, 2]);
  assert.throws(() => createSupplier({ body: { name: "Proveedor", categoryIds: [1, 1] } }), { status: 400 });
  assert.deepEqual(roleBody({ body: {
    name: "cajero",
    permissions: ["catalog:read", "sales:create_pos"],
    salary: "1800000",
  } }).permissions, ["catalog:read", "sales:create_pos"]);
  assert.throws(() => roleBody({ body: { name: "cajero", permissions: ["admin:all"], salary: 0 } }), { status: 400 });
  assert.throws(() => roleUpdate({
    params: { name: "cliente" },
    body: { name: "cliente_nuevo", permissions: ["catalog:read"], salary: 0 },
  }), { status: 400 });
});

test("los ajustes de inventario requieren enteros dentro del rango de PostgreSQL", () => {
  const valid = adjustment({ body: { productId: 1, quantity: "-3", reason: "Conteo físico" } });
  assert.equal(valid.quantity, -3);
  assert.throws(
    () => adjustment({ body: { productId: 1, quantity: "1.5", reason: "Conteo físico" } }),
    { status: 400 },
  );
  assert.throws(
    () => adjustment({ body: { productId: 1, quantity: "2147483648", reason: "Conteo físico" } }),
    { status: 400 },
  );
});

test("las rutas administrativas validan userId y normalizan los UUID", () => {
  const userId = "9F4F879B-A4D3-4F20-9B9D-16A11EA9A3B6";
  assert.deepEqual(userPath({ params: { userId } }), { id: userId.toLowerCase() });
  assert.deepEqual(userPath({ params: { id: userId } }), { id: userId.toLowerCase() });
  assert.throws(() => userPath({ params: { userId: "no-es-uuid" } }), { status: 400 });
});

test("la recuperación de contraseña valida correo, código y contraseña sin requerir un rol", () => {
  assert.deepEqual(passwordResetRequest({ body: { email: " Cliente@Ejemplo.com " } }), {
    email: "cliente@ejemplo.com",
  });
  assert.deepEqual(passwordResetConfirmation({
    body: { email: "empleado@ejemplo.com", code: "004281", newPassword: "NuevaClave123" },
  }), {
    email: "empleado@ejemplo.com",
    code: "004281",
    newPassword: "NuevaClave123",
  });
  assert.throws(
    () => passwordResetConfirmation({
      body: { email: "cliente@ejemplo.com", code: "4281", newPassword: "NuevaClave123" },
    }),
    { status: 400 },
  );
  assert.throws(
    () => passwordResetConfirmation({
      body: { email: "cliente@ejemplo.com", code: "004281", newPassword: "corta" },
    }),
    { status: 400 },
  );
});

test("el registro público normaliza los datos, ignora el rol solicitado y valida el código", () => {
  assert.deepEqual(register({ body: {
    firstName: " Ana ",
    lastName: " Pérez ",
    email: " Ana@Ejemplo.com ",
    password: "ClaveSegura123",
    phone: "3001234567",
    role: "administrador",
  } }), {
    firstName: "Ana",
    lastName: "Pérez",
    email: "ana@ejemplo.com",
    password: "ClaveSegura123",
    phone: "3001234567",
  });
  assert.deepEqual(registerConfirmation({
    body: { email: " Ana@Ejemplo.com ", code: "004281" },
  }), {
    email: "ana@ejemplo.com",
    code: "004281",
  });
  assert.throws(
    () => registerConfirmation({ body: { email: "ana@ejemplo.com", code: "4281" } }),
    { status: 400 },
  );
});

test("los informes validan fechas reales e inclusivas", () => {
  assert.deepEqual(salesReport({ query: { from: "2026-12-01", to: "2026-12-04" } }), {
    from: "2026-12-01",
    to: "2026-12-04",
  });
  assert.throws(() => salesReport({ query: { from: "2026-02-30" } }), { status: 400 });
});

test("la factura requiere metadatos cuando cambia a emitida o validada", () => {
  const saleId = "9f4f879b-a4d3-4f20-9b9d-16a11ea9a3b6";
  assert.throws(
    () => invoiceUpdate({ params: { saleId }, body: { status: "issued" } }),
    { status: 400 },
  );
  assert.equal(invoiceUpdate({
    params: { saleId },
    body: { status: "validated", prefix: "MK", invoiceNumber: "0001", cufe: "CUFE-DEMO" },
  }).status, "validated");
});
