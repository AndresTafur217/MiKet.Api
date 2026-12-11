# Contexto y guía de MiKet API

## Propósito del sistema

MiKet es un proyecto formativo para digitalizar la administración de un minimercado. El sistema se divide en tres aplicaciones:

1. **MiKetStore:** tienda virtual para que los clientes consulten productos, gestionen favoritos y carrito, creen pedidos y revisen sus compras.
2. **MiKetStoreAdmin:** interfaz operativa para el personal, con funciones de administración y punto de venta (POS).
3. **MiKet API:** servicio central que autentica usuarios, aplica permisos, valida las operaciones y persiste la información en PostgreSQL.

Esta API implementa los flujos principales de catálogo, cuentas, pedidos, ventas, pagos registrados, facturación, proveedores e inventario. Los precios y totales se calculan en el servidor; las existencias se actualizan en transacciones para evitar ventas concurrentes por encima del stock disponible.

## Estado y límites de integración

- Los catálogos y flujos operativos de los frontends todavía usan datos de demostración en `localStorage`; inicio de sesión, registro y recuperación de contraseña se comunican con la API.
- El registro público envía un código de verificación por SMTP y crea únicamente cuentas cliente. La recuperación de contraseña también usa un código SMTP para cualquier rol activo. Debes configurar `SMTP_*` en `.env` con una clave de aplicación del proveedor de correo, no la contraseña normal de tu cuenta.
- La API protege la creación de cuentas de empleados con `users:manage`. El panel administrativo consulta esos usuarios y roles desde la API y usa `POST /api/v1/users` para altas, además de `PATCH /api/v1/users/:id` para cambios. Los datos locales permanecen como respaldo visual, pero las altas y cambios reales se persisten en PostgreSQL.
- La confirmación de pago disponible es una **conciliación manual para pruebas/operación**. No hay pasarela ni notificación firmada de un proveedor conectada.
- La factura conserva solicitud y metadatos de emisión. La API **no genera XML/PDF ni transmite o valida facturas ante la DIAN**; para eso se debe integrar un proveedor autorizado.
- El modelo es genérico para productos de tienda. La maqueta y el catálogo de muestra pueden contener artículos que no representan el inventario real de un minimercado.
- La disponibilidad pública descuenta del stock las cantidades registradas en lotes vencidos. Los lotes recibidos se consumen por vencimiento más próximo (FEFO).
- Los roles y permisos se almacenan en PostgreSQL y se consultan en cada petición autenticada; no se confía en un rol enviado por el cliente.
- `npm run db:setup` carga de forma repetible las categorías, productos y operaciones de demostración existentes en MiKetStoreAdmin. Las cuentas nuevas usan datos personales sintéticos y hashes de contraseña no autenticables; si ya existe una cuenta con un correo `.test` reservado, la semilla la deja intacta. Si encuentra los mismos nombres de categoría, SKU, roles o IDs reservados, actualiza esos registros con los valores de demostración; ejecútalo solo en desarrollo/demo, nunca sobre datos reales de producción.

## Estructura del backend

- `index.js`: carga variables de entorno, abre el servidor y cierra conexiones al recibir señales de apagado.
- `src/app.js`: configura Express, CORS, límite JSON, estado del servicio y montaje del prefijo `/api/v1`.
- `src/routes/`: catálogo legible de endpoints con autenticación, permisos, validación y controlador.
- `src/controllers/`: lógica de aplicación y consultas PostgreSQL.
- `src/validators/`: normaliza y valida cuerpos, parámetros y filtros antes de ejecutar controladores.
- `src/middleware/auth.js`: verifica JWT, cuenta activa y permisos actuales desde la base de datos.
- `src/middleware/validate-request.js`: ejecuta el validador de la ruta y deja el resultado normalizado en `req.validated`.
- `src/db/schema.sql`: tablas, relaciones, restricciones, índices, migraciones y sentencias SQL de roles, categorías, catálogo y operaciones de demostración.
- `src/db/setup.js`: lee y ejecuta `schema.sql` usando `DATABASE_URL`; no importa fixtures ni módulos de sembrado.
- `src/lib/transaction.js`: ejecuta operaciones relacionadas dentro de una transacción PostgreSQL.
- `src/lib/errors.js`: errores HTTP, captura de promesas y respuestas JSON uniformes.
- `test/`: pruebas automatizadas de arranque y validaciones.

## Instalación y configuración

Requisitos: Node.js y PostgreSQL disponibles en el entorno de desarrollo.

1. Desde `backend/MiKet.Api`, instala dependencias con `npm install`.
2. Crea una base PostgreSQL vacía (por ejemplo, `miket`) y copia `.env.example` a `.env`.
3. Configura `DATABASE_URL`, cambia `JWT_SECRET` por un secreto aleatorio privado de al menos 32 caracteres y ajusta `CORS_ORIGINS` a los orígenes reales de los frontends.
4. Define `DELIVERY_FEE_COP` como entero no negativo. Se cobra en pedidos virtuales solo cuando se envía una dirección.
5. Configura el SMTP del proveedor de correo en `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` y `SMTP_FROM`. Si tu proveedor exige una clave de aplicación, crea una desde la configuración de seguridad de esa cuenta y úsala como `SMTP_PASS`; no uses la contraseña normal ni la incluyas en el código.
6. Ejecuta `npm run db:setup` solo contra la base de desarrollo/demo para crear/actualizar tablas y cargar las semillas del catálogo y operaciones de demostración.
7. Ejecuta `npm run dev` en desarrollo o `npm start` para iniciar el servidor.
8. Comprueba `GET /health` y `GET /health/ready`; la segunda ruta confirma la conexión con PostgreSQL.
9. Ejecuta `npm test` para las pruebas automatizadas.

No publiques `.env`, credenciales ni tokens. Para crear el primer usuario administrativo, registra primero una cuenta y asigna su rol desde una sesión segura de PostgreSQL:

```sql
UPDATE users
SET role_id = (SELECT id FROM roles WHERE name = 'administrador')
WHERE email = 'correo-del-administrador';
```

## Convenciones de la API

- Todas las rutas de negocio comienzan con `/api/v1`; las rutas de estado son `/health` y `/health/ready`.
- Las rutas protegidas requieren `Authorization: Bearer <token>`. El token se obtiene al registrarse o iniciar sesión.
- Los cuerpos se envían como JSON. Las respuestas normales usan `{ "data": ... }`; listados usan `{ "data": [...] }`. El catálogo paginado añade `pagination`.
- Los errores se devuelven como `{ "error": "..." }`. Códigos habituales: `400` entrada inválida, `401` sesión ausente/no válida, `403` permiso insuficiente, `404` recurso inexistente, `409` conflicto de estado/stock/datos y `500` error interno.
- Los endpoints `DELETE` documentados con `204` no retornan cuerpo.
- IDs de productos y categorías son enteros positivos; IDs de usuario, pedido, compra, pago, factura, proveedor y línea de compra son UUID.

## Roles y autorización

| Rol inicial | Capacidades principales |
| --- | --- |
| `cliente` | Catálogo, carrito y favoritos propios, pedidos y perfil/direcciones propios. |
| `operador` | POS, consulta de ventas y pedidos del negocio, gestión logística y lectura de inventario. |
| `colaborador` | POS, lectura de inventario y pedidos del negocio. |
| `supervisor` | Operación de ventas/pedidos e inventario, lectura de pagos/facturas/informes y creación de cuentas operativas. No puede crear administradores, gerentes ni otros supervisores. |
| `auxiliar_bodega` | Inventario, compras/recepción, lectura y gestión logística de pedidos. |
| `gerente`, `administrador` | Permiso `*`, acceso a todas las capacidades. |

El permiso se requiere además de la sesión cuando así se indica. En los endpoints de pedidos, ventas, pagos y facturas, un cliente solo puede consultar recursos propios; el personal con permiso de lectura ve los del negocio.

## Endpoints: autenticación y clientes

| Método y ruta | Acceso | Entrada y validaciones / resultado |
| --- | --- | --- |
| `POST /api/v1/auth/register` | Público | `firstName`, `lastName`, `email`, `password`; teléfono opcional. Envía código de verificación y responde `202`. El rol público siempre es `cliente`; cualquier rol enviado por el frontend se ignora. Código de un solo uso, 10 minutos, máximo cinco intentos, 60 segundos entre reenvíos y límite de solicitudes por IP. |
| `POST /api/v1/auth/register/confirm` | Público | `{ "email": "persona@example.com", "code": "004281" }`. Verifica el código, crea la cuenta `cliente` activa y devuelve token/usuario. |
| `POST /api/v1/auth/login` | Público | `email`, `password`. Es universal para todos los roles activos; el frontend decide si permite entrar al panel o a la tienda. |
| `POST /api/v1/auth/password-reset/request` | Público | `{ "email": "persona@example.com" }`. Envía un código de seis dígitos a una cuenta activa, sin importar su rol. Responde `202` con el mismo mensaje aunque el correo no exista; cada código dura 10 minutos, hay una espera de 60 segundos entre envíos y se limita a 10 solicitudes por IP cada 15 minutos. |
| `POST /api/v1/auth/password-reset/confirm` | Público | `{ "email": "persona@example.com", "code": "004281", "newPassword": "NuevaClave123" }`. El código es de un solo uso, expira a los 10 minutos y permite máximo cinco intentos. Devuelve error genérico si el código no es válido/expiró. Cambiar la contraseña revoca los JWT existentes. |
| `GET /api/v1/auth/me` | Sesión | Devuelve usuario y rol actuales. |
| `GET /api/v1/categories` | Público | Categorías activas. |
| `POST /api/v1/categories` | `catalog:manage` | `name` obligatorio (máx. 100), `description` opcional (máx. 500). |
| `PATCH /api/v1/categories/:id` | `catalog:manage` | ID entero positivo y los campos de categoría anteriores. |
| `GET /api/v1/products` | Público | Filtros opcionales `q`, `category`, `minPrice`, `maxPrice`, `available`, `sort`, `page`, `limit`. Orden: `name`, `price_asc`, `price_desc`, `newest`; límite máximo 100. Valida rango de precios y tipos. |
| `GET /api/v1/products/:id` | Público | Detalle de producto activo; ID entero positivo. |
| `POST /api/v1/products` | `catalog:manage` | `name`, `price`; acepta `description`, `stock`, `categoryId`, `supplierId`, `sku`, `imageUrl`. Valida longitudes, precio no negativo, stock entero, URL HTTP(S) y UUID de proveedor. El stock inicial crea movimiento. |
| `PATCH /api/v1/products/:id` | `catalog:manage` | Reemplaza campos editables del producto; no modifica stock. |
| `DELETE /api/v1/products/:id` | `catalog:manage` | Desactiva el producto sin borrar historial; responde `204`. |
| `GET /api/v1/favorites` | Sesión + `favorites:manage` | Favoritos propios y disponibilidad actual. |
| `PUT /api/v1/favorites/:productId` | Sesión + `favorites:manage` | Agrega producto activo. Operación repetible sin duplicar; ID positivo. |
| `DELETE /api/v1/favorites/:productId` | Sesión + `favorites:manage` | Elimina favorito propio; responde `204`. |
| `PATCH /api/v1/me/profile` | Sesión | Actualiza nombre, apellidos y teléfono propios. |
| `GET /api/v1/me/addresses` | Sesión | Lista direcciones propias. |
| `POST /api/v1/me/addresses` | Sesión | `city` y `streetNumber` obligatorios; localidad, barrio, tipo/número de vivienda, complemento y `isDefault` opcionales. |
| `PATCH /api/v1/me/addresses/:id/default` | Sesión | UUID de dirección e `isDefault` booleano; solo opera sobre una dirección propia. |
| `DELETE /api/v1/me/addresses/:id` | Sesión | Elimina dirección propia; responde `204`. |
| `GET /api/v1/users` | `users:read` o `users:manage` | Lista cuentas sin exponer hashes de contraseña. |
| `GET /api/v1/roles` | `users:read` o `users:manage` | Lista roles disponibles para asignación. |
| `POST /api/v1/roles` | `users:manage` | `name`, lista `permissions` reconocida y `salary` no negativo. El permiso `*` solo está permitido para gerente o administrador. |
| `PATCH /api/v1/roles/:name` | `users:manage` | Reemplaza nombre, permisos y salario; los roles iniciales no se pueden renombrar. |
| `DELETE /api/v1/roles/:name` | `users:manage` | Elimina únicamente roles no iniciales ni asignados a usuarios; responde `204`. |
| `POST /api/v1/users` | `users:create` o `users:manage` | Crea una cuenta con nombre, apellidos, correo, contraseña y rol existente. El supervisor solo puede crear roles operativos; administrador y gerente conservan acceso total. |
| `PATCH /api/v1/users/:id` | `users:update` o `users:manage` | UUID de usuario, rol existente y estado `active`/`inactive`; actualiza opcionalmente nombre, apellidos, correo, teléfono y datos documentales; no permite desactivar la cuenta propia. |
| `GET /api/v1/addresses` | `users:manage` | Lista direcciones administrativas e incluye el ID y nombre del propietario. |
| `GET /api/v1/users/:userId/addresses` | `users:manage` | Lista las direcciones de un usuario existente; `userId` debe ser UUID. |
| `POST /api/v1/users/:userId/addresses` | `users:manage` | Crea dirección para cualquier usuario existente; requiere `city` y `streetNumber`, acepta los mismos datos opcionales de `/me/addresses`. |
| `PATCH /api/v1/addresses/:id` | `users:manage` | Edita los campos de dirección y permite asignarla a otro usuario con `userId`; al marcarla predeterminada, desmarca las demás del usuario dentro de una transacción. |
| `DELETE /api/v1/addresses/:id` | `users:manage` | Elimina cualquier dirección; responde `204`. |

## Endpoints: carrito, pedidos, POS y pagos

| Método y ruta | Acceso | Entrada y validaciones / resultado |
| --- | --- | --- |
| `GET /api/v1/cart` | Sesión + `cart:manage` | Carrito persistente propio, disponibilidad recalculada y total de productos disponibles. |
| `PUT /api/v1/cart/items/:productId` | Sesión + `cart:manage` | `quantity` entero positivo. Verifica producto activo y stock vendible; reemplaza la cantidad de esa línea. |
| `DELETE /api/v1/cart/items/:productId` | Sesión + `cart:manage` | Elimina una línea propia; responde `204`. |
| `DELETE /api/v1/cart` | Sesión + `cart:manage` | Vacía carrito propio; responde `204`. |
| `POST /api/v1/orders` | Sesión + `orders:create` | Pedido virtual con `paymentMethod` (`Tarjeta`, `Tarjeta débito o crédito`, `PSE`, `Transferencia`, `Transferencia bancaria` o `Consignación bancaria`), `items: [{productId, quantity}]` opcional, `addressId` UUID opcional e `invoiceRequested` booleano opcional. Si no se envían `items`, usa el carrito persistente. Efectivo no está permitido en línea. |
| `GET /api/v1/orders` | Sesión | Cliente: pedidos propios; `orders:read:all`: pedidos del negocio. |
| `GET /api/v1/orders/:id` | Propietario o `orders:read:all` | UUID interno o número `MK-AAAAMMDD-secuencia`; devuelve detalle del pedido. |
| `PATCH /api/v1/orders/:saleId/status` | `orders:manage` | UUID y estado `preparing`, `ready`, `shipped`, `delivered` o `cancelled`; valida transiciones. Solo pedidos pagados se preparan. Solo se cancela antes de confirmar pago. |
| `POST /api/v1/sales/pos` | `sales:create_pos` | `items: [{productId, quantity}]`, `paymentMethod` para un solo medio o `payments: [{method, amount}]` para hasta cuatro medios distintos, `paymentStatus` (`paid` o `pending_payment`), `customerId` UUID opcional, `addressId` UUID opcional solo con cliente registrado e `invoiceRequested` booleano opcional. Los montos deben sumar exactamente el total calculado por el servidor. |
| `GET /api/v1/sales` | Sesión | Devuelve ventas propias o del negocio para `sales:read`/`orders:read:all`. |
| `GET /api/v1/sales/:id` | Propietario o permiso de lectura | UUID o número de venta `MK-...`. |
| `GET /api/v1/payments` | `payments:read` | Hasta 200 movimientos recientes. |
| `GET /api/v1/payments/:saleId` | Cliente propietario o `payments:read` | UUID de venta; lista sus pagos. |
| `POST /api/v1/payments/:saleId/confirm` | `payments:manage` | Confirma manualmente monto exacto y referencia externa opcional. Marca venta pagada. No sustituye una pasarela ni un callback autenticado. |
| `POST /api/v1/payments/:saleId/fail` | `payments:manage` | Motivo opcional. Marca pago fallido, cancela pedido pendiente y restaura existencias/lotes reservados. |

Para pedidos en línea el servidor obtiene precios del catálogo, reserva stock en una transacción, calcula el total y los gastos de entrega configurados. El pedido comienza `pending_payment` y el pago `pending`; no se debe preparar hasta que una conciliación marque el pago como realizado. El POS se registra pagado porque el operador confirma el cobro en el punto de venta. No se almacenan datos de tarjetas.

## Endpoints: facturas, informes e inventario

| Método y ruta | Acceso | Entrada y validaciones / resultado |
| --- | --- | --- |
| `GET /api/v1/invoices` | `invoices:read` | Hasta 200 facturas recientes. |
| `GET /api/v1/invoices/:saleId` | Cliente propietario o `invoices:read` | UUID de venta. |
| `PATCH /api/v1/invoices/:saleId` | `invoices:manage` | Estado `issued`, `validated`, `rejected` o `cancelled`; emitir requiere prefijo y número, validar requiere además CUFE. Emisión/validación solo para ventas pagadas. Solo cambia metadatos locales. |
| `GET /api/v1/reports/sales?from=YYYY-MM-DD&to=YYYY-MM-DD` | `reports:read` | Fechas ISO reales opcionales; rango inclusivo. Agrupa ventas pagadas por día. |
| `GET /api/v1/inventory` | `inventory:read` | Existencias, stock vencido/vendible, mínimo y alerta de bajo stock. |
| `GET /api/v1/inventory/movements` | `inventory:read` | 200 movimientos más recientes. |
| `GET /api/v1/inventory/lots?includeExpired=false&expiringInDays=30` | `inventory:read` | Lotes con saldo y vencimiento; valida booleano y rango de días (0–3650). |
| `POST /api/v1/inventory/adjustments` | `inventory:manage` | `productId`, `quantity` entero distinto de cero dentro del rango de PostgreSQL y `reason`; impide stock negativo/desbordamientos y registra movimiento. |
| `PATCH /api/v1/inventory/products/:id/stock-minimum` | `inventory:manage` | ID de producto y `minimum` entero no negativo. |
| `GET /api/v1/inventory/suppliers` | `inventory:read` | Lista proveedores. |
| `POST /api/v1/inventory/suppliers` | `inventory:manage` | Nombre obligatorio; NIT, correo y teléfono opcionales. |
| `PATCH /api/v1/inventory/suppliers/:id` | `inventory:manage` | UUID, datos del proveedor y estado `active`/`inactive`. |
| `GET /api/v1/inventory/purchase-orders` | `inventory:read` | Lista hasta 200 órdenes de compra y estado. |
| `GET /api/v1/inventory/purchase-orders/:id` | `inventory:read` | UUID; detalle por línea, proveedor, costo, cantidad y cantidad recibida. |
| `POST /api/v1/inventory/purchase-orders` | `inventory:manage` | `items` de 1–100 elementos: `{supplierId, productId, quantity, unitCost}`. Valida UUID, IDs positivos, cantidades enteras, costos no negativos y evita repetir el mismo producto para el mismo proveedor. Un producto puede aparecer con proveedores diferentes. |
| `PATCH /api/v1/inventory/purchase-orders/:id/payment` | `inventory:manage` | Concilia manualmente el pago de una orden pendiente con `{ "status": "paid" }`. |
| `POST /api/v1/inventory/purchase-orders/:id/receive` | `inventory:manage` | Opcionalmente `items: [{purchaseOrderItemId, quantity, expiryDate}]` para recepción parcial; omitir `items` recibe todo lo pendiente. Las líneas usan UUID para distinguir productos repetidos entre proveedores. Actualiza stock, lotes y movimientos. |
| `POST /api/v1/inventory/audits` | `inventory:manage` | `counts` de 1–1000 elementos `{productId, stock}` únicos; conteos enteros no negativos. Registra diferencias y ajusta existencias/lotes. |

## Prueba guiada con Thunder Client

Configura una variable `baseUrl` como `http://localhost:3000` (o el puerto elegido) y envía cuerpos con `Content-Type: application/json`. En las solicitudes protegidas selecciona **Auth > Bearer** y usa el token devuelto por `register` o `login`; no copies tokens reales a archivos compartidos.

1. **Verifica la API y crea el primer cliente.**
   - `GET {{baseUrl}}/health` debe devolver estado saludable.
   - `POST {{baseUrl}}/api/v1/auth/register`:

     ```json
     {
       "firstName": "Ana",
       "lastName": "Cliente",
       "email": "ana@example.test",
       "password": "Cambiar123!",
       "phone": "3001234567"
     }
     ```

   - La respuesta `202` confirma que, si el correo está disponible, se envió un código de seis dígitos. Confírmalo con `POST {{baseUrl}}/api/v1/auth/register/confirm`:

     ```json
     {
       "email": "ana@example.test",
       "code": "004281"
     }
     ```

   - Guarda el `token` y `user.id` de la respuesta de confirmación. El registro público siempre asigna el rol `cliente`; no acepta roles privilegiados.

2. **Habilita una cuenta administrativa de forma segura.**
   - Para desarrollo, eleva únicamente tu propio usuario mediante una sesión local autenticada a PostgreSQL; nunca publiques la cadena de conexión. Ejemplo:

     ```sql
     UPDATE users
     SET role_id = (SELECT id FROM roles WHERE name = 'administrador')
     WHERE email = 'ana@example.test';
     ```

   - Inicia sesión otra vez con `POST {{baseUrl}}/api/v1/auth/login` y las mismas credenciales. Usa el nuevo token; las rutas administrativas requieren el permiso correspondiente.

3. **Prepara catálogo e inventario.**
   - `GET {{baseUrl}}/api/v1/categories` y toma un `id` existente, o crea una categoría con `POST /api/v1/categories` usando `{"name":"Abarrotes","description":"Productos de despensa"}`.
   - Crea proveedor con `POST /api/v1/inventory/suppliers`, por ejemplo `{"name":"Distribuciones Central","taxId":"900123456","email":"ventas@example.test","phone":"6015551234","categoryIds":[1]}`; usa IDs de categoría reales.
   - Crea producto con `POST /api/v1/products`, por ejemplo `{"name":"Arroz 1 kg","price":4500,"stock":10,"categoryId":1,"sku":"ARR-001"}`. Guarda el `id` numérico del producto.
   - Para probar recepción y lotes en lugar de stock inicial, crea el producto con `stock: 0`, crea una orden con `POST /api/v1/inventory/purchase-orders` y un elemento `{"supplierId":"UUID-PROVEEDOR","productId":1,"quantity":10,"unitCost":3000}`; luego usa el UUID de línea devuelto en `POST /api/v1/inventory/purchase-orders/:id/receive` con `{"items":[{"purchaseOrderItemId":"UUID-LINEA","quantity":10,"expiryDate":"2027-12-31"}]}`. Sustituye todos los IDs de ejemplo por valores reales.

4. **Prueba la compra virtual y la conciliación manual.**
   - Con un token cliente, `POST {{baseUrl}}/api/v1/orders`:

     ```json
     {
       "items": [{ "productId": 1, "quantity": 1 }],
       "paymentMethod": "PSE",
       "invoiceRequested": true
     }
     ```

   - Guarda `data.saleId` y `data.total` de la respuesta. El stock se reserva al crear el pedido, que queda `pending_payment`.
   - Con token que tenga `payments:manage`, llama `POST /api/v1/payments/:saleId/confirm`:

     ```json
     {
       "amount": 4500,
       "externalReference": "PRUEBA-THUNDER-001"
     }
     ```

     El monto debe coincidir exactamente con `data.total`; si se usa domicilio, incluye el cobro configurado en `DELIVERY_FEE_COP`.
   - Con `orders:manage`, avanza el pedido mediante `PATCH /api/v1/orders/:saleId/status` y estados `preparing`, `ready`, `shipped` o `delivered`, respetando el orden de transición. Para probar reversión, crea otra orden y usa `POST /api/v1/payments/:saleId/fail`; no confirmes el pago antes.

5. **Prueba el POS e inventario.**
   - Con `sales:create_pos`, envía `POST /api/v1/sales/pos` con `{"items":[{"productId":1,"quantity":1}],"payments":[{"method":"Efectivo","amount":2000},{"method":"Tarjeta débito o crédito","amount":2500}]}`. Ajusta la suma al precio actual del producto. La venta POS queda pagada y descuenta existencias.
   - Consulta `GET /api/v1/inventory`, `GET /api/v1/inventory/movements`, `GET /api/v1/sales` y `GET /api/v1/invoices` con roles/permisos adecuados.

El API responde normalmente con `{ "data": ... }`; autenticación responde `{ "token": ..., "user": ... }`, y los errores con `{ "error": "..." }`. Un `400` indica entrada no válida, `401` sesión ausente/no válida, `403` permiso insuficiente, `404` recurso inexistente y `409` conflicto de estado, pago o existencias. Los `DELETE` exitosos responden `204` sin contenido.

## Flujo de datos resumido

1. El cliente se registra e inicia sesión; la API devuelve un JWT. En peticiones protegidas se verifica el usuario activo y se vuelven a consultar sus permisos.
2. El catálogo público lista solo productos activos. El cliente administra su carrito autenticado; el stock y el precio se vuelven a comprobar al guardar y al comprar.
3. En checkout se crea venta, líneas, pago y pedido en una transacción; se descuentan existencias y se consumen primero lotes próximos a vencer. Si se solicita factura, inicia en `requested`.
4. Al conciliarse el pago, se marca pagada y puede comenzar la preparación. El fallo del pago cancela el pedido y revierte las existencias. Los estados de entrega siguen transiciones permitidas.
5. En POS, la operación registra comprador opcional, venta, pago, inventario y factura solicitada en un mismo flujo transaccional.
6. En compras a proveedores se guarda el proveedor por línea; cada recepción parcial incrementa stock, crea un lote y registra un movimiento. Las auditorías comparan conteo físico con stock de sistema.

## Resumen de módulos y cambios de esta iteración

- Se separaron routers, controladores y validadores por dominio. Los routers muestran método, ruta, permisos y validación antes del controlador.
- Se añadieron carrito persistente, checkout desde carrito o líneas explícitas, pagos, metadatos de facturación e informe diario.
- Se ampliaron inventario y compras con lotes/vencimientos, recepción parcial por línea, proveedor por producto de compra, auditorías y reconciliación de stock vendible.
- Se añadieron transacciones para checkout, POS, recepción, ajustes y auditoría; control de permisos por rol y pruebas de los validadores.
- Se completó la administración de direcciones: consulta global y por usuario, alta, edición/asignación y borrado. Las direcciones predeterminadas se serializan bloqueando el usuario para mantener el índice único incluso ante solicitudes concurrentes.
- Se normalizan UUID a minúsculas antes de usarlos y se limitan ajustes de stock a los rangos de enteros soportados por PostgreSQL.
- Se añadió registro de clientes con verificación SMTP antes de crear la cuenta. El código se almacena como HMAC, vence en 10 minutos y tiene límite de intentos/solicitudes; el rol es siempre `cliente`.
- Se añadió restablecimiento de contraseña para cualquier rol activo mediante código SMTP de un solo uso; se almacena el HMAC del código, se limita su vigencia e intentos y se revocan las sesiones anteriores.
- La tienda permite registrarse y autenticarse contra la API; el panel administrativo también valida el inicio de sesión contra la API y bloquea clientes. El formulario público no deja escoger rol. El administrador crea empleados desde el panel con una contraseña inicial entregada en persona; el alta se persiste mediante el endpoint protegido `POST /api/v1/users`.
- El supervisor puede consultar usuarios y crear cuentas operativas desde el panel. La API impide que cree administradores, gerentes o supervisores y el panel oculta esos roles y las funciones de administración global.
- Las semillas se sincronizaron con MiKetStoreAdmin y están escritas como SQL directamente en `src/db/schema.sql`: 19 categorías, 36 productos, cinco roles compartidos (más `gerente` y `auxiliar_bodega` requeridos por la API), dos cuentas sintéticas, una dirección y dos ventas con sus detalles, pagos y factura. El total del pedido virtual incluye el domicilio para respetar el cálculo del backend. Los SKU, roles e IDs de ventas/dirección usados por la demo son claves reservadas que se actualizan en cada ejecución.
- `categories` y `products` conservan iconos, descuentos, especificaciones, galerías de imágenes y calificaciones presentes en los fixtures.
- `src/db/schema.sql` agrega las tablas/relaciones necesarias y aplica actualizaciones compatibles al ejecutar nuevamente `npm run db:setup`.

Los cambios de código no implementan integración con servicios externos de pago o facturación. Antes de usar en producción se requiere integrar esos proveedores, asegurar notificaciones entrantes, revisar políticas de despliegue y probar migraciones/operaciones con una base PostgreSQL de desarrollo.
