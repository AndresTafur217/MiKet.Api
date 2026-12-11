import { pool } from "../db/pool.js";
import { httpError } from "../lib/errors.js";
import { MAX_DATABASE_MONEY_CENTS } from "../lib/validation.js";
import { inTransaction } from "../lib/transaction.js";

async function createSale({
  user,
  items,
  payments,
  paymentStatus,
  addressId,
  customerId,
  invoiceRequested,
  saleType,
}, client) {
  if (addressId) {
    const addressOwnerId = saleType === "pos" ? customerId : user.id;
    if (!addressOwnerId) throw httpError(400, "El domicilio POS requiere un cliente registrado.");
    const { rows } = await client.query(
      "SELECT id FROM addresses WHERE id = $1 AND user_id = $2",
      [addressId, addressOwnerId],
    );
    if (!rows[0]) throw httpError(400, "La dirección no existe o no pertenece al cliente.");
  }
  const productIds = items.map(({ productId }) => productId).sort((a, b) => a - b);
  const { rows: products } = await client.query(
    `SELECT id, name, price, stock FROM products
     WHERE id = ANY($1::int[]) AND active = true ORDER BY id FOR UPDATE`,
    [productIds],
  );
  if (products.length !== productIds.length) throw httpError(400, "Uno o más productos no están disponibles.");
  const { rows: expiredLots } = await client.query(
    `SELECT product_id, COALESCE(sum(quantity_remaining), 0)::int AS quantity
     FROM inventory_lots
     WHERE product_id = ANY($1::int[]) AND expiry_date < CURRENT_DATE AND quantity_remaining > 0
     GROUP BY product_id`,
    [productIds],
  );
  const expiredByProduct = new Map(expiredLots.map((lot) => [lot.product_id, lot.quantity]));

  const byId = new Map(products.map((product) => [product.id, product]));
  const details = items.map(({ productId, quantity }) => {
    const product = byId.get(productId);
    const sellableStock = Math.max(0, product.stock - (expiredByProduct.get(productId) || 0));
    if (quantity > sellableStock) throw httpError(409, `Stock insuficiente o vencido para ${product.name}.`);
    const price = Number(product.price);
    const subtotalCents = Math.round(price * 100) * quantity;
    if (!Number.isSafeInteger(subtotalCents) || subtotalCents > MAX_DATABASE_MONEY_CENTS) {
      throw httpError(409, `El subtotal de ${product.name} supera el máximo permitido.`);
    }
    const subtotal = subtotalCents / 100;
    return { productId, quantity, name: product.name, price, subtotal };
  });
  const deliveryFee = addressId ? Number(process.env.DELIVERY_FEE_COP ?? 0) : 0;
  if (!Number.isSafeInteger(deliveryFee) || deliveryFee < 0) {
    throw new Error("DELIVERY_FEE_COP debe ser un entero no negativo.");
  }
  const totalCents = details.reduce((sum, item) => sum + Math.round(item.subtotal * 100), 0)
    + deliveryFee * 100;
  if (!Number.isSafeInteger(totalCents) || totalCents > MAX_DATABASE_MONEY_CENTS) {
    throw httpError(409, "El total de la venta supera el máximo permitido.");
  }
  const total = totalCents / 100;
  const resolvedPayments = payments.map((payment) => ({
    method: payment.method,
    amountCents: payment.amount === null ? totalCents : Math.round(payment.amount * 100),
  }));
  const paymentsTotal = resolvedPayments.reduce((sum, payment) => sum + payment.amountCents, 0);
  if (paymentsTotal !== totalCents) {
    throw httpError(400, "La suma de los medios de pago debe coincidir con el total de la venta.");
  }
  if (saleType === "pos" && paymentStatus === "pending_payment" && resolvedPayments[0].amountCents !== totalCents) {
    throw httpError(400, "El pago pendiente debe cubrir el total completo de la venta.");
  }
  const saleStatus = saleType === "online" ? "pending_payment" : paymentStatus;
  const buyerId = saleType === "pos" ? customerId : user.id;
  const { rows: sales } = await client.query(
    `INSERT INTO sales (customer_id, employee_id, sale_type, status, total, invoice_requested)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, order_number, status, created_at`,
    [buyerId, saleType === "pos" ? user.id : null, saleType, saleStatus, total, invoiceRequested],
  );
  const sale = sales[0];

  for (const item of details) {
    const { rows: saleItems } = await client.query(
      `INSERT INTO sale_items (sale_id, product_id, quantity, unit_price, subtotal)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [sale.id, item.productId, item.quantity, item.price, item.subtotal],
    );
    let remainingFromLots = item.quantity;
    const { rows: lots } = await client.query(
      `SELECT id, quantity_remaining FROM inventory_lots
       WHERE product_id = $1 AND quantity_remaining > 0
         AND (expiry_date IS NULL OR expiry_date >= CURRENT_DATE)
       ORDER BY expiry_date ASC NULLS LAST, entered_at ASC
       FOR UPDATE`,
      [item.productId],
    );
    for (const lot of lots) {
      if (remainingFromLots === 0) break;
      const taken = Math.min(remainingFromLots, lot.quantity_remaining);
      await client.query(
        "UPDATE inventory_lots SET quantity_remaining = quantity_remaining - $1 WHERE id = $2",
        [taken, lot.id],
      );
      await client.query(
        "INSERT INTO sale_item_lots (sale_item_id, lot_id, quantity) VALUES ($1, $2, $3)",
        [saleItems[0].id, lot.id, taken],
      );
      remainingFromLots -= taken;
    }
    await client.query(
      "UPDATE products SET stock = stock - $1, updated_at = now() WHERE id = $2",
      [item.quantity, item.productId],
    );
    await client.query(
      `INSERT INTO inventory_movements (product_id, user_id, reference_id, movement_type, quantity)
       VALUES ($1, $2, $3, 'sale', $4)`,
      [item.productId, user.id, sale.id, item.quantity],
    );
  }
  for (const payment of resolvedPayments) {
    await client.query(
      "INSERT INTO payments (sale_id, method, amount, status) VALUES ($1, $2, $3, $4)",
      [
        sale.id,
        payment.method,
        payment.amountCents / 100,
        saleStatus === "paid" ? "paid" : "pending",
      ],
    );
  }
  if (saleType === "online" || addressId) {
    await client.query(
      `INSERT INTO customer_orders (sale_id, delivery_address_id, delivery_fee, status)
       VALUES ($1, $2, $3, 'pending')`,
      [sale.id, addressId, deliveryFee],
    );
  }
  if (invoiceRequested) {
    await client.query("INSERT INTO electronic_invoices (sale_id, status) VALUES ($1, 'requested')", [sale.id]);
  }

  return {
    id: sale.order_number,
    saleId: sale.id,
    status: sale.status,
    paymentMethod: resolvedPayments.length === 1 ? resolvedPayments[0].method : null,
    payments: resolvedPayments.map((payment) => ({
      method: payment.method,
      amount: payment.amountCents / 100,
    })),
    createdAt: sale.created_at,
    total,
    deliveryFee,
    items: details.map((item) => ({
      productId: item.productId,
      nombre: item.name,
      quantity: item.quantity,
      precio: item.price,
      subtotal: item.subtotal,
    })),
  };
}

async function cancelPendingSale(client, saleId, actorId) {
  const { rows: items } = await client.query(
    "SELECT id, product_id, quantity FROM sale_items WHERE sale_id = $1",
    [saleId],
  );
  for (const item of items) {
    await client.query(
      "UPDATE products SET stock = stock + $1, updated_at = now() WHERE id = $2",
      [item.quantity, item.product_id],
    );
    await client.query(
      `INSERT INTO inventory_movements (product_id, user_id, reference_id, movement_type, quantity, notes)
       VALUES ($1, $2, $3, 'return_in', $4, 'Devolución por anulación de pago')`,
      [item.product_id, actorId, saleId, item.quantity],
    );
    const { rows: lots } = await client.query(
      "SELECT lot_id, quantity FROM sale_item_lots WHERE sale_item_id = $1",
      [item.id],
    );
    for (const lot of lots) {
      await client.query(
        "UPDATE inventory_lots SET quantity_remaining = quantity_remaining + $1 WHERE id = $2",
        [lot.quantity, lot.lot_id],
      );
    }
  }
  await client.query("UPDATE sales SET status = 'cancelled', updated_at = now() WHERE id = $1", [saleId]);
  await client.query("UPDATE payments SET status = 'failed' WHERE sale_id = $1 AND status = 'pending'", [saleId]);
  await client.query("UPDATE customer_orders SET status = 'cancelled', updated_at = now() WHERE sale_id = $1", [saleId]);
  await client.query("UPDATE electronic_invoices SET status = 'cancelled' WHERE sale_id = $1 AND status = 'requested'", [saleId]);
}

export async function createOrder(req, res) {
  const input = req.validated;
  const sale = await inTransaction(async (client) => {
    let items = input.items;
    let savedCart = null;
    if (input.useSavedCart) {
      const { rows } = await client.query(
        "SELECT product_id AS \"productId\", quantity FROM shopping_cart_items WHERE user_id = $1 ORDER BY product_id",
        [req.user.id],
      );
      if (!rows.length) throw httpError(400, "El carrito está vacío.");
      savedCart = rows;
      items = rows;
    }
    const createdSale = await createSale({
      ...input,
      items,
      user: req.user,
      saleType: "online",
    }, client);

    if (input.useSavedCart) {
      const { rows: currentCart } = await client.query(
        `SELECT product_id AS "productId", quantity FROM shopping_cart_items
         WHERE user_id = $1 ORDER BY product_id FOR UPDATE`,
        [req.user.id],
      );
      if (JSON.stringify(currentCart) !== JSON.stringify(savedCart)) {
        throw httpError(409, "El carrito cambió durante el pago; vuelve a revisar el pedido.");
      }
      await client.query("DELETE FROM shopping_cart_items WHERE user_id = $1", [req.user.id]);
    } else {
      const productIds = items.map((item) => item.productId);
      await client.query(
        "DELETE FROM shopping_cart_items WHERE user_id = $1 AND product_id = ANY($2::int[])",
        [req.user.id, productIds],
      );
    }
    return createdSale;
  });
  res.status(201).json({ data: sale });
}

export async function createPosSale(req, res) {
  const input = req.validated;
  const sale = await inTransaction((client) => createSale({
    ...input,
    user: req.user,
    saleType: "pos",
  }, client));
  res.status(201).json({ data: sale });
}

export async function listOrders(req, res) {
  const canReadAll = req.user.permissions.includes("*") || req.user.permissions.includes("orders:read:all");
  const { rows } = await pool.query(
    `SELECT s.id AS "saleId", s.order_number AS id, s.status AS "paymentStatus",
            co.status AS "deliveryStatus", s.total::float8 AS total,
            s.created_at AS "createdAt", p.method AS "paymentMethod",
            p.payments,
            COALESCE(json_agg(json_build_object(
              'productId', si.product_id, 'nombre', pr.name,
              'quantity', si.quantity, 'precio', si.unit_price::float8,
              'subtotal', si.subtotal::float8
            )) FILTER (WHERE si.id IS NOT NULL), '[]'::json) AS items
     FROM sales s JOIN customer_orders co ON co.sale_id = s.id
     LEFT JOIN sale_items si ON si.sale_id = s.id
     LEFT JOIN products pr ON pr.id = si.product_id
     LEFT JOIN LATERAL (
       SELECT string_agg(method, ', ' ORDER BY created_at) AS method,
              jsonb_agg(jsonb_build_object('method', method, 'amount', amount::float8, 'status', status)
                ORDER BY created_at) AS payments
       FROM payments WHERE sale_id = s.id
     ) p ON true
     WHERE ($1::boolean OR s.customer_id = $2)
     GROUP BY s.id, co.id, p.method, p.payments ORDER BY s.created_at DESC LIMIT 200`,
    [canReadAll, req.user.id],
  );
  res.json({ data: rows });
}

async function selectSaleDetail(reference, user, canReadAll) {
  const { rows } = await pool.query(
    `SELECT s.id, s.order_number, s.sale_type, s.status AS payment_status,
            s.total::float8 AS total, s.created_at, s.customer_id,
            co.status AS delivery_status, co.delivery_address_id,
            co.delivery_fee::float8 AS delivery_fee,
            p.method AS payment_method, p.payments
     FROM sales s
     LEFT JOIN customer_orders co ON co.sale_id = s.id
     LEFT JOIN LATERAL (
        SELECT string_agg(method, ', ' ORDER BY created_at) AS method,
               jsonb_agg(jsonb_build_object('method', method, 'amount', amount::float8, 'status', status)
                 ORDER BY created_at) AS payments
        FROM payments WHERE sale_id = s.id
     ) p ON true
     WHERE (s.id::text = $1 OR s.order_number = $1)
       AND ($2::boolean OR s.customer_id = $3)`,
    [reference, canReadAll, user.id],
  );
  if (!rows[0]) throw httpError(404, "Venta o pedido no encontrado.");
  const { rows: items } = await pool.query(
    `SELECT si.product_id AS "productId", p.name AS nombre, si.quantity,
            si.unit_price::float8 AS precio, si.subtotal::float8 AS subtotal
     FROM sale_items si JOIN products p ON p.id = si.product_id WHERE si.sale_id = $1`,
    [rows[0].id],
  );
  return { ...rows[0], items };
}

export async function getOrder(req, res) {
  const canReadAll = req.user.permissions.includes("*") || req.user.permissions.includes("orders:read:all");
  const order = await selectSaleDetail(req.validated.reference, req.user, canReadAll);
  if (!order.delivery_status) throw httpError(404, "Pedido no encontrado.");
  res.json({ data: order });
}

export async function listSales(req, res) {
  const canReadAll = req.user.permissions.includes("*")
    || req.user.permissions.includes("sales:read")
    || req.user.permissions.includes("orders:read:all");
  const { rows } = await pool.query(
    `SELECT id, order_number, sale_type, status, total::float8 AS total,
            created_at, customer_id, employee_id
     FROM sales WHERE ($1::boolean OR customer_id = $2)
     ORDER BY created_at DESC LIMIT 200`,
    [canReadAll, req.user.id],
  );
  res.json({ data: rows });
}

export async function getSale(req, res) {
  const canReadAll = req.user.permissions.includes("*")
    || req.user.permissions.includes("sales:read")
    || req.user.permissions.includes("orders:read:all");
  res.json({ data: await selectSaleDetail(req.validated.reference, req.user, canReadAll) });
}

export async function updateOrderStatus(req, res) {
  const { saleId, status } = req.validated;
  const result = await inTransaction(async (client) => {
    const { rows: orderRows } = await client.query(
      `SELECT co.sale_id, co.status, s.status AS sale_status
       FROM customer_orders co JOIN sales s ON s.id = co.sale_id
       WHERE co.sale_id = $1 FOR UPDATE OF co, s`,
      [saleId],
    );
    const order = orderRows[0];
    if (!order) throw httpError(404, "Pedido no encontrado.");
    const transitions = {
      pending: ["preparing", "cancelled"],
      preparing: ["ready", "cancelled"],
      ready: ["shipped", "delivered", "cancelled"],
      shipped: ["delivered"],
      delivered: [],
      cancelled: [],
    };
    if (!transitions[order.status].includes(status)) {
      throw httpError(409, `No se puede cambiar un pedido de ${order.status} a ${status}.`);
    }
    if (status !== "cancelled" && order.sale_status !== "paid") {
      throw httpError(409, "El pedido solo puede prepararse después de confirmar el pago.");
    }
    if (status === "cancelled") {
      if (order.sale_status !== "pending_payment") {
        throw httpError(409, "No se puede cancelar un pedido cuyo pago ya fue confirmado.");
      }
      await cancelPendingSale(client, saleId, req.user.id);
    }
    const { rows } = await client.query(
      `UPDATE customer_orders SET status = $1::varchar,
         delivery_at = CASE WHEN $1::varchar = 'delivered' THEN now() ELSE delivery_at END,
         updated_at = now()
       WHERE sale_id = $2 RETURNING sale_id, status`,
      [status, saleId],
    );
    return rows[0];
  });
  res.json({ data: result });
}

export async function listPayments(_req, res) {
  const { rows } = await pool.query(
    `SELECT p.id, p.sale_id, s.order_number, p.method, p.amount::float8 AS amount,
            p.status, p.external_reference, p.created_at
     FROM payments p JOIN sales s ON s.id = p.sale_id
     ORDER BY p.created_at DESC LIMIT 200`,
  );
  res.json({ data: rows });
}

export async function getPayment(req, res) {
  const canReadAll = req.user.permissions.includes("*") || req.user.permissions.includes("payments:read");
  const { rows } = await pool.query(
    `SELECT p.id, p.sale_id, s.order_number, p.method, p.amount::float8 AS amount,
            p.status, p.external_reference, p.created_at
     FROM payments p JOIN sales s ON s.id = p.sale_id
     WHERE p.sale_id = $1 AND ($2::boolean OR s.customer_id = $3)
     ORDER BY p.created_at DESC`,
    [req.validated.saleId, canReadAll, req.user.id],
  );
  if (!rows.length) throw httpError(404, "Pago no encontrado.");
  res.json({ data: rows });
}

export async function confirmPayment(req, res) {
  const { saleId, amount, externalReference } = req.validated;
  const payment = await inTransaction(async (client) => {
    const { rows: sales } = await client.query(
      "SELECT id, status, total FROM sales WHERE id = $1 FOR UPDATE",
      [saleId],
    );
    if (!sales[0]) throw httpError(404, "Venta no encontrada.");
    if (sales[0].status !== "pending_payment") throw httpError(409, "La venta no está pendiente de pago.");
    if (Math.round(Number(sales[0].total) * 100) !== Math.round(amount * 100)) {
      throw httpError(409, "El monto confirmado no coincide con el total de la venta.");
    }
    const { rows: payments } = await client.query(
      `SELECT id, amount FROM payments
       WHERE sale_id = $1 AND status = 'pending'
       ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
      [saleId],
    );
    if (!payments[0]) throw httpError(409, "No hay un pago pendiente para esta venta.");
    if (Math.round(Number(payments[0].amount) * 100) !== Math.round(amount * 100)) {
      throw httpError(409, "El monto confirmado no coincide con el pago pendiente.");
    }
    const { rows } = await client.query(
      `UPDATE payments SET status = 'paid', external_reference = $1
       WHERE id = $2 RETURNING id, sale_id, amount::float8 AS amount, status, external_reference`,
      [externalReference, payments[0].id],
    );
    await client.query("UPDATE sales SET status = 'paid', updated_at = now() WHERE id = $1", [saleId]);
    return rows[0];
  });
  res.json({ data: payment });
}

export async function failPayment(req, res) {
  const { saleId, reason } = req.validated;
  const result = await inTransaction(async (client) => {
    const { rows: sales } = await client.query(
      "SELECT id, status FROM sales WHERE id = $1 FOR UPDATE",
      [saleId],
    );
    if (!sales[0]) throw httpError(404, "Venta no encontrada.");
    if (sales[0].status !== "pending_payment") throw httpError(409, "La venta no está pendiente de pago.");
    const { rows: pendingPayments } = await client.query(
      `SELECT id FROM payments WHERE sale_id = $1 AND status = 'pending'
       ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
      [saleId],
    );
    if (!pendingPayments[0]) throw httpError(409, "No hay un pago pendiente para esta venta.");
    const { rows: payments } = await client.query(
      `UPDATE payments SET status = 'failed', failure_reason = $1
       WHERE id = $2 RETURNING id, sale_id, status, failure_reason`,
      [reason, pendingPayments[0].id],
    );
    await cancelPendingSale(client, saleId, req.user.id);
    return payments[0];
  });
  res.json({ data: result });
}

export async function listInvoices(_req, res) {
  const { rows } = await pool.query(
    `SELECT i.id, i.sale_id, s.order_number, i.prefix, i.invoice_number,
            i.cufe, i.status, i.issued_at, i.validated_at
     FROM electronic_invoices i JOIN sales s ON s.id = i.sale_id
     ORDER BY i.issued_at DESC NULLS LAST LIMIT 200`,
  );
  res.json({ data: rows });
}

export async function getInvoice(req, res) {
  const canReadAll = req.user.permissions.includes("*") || req.user.permissions.includes("invoices:read");
  const { rows } = await pool.query(
    `SELECT i.id, i.sale_id, s.order_number, i.prefix, i.invoice_number,
            i.cufe, i.status, i.issued_at, i.validated_at
     FROM electronic_invoices i JOIN sales s ON s.id = i.sale_id
     WHERE i.sale_id = $1 AND ($2::boolean OR s.customer_id = $3)`,
    [req.validated.saleId, canReadAll, req.user.id],
  );
  if (!rows[0]) throw httpError(404, "Factura no encontrada.");
  res.json({ data: rows[0] });
}

export async function updateInvoice(req, res) {
  const { saleId, status, prefix, invoiceNumber, cufe } = req.validated;
  const invoice = await inTransaction(async (client) => {
    const { rows: sales } = await client.query(
      `SELECT s.status AS sale_status, i.status AS invoice_status, i.prefix, i.invoice_number, i.cufe
       FROM sales s JOIN electronic_invoices i ON i.sale_id = s.id
       WHERE s.id = $1 FOR UPDATE OF s, i`,
      [saleId],
    );
    const current = sales[0];
    if (!current) throw httpError(404, "Factura no encontrada.");
    const transitions = {
      requested: ["issued", "rejected", "cancelled"],
      issued: ["validated", "rejected", "cancelled"],
      validated: [],
      rejected: [],
      cancelled: [],
    };
    if (!transitions[current.invoice_status].includes(status)) {
      throw httpError(409, `No se puede cambiar la factura de ${current.invoice_status} a ${status}.`);
    }
    if (["issued", "validated"].includes(status) && current.sale_status !== "paid") {
      throw httpError(409, "Solo se puede emitir la factura de una venta pagada.");
    }
    const { rows } = await client.query(
      `UPDATE electronic_invoices SET status = $1::varchar, prefix = COALESCE($2, prefix),
         invoice_number = COALESCE($3, invoice_number), cufe = COALESCE($4, cufe),
         issued_at = CASE WHEN $1::varchar = 'issued' THEN now() ELSE issued_at END,
         validated_at = CASE WHEN $1::varchar = 'validated' THEN now() ELSE validated_at END
       WHERE sale_id = $5
       RETURNING id, sale_id, prefix, invoice_number, cufe, status, issued_at, validated_at`,
      [status, prefix, invoiceNumber, cufe, saleId],
    );
    return rows[0];
  });
  res.json({ data: invoice });
}

export async function salesReport(req, res) {
  const { from, to } = req.validated;
  const { rows } = await pool.query(
    `SELECT date_trunc('day', created_at)::date AS fecha,
            count(*)::int AS cantidad_ventas,
            COALESCE(sum(total), 0)::float8 AS total
     FROM sales
     WHERE status = 'paid'
       AND ($1::date IS NULL OR created_at >= $1::date)
       AND ($2::date IS NULL OR created_at < $2::date + interval '1 day')
     GROUP BY date_trunc('day', created_at)::date
     ORDER BY fecha DESC`,
    [from, to],
  );
  res.json({ data: rows });
}
