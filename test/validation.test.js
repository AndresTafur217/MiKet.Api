import test from "node:test";
import assert from "node:assert/strict";
import {
  nonNegativeMoney,
  positiveId,
  positiveInteger,
  validateOrderItems,
} from "../src/lib/validation.js";

test("valida y normaliza los productos de un pedido", () => {
  assert.deepEqual(validateOrderItems([{ productId: "4", quantity: "2" }]), [
    { productId: 4, quantity: 2 },
  ]);
});

test("rechaza pedidos vacíos, cantidades inválidas y productos duplicados", () => {
  for (const items of [
    [],
    [{ productId: 1, quantity: 0 }],
    [{ productId: 1, quantity: 1 }, { productId: 1, quantity: 2 }],
  ]) {
    assert.throws(() => validateOrderItems(items), { status: 400 });
  }
});

test("limita enteros y valores monetarios al rango admitido por PostgreSQL", () => {
  assert.throws(() => positiveId("2147483648"), { status: 400 });
  assert.throws(() => positiveInteger("2147483648", "La cantidad"), { status: 400 });
  assert.throws(() => positiveInteger("", "La cantidad", { allowZero: true }), { status: 400 });
  assert.throws(() => nonNegativeMoney("10000000000", "El precio"), { status: 400 });
  assert.throws(() => nonNegativeMoney("", "El precio"), { status: 400 });
});
