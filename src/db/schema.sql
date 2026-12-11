CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE SEQUENCE IF NOT EXISTS sales_order_number_seq;

CREATE TABLE IF NOT EXISTS roles (
  id SERIAL PRIMARY KEY,
  name VARCHAR(50) NOT NULL UNIQUE,
  permissions TEXT[] NOT NULL DEFAULT '{}',
  salary NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (salary >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  first_name VARCHAR(80) NOT NULL,
  last_name VARCHAR(100) NOT NULL,
  email VARCHAR(254) NOT NULL UNIQUE,
  phone VARCHAR(30),
  document_type VARCHAR(20),
  document_number VARCHAR(40) UNIQUE,
  birth_date DATE,
  hired_at DATE,
  password_hash TEXT NOT NULL,
  role_id INTEGER NOT NULL REFERENCES roles(id),
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  token_version INTEGER NOT NULL DEFAULT 0 CHECK (token_version >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS password_reset_codes (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  code_hash CHAR(64) NOT NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  attempts SMALLINT NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5)
);

CREATE TABLE IF NOT EXISTS registration_verification_codes (
  email VARCHAR(254) PRIMARY KEY,
  first_name VARCHAR(80) NOT NULL,
  last_name VARCHAR(100) NOT NULL,
  password_hash TEXT NOT NULL,
  phone VARCHAR(30),
  code_hash CHAR(64) NOT NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  attempts SMALLINT NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5)
);

CREATE TABLE IF NOT EXISTS addresses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  city VARCHAR(100) NOT NULL,
  locality VARCHAR(100),
  neighborhood VARCHAR(100),
  street_type VARCHAR(40),
  street_number VARCHAR(40) NOT NULL,
  unit_number VARCHAR(40),
  complement VARCHAR(200),
  is_default BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

WITH ranked_defaults AS (
  SELECT id, row_number() OVER (PARTITION BY user_id ORDER BY created_at, id) AS position
  FROM addresses
  WHERE is_default = true
)
UPDATE addresses a SET is_default = false
FROM ranked_defaults r
WHERE a.id = r.id AND r.position > 1;

CREATE UNIQUE INDEX IF NOT EXISTS addresses_single_default_per_user_idx
  ON addresses(user_id) WHERE is_default = true;

CREATE TABLE IF NOT EXISTS categories (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL UNIQUE,
  description VARCHAR(500),
  icon VARCHAR(50),
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE categories ADD COLUMN IF NOT EXISTS icon VARCHAR(50);

CREATE TABLE IF NOT EXISTS suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tax_id VARCHAR(40) UNIQUE,
  name VARCHAR(160) NOT NULL,
  email VARCHAR(254),
  phone VARCHAR(30),
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS first_name VARCHAR(80);
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS last_name VARCHAR(100);

CREATE TABLE IF NOT EXISTS supplier_categories (
  supplier_id UUID NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  PRIMARY KEY (supplier_id, category_id)
);

CREATE TABLE IF NOT EXISTS products (
  id SERIAL PRIMARY KEY,
  sku VARCHAR(50) UNIQUE,
  name VARCHAR(160) NOT NULL,
  description VARCHAR(2000),
  price NUMERIC(12, 2) NOT NULL CHECK (price >= 0),
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  min_stock INTEGER NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
  image_url TEXT,
  discount_percent NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (discount_percent BETWEEN 0 AND 100),
  specifications JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(specifications) = 'array'),
  images JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(images) = 'array'),
  average_rating NUMERIC(2, 1) NOT NULL DEFAULT 0 CHECK (average_rating BETWEEN 0 AND 5),
  total_reviews INTEGER NOT NULL DEFAULT 0 CHECK (total_reviews >= 0),
  seller_name VARCHAR(160) NOT NULL DEFAULT 'MiKet Store',
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE products ADD COLUMN IF NOT EXISTS discount_percent NUMERIC(5, 2) NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN IF NOT EXISTS specifications JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE products ADD COLUMN IF NOT EXISTS images JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE products ADD COLUMN IF NOT EXISTS average_rating NUMERIC(2, 1) NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN IF NOT EXISTS total_reviews INTEGER NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN IF NOT EXISTS seller_name VARCHAR(160) NOT NULL DEFAULT 'MiKet Store';

CREATE TABLE IF NOT EXISTS favorites (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, product_id)
);

CREATE TABLE IF NOT EXISTS shopping_cart_items (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, product_id)
);

CREATE TABLE IF NOT EXISTS sales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number VARCHAR(32) NOT NULL UNIQUE DEFAULT
    ('MK-' || to_char(now(), 'YYYYMMDD') || '-' || lpad(nextval('sales_order_number_seq')::text, 6, '0')),
  customer_id UUID REFERENCES users(id) ON DELETE SET NULL,
  employee_id UUID REFERENCES users(id) ON DELETE SET NULL,
  sale_type VARCHAR(20) NOT NULL CHECK (sale_type IN ('online', 'pos')),
  status VARCHAR(30) NOT NULL CHECK (status IN ('pending_payment', 'paid', 'cancelled', 'refunded')),
  total NUMERIC(12, 2) NOT NULL CHECK (total >= 0),
  invoice_requested BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sale_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id UUID NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(12, 2) NOT NULL CHECK (unit_price >= 0),
  subtotal NUMERIC(12, 2) NOT NULL CHECK (subtotal >= 0)
);

CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id UUID NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  method VARCHAR(40) NOT NULL,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
  status VARCHAR(20) NOT NULL CHECK (status IN ('pending', 'paid', 'failed', 'refunded')),
  external_reference VARCHAR(150),
  failure_reason VARCHAR(250),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS customer_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id UUID NOT NULL UNIQUE REFERENCES sales(id) ON DELETE CASCADE,
  delivery_address_id UUID REFERENCES addresses(id) ON DELETE SET NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'preparing', 'ready', 'shipped', 'delivered', 'cancelled')),
  delivery_fee NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0),
  delivery_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS electronic_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_id UUID NOT NULL UNIQUE REFERENCES sales(id) ON DELETE CASCADE,
  prefix VARCHAR(20),
  invoice_number VARCHAR(40),
  cufe VARCHAR(150),
  status VARCHAR(30) NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested', 'issued', 'validated', 'rejected', 'cancelled')),
  issued_at TIMESTAMPTZ,
  validated_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS inventory_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id INTEGER NOT NULL REFERENCES products(id),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  reference_id UUID,
  movement_type VARCHAR(30) NOT NULL
    CHECK (movement_type IN ('sale', 'adjustment_in', 'adjustment_out', 'purchase_in', 'return_in')),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  notes VARCHAR(250),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS inventory_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'completed', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS inventory_counts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES inventory_sessions(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  lot_id UUID,
  system_stock INTEGER NOT NULL CHECK (system_stock >= 0),
  counted_stock INTEGER NOT NULL CHECK (counted_stock >= 0),
  difference INTEGER NOT NULL,
  UNIQUE (session_id, product_id)
);

CREATE TABLE IF NOT EXISTS inventory_lots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id INTEGER NOT NULL REFERENCES products(id),
  purchase_order_item_id UUID,
  lot_number VARCHAR(80) NOT NULL UNIQUE,
  expiry_date DATE,
  entered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  quantity_received INTEGER NOT NULL CHECK (quantity_received > 0),
  quantity_remaining INTEGER NOT NULL CHECK (quantity_remaining >= 0)
);

CREATE TABLE IF NOT EXISTS sale_item_lots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sale_item_id UUID NOT NULL REFERENCES sale_items(id) ON DELETE CASCADE,
  lot_id UUID NOT NULL REFERENCES inventory_lots(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  UNIQUE (sale_item_id, lot_id)
);

CREATE TABLE IF NOT EXISTS purchase_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id UUID REFERENCES suppliers(id),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested', 'partially_received', 'received', 'cancelled')),
  total NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (total >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS purchase_order_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_order_id UUID NOT NULL UNIQUE REFERENCES purchase_orders(id) ON DELETE CASCADE,
  method VARCHAR(40) NOT NULL,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
  status VARCHAR(20) NOT NULL CHECK (status IN ('pending', 'paid')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS purchase_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_order_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  supplier_id UUID NOT NULL REFERENCES suppliers(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_cost NUMERIC(12, 2) NOT NULL CHECK (unit_cost >= 0),
  received_quantity INTEGER NOT NULL DEFAULT 0 CHECK (received_quantity >= 0),
  CHECK (received_quantity <= quantity)
);

ALTER TABLE purchase_orders ALTER COLUMN supplier_id DROP NOT NULL;
ALTER TABLE purchase_order_items ADD COLUMN IF NOT EXISTS supplier_id UUID REFERENCES suppliers(id);
UPDATE purchase_order_items poi SET supplier_id = po.supplier_id
FROM purchase_orders po
WHERE poi.purchase_order_id = po.id AND poi.supplier_id IS NULL;
ALTER TABLE purchase_order_items ALTER COLUMN supplier_id SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_lots_purchase_order_item_fk') THEN
    ALTER TABLE inventory_lots ADD CONSTRAINT inventory_lots_purchase_order_item_fk
      FOREIGN KEY (purchase_order_item_id) REFERENCES purchase_order_items(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_counts_lot_fk') THEN
    ALTER TABLE inventory_counts ADD CONSTRAINT inventory_counts_lot_fk
      FOREIGN KEY (lot_id) REFERENCES inventory_lots(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS products_category_active_idx ON products(category_id, active);
CREATE INDEX IF NOT EXISTS products_name_idx ON products USING gin (to_tsvector('simple', name));
CREATE INDEX IF NOT EXISTS sales_customer_created_idx ON sales(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS movements_product_created_idx ON inventory_movements(product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS inventory_lots_expiry_idx ON inventory_lots(product_id, expiry_date, entered_at)
  WHERE quantity_remaining > 0;
CREATE UNIQUE INDEX IF NOT EXISTS payments_external_reference_unique_idx
  ON payments(external_reference) WHERE external_reference IS NOT NULL;

ALTER TABLE payments ADD COLUMN IF NOT EXISTS failure_reason VARCHAR(250);

INSERT INTO roles (name, permissions, salary) VALUES
  ('cliente', ARRAY['catalog:read', 'cart:manage', 'orders:create', 'favorites:manage', 'profile:read:self', 'profile:update:self'], 0),
  ('operador', ARRAY['catalog:read', 'sales:create_pos', 'sales:read', 'orders:read:all', 'orders:manage', 'inventory:read'], 2200000),
  ('colaborador', ARRAY['catalog:read', 'sales:create_pos', 'inventory:read', 'orders:read:all'], 1800000),
  ('supervisor', ARRAY['catalog:read', 'sales:create_pos', 'sales:read', 'orders:read:all', 'orders:manage', 'inventory:read', 'inventory:manage', 'payments:read', 'invoices:read', 'reports:read', 'users:read', 'users:create'], 3200000),
  ('auxiliar_bodega', ARRAY['catalog:read', 'inventory:read', 'inventory:manage', 'orders:read:all', 'orders:manage'], 0),
  ('gerente', ARRAY['*'], 0),
  ('administrador', ARRAY['*'], 4200000)
ON CONFLICT (name) DO UPDATE SET salary = EXCLUDED.salary;

UPDATE roles SET permissions = array_append(permissions, 'payments:read')
WHERE name = 'supervisor' AND NOT ('payments:read' = ANY(permissions));
UPDATE roles SET permissions = array_append(permissions, 'invoices:read')
WHERE name = 'supervisor' AND NOT ('invoices:read' = ANY(permissions));
UPDATE roles SET permissions = array_append(permissions, 'cart:manage')
WHERE name = 'cliente' AND NOT ('cart:manage' = ANY(permissions));
UPDATE roles SET permissions = array_append(permissions, 'users:read')
WHERE name = 'supervisor' AND NOT ('users:read' = ANY(permissions));
UPDATE roles SET permissions = array_append(permissions, 'users:create')
WHERE name = 'supervisor' AND NOT ('users:create' = ANY(permissions));



-- Datos de demostración sincronizados desde MiKetStoreAdmin.
-- Solo se reemplazan las categorías sin productos y las filas identificadas como demo.
DELETE FROM categories c
WHERE (c.name, c.description) IN (
  ('Abarrotes', 'Productos básicos de despensa'),
  ('Bebidas', 'Bebidas y productos líquidos'),
  ('Lácteos y huevos', 'Productos refrigerados y huevos'),
  ('Frutas y verduras', 'Productos frescos'),
  ('Aseo del hogar', 'Artículos de limpieza'),
  ('Cuidado personal', 'Productos de higiene y cuidado personal')
)
AND NOT EXISTS (SELECT 1 FROM products p WHERE p.category_id = c.id);

INSERT INTO categories (name, description, icon) VALUES
  ('Guitarras', 'Guitarras acústicas, eléctricas y electroacústicas', 'guitar'),
  ('Bajos', 'Bajos eléctricos', 'bass'),
  ('Pianos digitales', 'Pianos digitales y portátiles', 'piano'),
  ('Teclados', 'Teclados y estaciones de escenario', 'keyboard'),
  ('Pianos acústicos', 'Pianos acústicos verticales', 'piano'),
  ('Violonchelos', 'Cellos para estudio e interpretación', 'cello'),
  ('Violines', 'Violines acústicos y eléctricos', 'violin'),
  ('Violas', 'Violas para estudiantes e intérpretes', 'viola'),
  ('Ukeleles', 'Ukeleles acústicos', 'ukulele'),
  ('Saxofones', 'Saxofones altos y otros registros', 'saxophone'),
  ('Eufonios', 'Eufonios de viento metal', 'euphonium'),
  ('Fagotes', 'Fagotes de sistema alemán', 'bassoon'),
  ('Barítonos', 'Instrumentos barítonos de viento metal', 'baritone'),
  ('Flautas piccolo', 'Flautas piccolo', 'piccolo'),
  ('Tubas', 'Tubas de banda y concierto', 'tuba'),
  ('Trombones', 'Trombones de vara', 'trombone'),
  ('Melódicas', 'Melódicas portátiles', 'melodica'),
  ('Aerófonos digitales', 'Instrumentos de viento electrónicos', 'digital-wind'),
  ('Trompetas', 'Trompetas de viento metal', 'trumpet')
ON CONFLICT (name) DO UPDATE SET
  description = EXCLUDED.description,
  icon = EXCLUDED.icon;

WITH demo_products (sku, name, description, price, stock, category_name, discount_percent, specifications, images, average_rating, total_reviews, seller_name, created_at) AS (
  VALUES
    ('0000000000001'::text, 'Guitarra Acustica La Clasica Martin Sencilla Nylon'::text, 'guitarra acustica martín sencilla tapa armónica en madera laminada, aros en moncoro, fondo en madera laminada, mástil en cedro, diapasón en moncoro, traste amarillo, roseta en calcomanía.'::text, 180500::numeric, 18::integer, 'Guitarras'::text, 10::numeric, '[{"nombre":"Madera laminada"},{"nombre":"6 cuerdas"},{"nombre":"Mastil en cedro"},{"nombre":"Diapasón en moncoro"},{"nombre":"Traste amarillo"},{"nombre":"Roseta en calcomanía"}]'::jsonb, '[{"url":"/productos/guitar-acustic-martins-sencilla-1.webp","alt":"Guitarra acústica sobre fondo claro"}]'::jsonb, 4.8::numeric, 24::integer, 'MiKet Store'::text, '2026-09-20'::date),
    ('0000000000002'::text, 'Guitarra Electrica Donner EC7484 Hush-X Pro Midnight Glow'::text, 'guitarra eléctrica headless diseñada para músicos que buscan portabilidad, tecnología y versatilidad profesional. Su innovador diseño ultracompacto permite practicar y tocar en cualquier lugar con máxima comodidad, incorporando efectos integrados, conexión OTG y sistema silencioso para práctica con audífonos. El acabado Midnight Glow ofrece una apariencia moderna con efecto brillante y cambios de tono bajo diferentes luces, ideal para escenarios y contenido visual.'::text, 1790000::numeric, 15::integer, 'Guitarras'::text, 5::numeric, '[{"nombre":"Cuerpo de caoba"},{"nombre":"Pastillas Donner Lab Custom Alnico V"},{"nombre":"Configuración Single-Coil + Humbucker"},{"nombre":"Conexión OTG para dispositivos móviles"},{"nombre":"Salida para audifonos y práctiva silenciosa"},{"nombre":"Bateria recargable USB-C"},{"nombre":"Sistema de afinación headless Donner"}]'::jsonb, '[{"url":"/productos/donnerXpro_1.webp","alt":"Guitarra Electríca Donner"},{"url":"/productos/donnerXpro_2.webp","alt":"Guitarra Electríca Donner parte trasera"}]'::jsonb, 4.6::numeric, 18::integer, 'MiKet Store'::text, '2026-09-18'::date),
    ('0000000000003'::text, 'Guitarra Electroacustica Mc-art A13ce-b Negra'::text, 'Guitarra electroacústica de cuerpo sólido, ideal para ensayo y escenario.'::text, 539000::numeric, 12::integer, 'Guitarras'::text, 10::numeric, '[{"nombre":"Marca MC-ART"},{"nombre":"Madera Nato"},{"nombre":"Microfono FreeMan A4T con afinador"},{"nombre":"Sin estuche"}]'::jsonb, '[{"url":"/productos/mc-art-a13ce-b-negra.webp","alt":"Guitarra Electroacustica Mc-art A13ce-b Negra"}]'::jsonb, 4.7::numeric, 31::integer, 'MiKet Store'::text, '2026-09-15'::date),
    ('0000000000004'::text, 'Guitarra Electrica Mc-art E10w-s-b Negra'::text, 'Guitarra eléctrica de cuerpo sólido, ideal para ensayo y escenario.'::text, 460000::numeric, 13::integer, 'Guitarras'::text, 0::numeric, '[{"nombre":"Ref: E10W-S-B"},{"nombre":"Microfono 3 Single"},{"nombre":"Sin estuche"}]'::jsonb, '[{"url":"/productos/guitar-electric-mc-art-e10w-s-b-1.webp","alt":"Guitarra eléctrica Mc-art E10w-s-b"},{"url":"/productos/guitar-electric-mc-art-e10w-s-b-2.webp","alt":"Guitarra eléctrica Mc-art E10w-s-b"},{"url":"/productos/guitar-electric-mc-art-e10w-s-b-3.webp","alt":"Guitarra eléctrica Mc-art E10w-s-b"}]'::jsonb, 4.9::numeric, 12::integer, 'MiKet Store'::text, '2026-09-12'::date),
    ('0000000000005'::text, 'Guitarra Electrica Epiphone EGS1CHCH3 Ltd Ed Sg-Special-I Cherry'::text, 'Perfecta para quienes buscan su primera SG o desean una guitarra ligera, confiable y con el sonido clásico del rock que ha marcado más de 50 años de historia. Mantiene el icónico diseño de doble corte, el tono poderoso de una SG tradicional y la comodidad que la ha convertido en un estándar en escenarios de todo el mundo.'::text, 979000::numeric, 15::integer, 'Guitarras'::text, 5::numeric, '[{"nombre":"Ajustable"},{"nombre":"Cuerpo en caoba"},{"nombre":"Perfil SG de doble corte"},{"nombre":"Pastillas Epiphone 700T y 650R"},{"nombre":"Control de volumen y tono"},{"nombre":"Puente Wraparound con clabilla sellada 15:1"}]'::jsonb, '[{"url":"/productos/EGS1CHCH3_1.webp","alt":"Guitarra electrica sobre fondo blanco"},{"url":"/productos/EGS1CHCH3_2.webp","alt":"Guitarra electrica sobre fondo blanco - controles"}]'::jsonb, 4.3::numeric, 9::integer, 'MiKet Store'::text, '2026-09-10'::date),
    ('0000000000006'::text, 'Guitarra Electroacustica Ibanez Frh10n-natural Flat Nylon'::text, 'Guitarra eléctricoacustica de cuerpo sólido, ideal para ensayo y escenario.'::text, 1900000::numeric, 16::integer, 'Guitarras'::text, 5::numeric, '[{"nombre":"Cuerpo FRH con refuerzo de ventilador"},{"nombre":"Tapa maciza de pícea de Sitka"},{"nombre":"Fondo de sapeli con aros de sapeli"},{"nombre":"Mástil en forma de C Nyatoh"},{"nombre":"Diapason y puente de nogal"},{"nombre":"Pastilla Ibanez T-bar Undersaddle"}]'::jsonb, '[{"url":"/productos/guitar-electroacustic-ibanez-frh10n-1.webp","alt":"Guitarra eléctrica"},{"url":"/productos/guitar-electroacustic-ibanez-frh10n-2.jpg","alt":"Guitarra eléctrica - controles"},{"url":"/productos/guitar-electroacustic-ibanez-frh10n-3.webp","alt":"Guitarra eléctrica - parte trasera"}]'::jsonb, 4.8::numeric, 16::integer, 'MiKet Store'::text, '2026-09-08'::date),
    ('0000000000007'::text, 'Guitarra Acustica Epiphone Ea10nach1 Dr-100 Natural'::text, 'Guitarra fiable y asequible con un sonido vibrante y colorido. Cuenta con una tapa de abeto y caoba detrás y a los lados, junto con la forma clásica del cuerpo acorazado, la guitarra entrega un tono rico y tiene un cuerpo con proyección de rango medio excelente, perfecto para prácticamente cualquier estilo y el magnífico acabado da un look propio de Epiphone.'::text, 1000000::numeric, 14::integer, 'Guitarras'::text, 10::numeric, '[{"nombre":"Cuerpo en forma de Dreadnought"},{"nombre":"Cuerdas de metal"},{"nombre":"Diapason de palisandro"}]'::jsonb, '[{"url":"/productos/guitar-acustic-epiphone-ea10nach1-dr-100-1.jpg","alt":"Guitarra acústica Epiphone EA10NACH1 DR-100"},{"url":"/productos/guitar-acustic-epiphone-ea10nach1-dr-100-2.jpg","alt":"Guitarra acústica Epiphone EA10NACH1 DR-100 - parte trasera"}]'::jsonb, 4.9::numeric, 21::integer, 'MiKet Store'::text, '2026-09-06'::date),
    ('0000000000008'::text, 'Guitarra Electrica Ibanez IC420-ABM/ESTUCHE'::text, 'Guitarra eléctrica Ibanez IC420-ABM con cuerpo de okumé y mástil encastrado.'::text, 3000000::numeric, 17::integer, 'Guitarras'::text, 5::numeric, '[{"nombre":"Mástil encastrado IC Okoume de 3 piezas"},{"nombre":"Cuerpo de okumé"},{"nombre":"Diapasón de jatoba encuadernado con incrustaciones de acrílico y bloques de abulón"},{"nombre":"Puente de Gibraltar Performer"},{"nombre":"Pastilla de mástil y puente de Super 80 (H) pasiva/cerámica"}]'::jsonb, '[{"url":"/productos/guitar-electric-ibanez_IC420_ABM_4L_01_1.jpg","alt":"Guitarra eléctrica Ibanez IC420-ABM"},{"url":"/productos/guitar-electric-ibanez_IC420_ABM_4L_01_2.jpg","alt":"Guitarra eléctrica Ibanez IC420-ABM"}]'::jsonb, 4.7::numeric, 14::integer, 'MiKet Store'::text, '2026-09-04'::date),
    ('0000000000009'::text, 'Guitarra Electrica Kramer KEVDMBKBH3 Dave Mustaine Signature Vanguard Ebony - w/ Custom Hardshell Case'::text, 'El Kramer Dave Mustaine Vanguard ofrece los sonidos potentes y pesados ​​y el rendimiento excepcional en el escenario y en el estudio que Dave exige. Está equipado con un cuerpo Vanguard de caoba simétrico, un mástil de caoba con escala de 25,5” con un perfil personalizado de Dave Mustaine en C medio, un diapasón de ébano con 24 trastes jumbo, herrajes cromados negros y el exclusivo juego de pastillas Seymour Duncan® Thrash Factor de Dave Mustaine. También se incluye un estuche rígido personalizado de Dave Mustaine.'::text, 7190000::numeric, 19::integer, 'Guitarras'::text, 5::numeric, '[{"nombre":"Cuerpo en V de Vanguardia simétrica en Caoba"},{"nombre":"Mástil en forma ce C mediano y diapasón de ébano de 24 trastes"},{"nombre":"Pastillas de mástil y puente de Dave Mustaine Signature Seymour Duncan Thrash Factor Set"},{"nombre":"Dos controles de volumen, control de Tono Maestro y potenciómetros CTS"}]'::jsonb, '[{"url":"/productos/guitarra-electrica-kramer-kevdmbkbh3-1.webp","alt":"Guitarra eléctrica Kramer KEVDMBKBH3"},{"url":"/productos/guitarra-electrica-kramer-kevdmbkbh3-2.webp","alt":"Guitarra eléctrica Kramer KEVDMBKBH3"},{"url":"/productos/guitarra-electrica-kramer-kevdmbkbh3-3.webp","alt":"Guitarra eléctrica Kramer KEVDMBKBH3"}]'::jsonb, 4.6::numeric, 28::integer, 'MiKet Store'::text, '2026-09-02'::date),
    ('0000000000010'::text, 'Guitarra Electrica Gibson DSXE00CHCH1 80s Explorer Cherry'::text, 'La Gibson Explorer 80s está basada en los modelos Explorer de los años 80. Cuenta con cuerpo de caoba, mástil de caoba encolado con perfil SlimTaper y diapasón de palo de rosa con 22 trastes medio jumbo. Incorpora pastillas humbucker 80s Tribute, cableado a mano con condensadores Orange Drop, y selector de 3 posiciones. Su estética incluye hardware cromado, perillas Speed negras y no tiene golpeador. Incluye estuche rígido Gibson.'::text, 11900000::numeric, 15::integer, 'Guitarras'::text, 5::numeric, '[{"nombre":"Cuerpo de caoba"},{"nombre":"Mástil de caoba encolado, perfil SlimTaper"},{"nombre":"Diapasón de palo de rosa con 22 trastes medio jumbo"},{"nombre":"Pastillas humbucker 80s Tribute"}]'::jsonb, '[{"url":"/productos/cherry.webp","alt":"Guitarra Electrica Gibson en fondo blanco"},{"url":"/productos/cherry_2.webp","alt":"Guitarra Electrica Gibson en fondo blanco"},{"url":"/productos/cherry_3.webp","alt":"Guitarra Electrica Gibson en fondo blanco"}]'::jsonb, 4.8::numeric, 19::integer, 'MiKet Store'::text, '2026-08-29'::date),
    ('0000000000011'::text, 'Guitarra Electrica Jackson Rhoads X Srs Rrx24 W/blk 2913636520'::text, 'Guitarra eléctrica Jackson X Series Rhoads RRX24, referencia 2913636520, con cuerpo de álamo, mástil de arce neck-through, diapasón de laurel, dos pastillas activas Seymour Duncan Blackouts y puente Floyd Rose Special de doble bloqueo. La Jackson X Series Rhoads RRX24 combina el diseño Rhoads con una construcción neck-through de arce, cuerpo de álamo y diapasón de laurel de radio compuesto. Integra dos pastillas activas Seymour Duncan Blackouts, controles independientes de volumen, control de tono y un puente Floyd Rose Special de doble bloqueo.'::text, 4900000::numeric, 14::integer, 'Guitarras'::text, 5::numeric, '[{"nombre":"Mástil Neck-through-body de arce, con refuerzo de grafito y scarf joint"},{"nombre":"Pastillas Dos Seymour Duncan Blackouts activas: AHB-1B en puente y AHB-1N en mástil"},{"nombre":"Puente Floyd Rose Special Double-Locking Tremolo, recessed"},{"nombre":"Diapasón Laurel con radio compuesto de 12 a 16 pulgadas y 24 trastes jumbo"}]'::jsonb, '[{"url":"/productos/2913636520_jac_ins_frt_1_rr.webp","alt":"Guitarra Electrica Jackson Rhoads X Srs Rrx24 W/blk 2913636520"},{"url":"/productos/2913636520_jac_ins_bck_1_rr.webp","alt":"Guitarra Electrica Jackson Rhoads X Srs Rrx24 W/blk 2913636520"},{"url":"/productos/2913636520_jac_ins_bck_2_rr.webp","alt":"Guitarra Electrica Jackson Rhoads X Srs Rrx24 W/blk 2913636520"}]'::jsonb, 4.5::numeric, 11::integer, 'MiKet Store'::text, '2026-08-26'::date),
    ('0000000000012'::text, 'Guitarra Electrica Kramer Tracii Guns Gunstar Voyager KVTGBKMCF3'::text, 'Guitarra eléctrica Kramer Tracii Guns Gunstar Voyager KVTGBKMCF3, modelo signature del guitarrista Tracii Guns de LA Guns. Cuenta con cuerpo tipo Voyager de caoba con acabado Black Metallic y gráficos de llamas, mástil de arce de 3 piezas con perfil Slim C, diapasón de arce y sistema Floyd Rose Serie 1000. Equipada con dos pastillas Epiphone ProBucker con controles de volumen independientes y función push/pull para división de bobina, ofreciendo gran versatilidad tonal para rock y hard rock. Incluye estuche premium Kramer.'::text, 5737200::numeric, 16::integer, 'Guitarras'::text, 5::numeric, '[{"nombre":"Cuerpo Voyager de caoba con acabado Black Metallic y gráficos de llamas"},{"nombre":"Mástil de arce de 3 piezas con perfil Slim C y unión Set Neck"},{"nombre":"Dos pastillas Epiphone ProBucker: ProBucker 2 (mástil) y ProBucker 3 (puente)"},{"nombre":"Controles de volumen independientes con función push/pull para división de bobina"},{"nombre":"Puente Floyd Rose Serie 1000 con cejuela bloqueadora Floyd Rose R2"},{"nombre":"Diapasón de arce, radio 12.6 pulgadas y 22 trastes Jumbo"}]'::jsonb, '[{"url":"/productos/guitarra-elec-kramer-tracii-guns-gunstar-voyayer-kvtgbkmcf3-1.webp","alt":"Guitarra Kramer tracii Guns Gunstar Voyager KVTGBKMCF3"},{"url":"/productos/guitarra-elec-kramer-tracii-guns-gunstar-voyayer-kvtgbkmcf3-2.webp","alt":"Guitarra Kramer tracii Guns Gunstar Voyager KVTGBKMCF3"},{"url":"/productos/guitarra-elec-kramer-tracii-guns-gunstar-voyayer-kvtgbkmcf3-3.webp","alt":"Guitarra Kramer tracii Guns Gunstar Voyager KVTGBKMCF3"}]'::jsonb, 4.5::numeric, 11::integer, 'MiKet Store'::text, '2026-08-26'::date),
    ('0000000000013'::text, 'Guitarra Acustica Ibanez EWP14WB-OPN'::text, 'Guitarra acústica Ibanez EWP14WB-OPN con cuerpo EW estilo tenor de tamaño compacto y cutaway superior. Construida con tapa, fondo y aros de ovangkol, mástil de okoume y diapasón de purpleheart (corazón púrpura). Su escala corta de 432 mm y afinación de fábrica A-D-G-C-E-A ofrecen una experiencia única entre una guitarra acústica tradicional y un instrumento de viaje. Incorpora puente embutido de purpleheart, roseta de abulón y clavijas cromadas de fundición de alta precisión.'::text, 890000::numeric, 18::integer, 'Guitarras'::text, 5::numeric, '[{"nombre":"Cuerpo EW estilo tenor con cutaway superior"},{"nombre":"Tapa, fondo y aros fabricados en ovangkol"},{"nombre":"Mástil de okoume con diapasón de purpleheart"},{"nombre":"Puente embutido de purpleheart con pines Ibanez Advantage"},{"nombre":"19 trastes y escala de 432 mm (17 pulgadas)"},{"nombre":"Clavijas cromadas de fundición con relación 15:1"}]'::jsonb, '[{"url":"/productos/p_region_EWP14WB_OPN_2Y_09.webp","alt":"Guitarra acústica Ibanez EWP14WB-OPN"},{"url":"/productos/p_region_EWP14WB_OPN_2Y_09_sub_2.webp","alt":"Guitarra acústica Ibanez EWP14WB-OPN"}]'::jsonb, 0::numeric, 0::integer, 'MiKet Store'::text, '2026-08-26'::date),
    ('0000000000014'::text, 'Bajo Electrico Mc-Art E91B 5 Cuerdas BLK Mic Act'::text, 'Bajo eléctrico Mc-Art E91B de 5 cuerdas con acabado negro (BLK) y sistema de micrófonos activos. Diseñado para ofrecer un amplio rango tonal gracias a su quinta cuerda, incorpora cuerpo de tilo, mástil de arce y electrónica activa con doble pastilla humbucker. Sus 24 trastes y ecualización activa permiten obtener sonidos profundos y definidos para estilos como rock, funk, pop, reggae y música contemporánea. Ideal para estudiantes, músicos en formación y bajistas que buscan potencia y versatilidad a un precio accesible. 【1-edf480】【2-a433eb】'::text, 890000::numeric, 16::integer, 'Bajos'::text, 5::numeric, '[{"nombre":"Configuración de 5 cuerdas con rango extendido de frecuencias graves"},{"nombre":"Cuerpo fabricado en tilo (Basswood)"},{"nombre":"Mástil de arce de construcción ergonómica"},{"nombre":"24 trastes para mayor alcance melódico"},{"nombre":"Dos pastillas dobles activas tipo humbucker"},{"nombre":"Electrónica activa con 4 controles para ajustes tonales"},{"nombre":"Hardware cromado para estabilidad y durabilidad"},{"nombre":"Acabado negro brillante (BLK)"}]'::jsonb, '[{"url":"/productos/bajo-electrico-mc-art-e91b-5-cuerdas-blk-mic-act.webp","alt":"Bajo eléctrico Mc-Art E91B 5 cuerdas negro activo"}]'::jsonb, 4.9::numeric, 11::integer, 'MiKet Store'::text, '2026-08-26'::date),
    ('0000000000015'::text, 'Bajo Electrico Epiphone EBTBVSBH1 T-Bird 4 Stg Rev'::text, 'Bajo eléctrico Epiphone Thunderbird IV EBTBVSBH1 con el icónico diseño reverse Thunderbird desarrollado originalmente por Ray Dietrich. Construido con cuerpo de caoba, mástil de arce hard maple y diapasón de radio de 12 pulgadas, ofrece un sonido potente y definido gracias a sus dos pastillas humbucker Epiphone TB Plus. Su puente clásico de 3 puntos totalmente ajustable y controles independientes de volumen brindan una gran versatilidad para rock, hard rock y metal. Mantiene la estética clásica Thunderbird con hardware negro y acabado Vintage Sunburst.'::text, 2390000::numeric, 14::integer, 'Bajos'::text, 5::numeric, '[{"nombre":"Cuerpo de caoba estilo Thunderbird Reverse"},{"nombre":"Mástil de arce duro (Hard Maple) con perfil SlimTaper"},{"nombre":"Diapasón con radio de 12 pulgadas y 20 trastes Jumbo Medium"},{"nombre":"Dos pastillas Epiphone TB Plus Humbucker para bajo"},{"nombre":"Puente clásico de 3 puntos totalmente ajustable"},{"nombre":"Controles de volumen para mástil y puente más tono maestro"},{"nombre":"Clavijeros Die-Cast Premium con relación 17:1"},{"nombre":"Hardware negro y salida mono de 1/4 de pulgada"}]'::jsonb, '[{"url":"/productos/bajo-electrico-epiphone-ebtbvsbh1-t-bird-4-stg-reverse-vint-sun-1.webp","alt":"Bajo eléctrico Epiphone Thunderbird IV Vintage Sunburst"},{"url":"/productos/bajo-electrico-epiphone-ebtbvsbh1-t-bird-4-stg-reverse-vint-sun-2.webp","alt":"Bajo eléctrico Epiphone Thunderbird IV Vintage Sunburst"}]'::jsonb, 0::numeric, 0::integer, 'MiKet Store'::text, '2026-08-26'::date),
    ('0000000000016'::text, 'Piano Digital Casio Privia PX-S1100MB Beige Meloso'::text, 'Piano digital Casio Privia PX-S1100MB Beige diseñado para pianistas que buscan una experiencia auténtica en un formato compacto y portátil. Incorpora un teclado Smart Scaled Hammer Action de 88 teclas, motor de sonido Morphing AiR Multidimensional y una polifonía de 192 notas para una interpretación natural y expresiva. Incluye conectividad inalámbrica de audio y MIDI mediante el adaptador WU-BT10, grabador MIDI y de audio integrados, además de 18 sonidos de alta calidad y 60 canciones incorporadas para práctica y aprendizaje. 【1-6225d2】'::text, 3590000::numeric, 15::integer, 'Pianos digitales'::text, 0::numeric, '[{"nombre":"Teclado Smart Scaled Hammer Action de 88 teclas"},{"nombre":"Motor de sonido Morphing AiR Multidimensional"},{"nombre":"Polifonía máxima de 192 notas"},{"nombre":"18 sonidos integrados de alta calidad"},{"nombre":"Conectividad inalámbrica de audio y MIDI mediante adaptador WU-BT10 incluido"},{"nombre":"Grabador MIDI de 2 pistas y grabador de audio integrado"},{"nombre":"Sistema de altavoces estéreo de 8 W + 8 W"},{"nombre":"Alimentación por adaptador AD-A12150LW o 6 baterías AA"},{"nombre":"Peso de 11,2 kg sin baterías"}]'::jsonb, '[{"url":"/productos/PX-S1100MB-1BEIS.webp","alt":"Piano Digital Casio Privia PX-S1100MB Beige Meloso"}]'::jsonb, 0::numeric, 0::integer, 'MiKet Store'::text, '2026-08-26'::date),
    ('0000000000017'::text, 'Teclado Roland V-Stage 88'::text, 'Teclado de escenario Roland V-Stage 88 diseñado para músicos profesionales que requieren máximo control y calidad sonora en directo. Integra cuatro motores de sonido independientes para órgano, piano acústico, piano eléctrico y sintetizador, cada uno con controles dedicados para una experiencia intuitiva y fluida. Su teclado contrapesado de 88 teclas con acción de martillo, escapement e Ivory Feel proporciona una respuesta auténtica para intérpretes de piano. Además, incorpora tecnología V-Piano, SuperNATURAL, Virtual Tone Wheel y ZEN-Core, ofreciendo una amplia biblioteca de sonidos y herramientas avanzadas para actuaciones en vivo.'::text, 17390000::numeric, 20::integer, 'Teclados'::text, 5::numeric, '[{"nombre":"Teclado de 88 teclas con acción de martillo, escapement e Ivory Feel"},{"nombre":"Cuatro motores de sonido independientes: Órgano, Piano Acústico, Piano Eléctrico y Sintetizador"},{"nombre":"Tecnología V-Piano para pianos acústicos de alto realismo"},{"nombre":"Motor SuperNATURAL para pianos eléctricos"},{"nombre":"Motor ZEN-Core con más de 400 sonidos de sintetizador"},{"nombre":"512 escenas y 128 cadenas de escenas para actuaciones en vivo"},{"nombre":"Pantalla gráfica LCD a color de 4.3 pulgadas"},{"nombre":"Conectividad MIDI, USB-C Audio/MIDI, USB-A, entradas de línea y entrada de micrófono XLR"},{"nombre":"Salidas principales XLR y TRS balanceadas, además de salidas SUB dedicadas"},{"nombre":"Dimensiones 1331 x 353 x 143 mm y peso aproximado de 21.8 kg"}]'::jsonb, '[{"url":"/productos/v-stage_88_top_gal.webp","alt":"Teclado Roland V-Stage 88"},{"url":"/productos/v-stage_88_back_gal.avif","alt":"Teclado Roland V-Stage 88"}]'::jsonb, 4.8::numeric, 7::integer, 'MiKet Store'::text, '2026-08-26'::date),
    ('0000000000018'::text, 'Piano Acustico Ritmuller Vertical RS118 A111'::text, 'Piano acústico vertical Ritmüller RS118 A111 diseñado para estudiantes avanzados, instituciones musicales y pianistas que buscan un instrumento con excelente proyección sonora y calidad de construcción. Cuenta con una altura de 119 cm, tapa armónica de abeto de grano fino, cuerdas Röslau fabricadas en Alemania y martillos Pearl River de alta calidad. Incorpora tapa de teclado con cierre suave y mecánica Pearl River, ofreciendo una respuesta precisa y una interpretación cómoda y expresiva.'::text, 17900000::numeric, 12::integer, 'Pianos acústicos'::text, 5::numeric, '[{"nombre":"Tipo: Piano acústico vertical"},{"nombre":"Altura de 119 cm"},{"nombre":"Ancho de 150 cm"},{"nombre":"Profundidad de 60 cm"},{"nombre":"Peso de 248 kg"},{"nombre":"Cuerdas Röslau de alta calidad fabricadas en Alemania"},{"nombre":"Martillos Pearl River de alta calidad"},{"nombre":"Tapa armónica de abeto de grano fino"},{"nombre":"Mecánica Pearl River"},{"nombre":"Tapa de teclado con cierre suave"}]'::jsonb, '[{"url":"/productos/RC118-BlackChrome-221019.webp","alt":"Piano Acustico Ritmuller Vertical RS118 A111"}]'::jsonb, 0::numeric, 0::integer, 'MiKet Store'::text, '2026-08-26'::date),
    ('0000000000019'::text, 'Cello Cervini HC-100 1/4'::text, 'Violonchelo Cervini HC-100 tamaño 1/4 diseñado para estudiantes que inician su formación musical. Construido con tapa de abeto sólido, fondo y costados de arce sólido, mástil de arce y diapasón ebonizado. Su configuración facilita una digitación precisa y una correcta entonación durante el aprendizaje. Incluye componentes resistentes y acabado rojo tradicional barnizado.'::text, 1590000::numeric, 4::integer, 'Violonchelos'::text, 5::numeric, '[{"nombre":"Tapa de abeto sólido"},{"nombre":"Fondo y costados de arce sólido"},{"nombre":"Mástil de arce sólido con acabado aceitado"},{"nombre":"Diapasón de madera teñida tipo ebonizado"},{"nombre":"Puente Cremona VP-14 de arce envejecido"},{"nombre":"Cordal compuesto con afinadores finos integrados"}]'::jsonb, '[{"url":"/productos/7700000006677_25b04db4-31d1-4c78-8563-4299f0f40000.webp","alt":"Cello Cervini HC-100 1/4"}]'::jsonb, 0::numeric, 0::integer, 'MiKet Store'::text, '2026-08-26'::date),
    ('0000000000020'::text, 'Cello Cervini HC-300 3/4'::text, 'Violonchelo Cervini HC-300 tamaño 3/4 orientado a estudiantes intermedios. Fabricado con tapa de abeto, fondo de arce y componentes diseñados para proporcionar una correcta entonación y facilidad de ejecución. Incluye accesorios esenciales para comenzar a tocar inmediatamente.'::text, 2990000::numeric, 6::integer, 'Violonchelos'::text, 5::numeric, '[{"nombre":"Tamaño 3/4"},{"nombre":"Tapa de abeto"},{"nombre":"Parte posterior de arce"},{"nombre":"Diapasón de madera"},{"nombre":"Espaciado optimizado para entonación precisa"},{"nombre":"Incluye arco, tula de nylon y colofonia"}]'::jsonb, '[{"url":"/productos/0911390.webp","alt":"Cello Cervini HC-300 3/4"}]'::jsonb, 0::numeric, 0::integer, 'MiKet Store'::text, '2026-08-26'::date),
    ('0000000000021'::text, 'Violin Cervini HV-300 3/4'::text, 'Violín Cervini HV-300 tamaño 3/4 fabricado con maderas macizas seleccionadas de pícea y arce. Diseñado para estudiantes que requieren una mejor respuesta acústica y una entonación precisa. Incluye arco, estuche tipo mochila y colofonia.'::text, 690000::numeric, 6::integer, 'Violines'::text, 5::numeric, '[{"nombre":"Tamaño 3/4"},{"nombre":"Maderas macizas de pícea y arce"},{"nombre":"Mentonera de ébano con acabado al aceite"},{"nombre":"Espaciado optimizado para mejor entonación"},{"nombre":"Arco Anton Breton AB-112"},{"nombre":"Incluye estuche y colofonia"}]'::jsonb, '[{"url":"/productos/violin-amadeus-3-4-hv30034_1.webp","alt":"Violin Cervini HV-300 3/4"}]'::jsonb, 0::numeric, 0::integer, 'MiKet Store'::text, '2026-08-26'::date),
    ('0000000000022'::text, 'Cello Cremona SC-75 4/4'::text, 'Violonchelo Cremona SC-75 tamaño completo 4/4 perteneciente a la serie Novice. Construido con tapa de abeto macizo, fondo y costados de arce macizo, además de accesorios ebonizados. Diseñado para estudiantes que buscan calidad, facilidad de interpretación y una respuesta acústica equilibrada.'::text, 3390000::numeric, 5::integer, 'Violonchelos'::text, 5::numeric, '[{"nombre":"Tapa de abeto macizo"},{"nombre":"Fondo y costados de arce macizo"},{"nombre":"Mástil de arce macizo con acabado aceitado"},{"nombre":"Diapasón ebonizado"},{"nombre":"Cordal compuesto con cuatro afinadores integrados"},{"nombre":"Equipado con cuerdas Anton Breton"}]'::jsonb, '[{"url":"/productos/900.webp","alt":"Cello Cremona SC-75 4/4"}]'::jsonb, 0::numeric, 0::integer, 'MiKet Store'::text, '2026-08-26'::date),
    ('0000000000023'::text, 'Viola Mc-Art L1413P 1/2 14"'::text, 'Viola Mc-Art L1413P de tamaño 1/2 (14 pulgadas), diseñada para estudiantes jóvenes que requieren un instrumento cómodo y fácil de tocar. Incluye estuche, arco y colofonia para comenzar a practicar desde el primer día.'::text, 312550::numeric, 8::integer, 'Violas'::text, 5::numeric, '[{"nombre":"Tamaño 1/2 equivalente a 14 pulgadas"},{"nombre":"Marca Mc-Art"},{"nombre":"Referencia L1413P"},{"nombre":"Incluye estuche protector"},{"nombre":"Incluye arco"},{"nombre":"Incluye colofonia"},{"nombre":"Diapasón teñido"},{"nombre":"Cuerpo teñido"}]'::jsonb, '[{"url":"/productos/violamc-art.webp","alt":"Viola Mc-Art L1413P 1/2 14"}]'::jsonb, 0::numeric, 0::integer, 'MiKet Store'::text, '2026-08-26'::date),
    ('0000000000024'::text, 'Ukelele Martin Concierto W/GB 1120210XKCONCERTUK'::text, 'Ukelele acústico Martin 0XK Concert Uke perteneciente a la reconocida serie X. Su cuerpo tamaño concierto está construido con laminado de alta presión (HPL) con patrón de koa, ofreciendo gran resistencia y una estética elegante. Incorpora mástil de abedul laminado, diapasón de sipo y puente de morado. Incluye funda blanda para facilitar su transporte y almacenamiento.'::text, 1900000::numeric, 6::integer, 'Ukeleles'::text, 5::numeric, '[{"nombre":"Formato concierto (Concert Ukulele)"},{"nombre":"Tapa, fondo y aros en HPL con patrón de koa"},{"nombre":"Mástil de laminado de abedul marrón"},{"nombre":"Diapasón de sipo con incrustaciones de puntos"},{"nombre":"Puente de morado"},{"nombre":"Cejuela y selleta compensada TUSQ blanca"},{"nombre":"17 trastes"},{"nombre":"Escala de 15 pulgadas"},{"nombre":"Clavijas niqueladas para ukelele"},{"nombre":"Incluye funda blanda"}]'::jsonb, '[{"url":"/productos/OXK-Uke-Koa_frente-900x900.webp","alt":"Ukelele Martin Concierto 0XK"},{"url":"/productos/0XK-CONCERT-UKE_h.webp","alt":"Ukelele Martin Concierto 0XK"}]'::jsonb, 0::numeric, 0::integer, 'MiKet Store'::text, '2026-08-26'::date),
    ('0000000000025'::text, 'Ukulele Fender Seaside Soprano 0971620521'::text, 'Ukulele Fender Seaside Soprano diseñado para principiantes y músicos que buscan un instrumento portátil y fácil de tocar. Presenta un sonido brillante y cálido gracias a su construcción en nogal y cuerdas de nailon. Se entrega como paquete completo con funda, correa, soporte, afinador de clip, púas y un juego adicional de cuerdas.'::text, 990000::numeric, 5::integer, 'Ukeleles'::text, 5::numeric, '[{"nombre":"Formato soprano"},{"nombre":"Tapa en nogal"},{"nombre":"Fondo en nogal"},{"nombre":"4 cuerdas de nailon"},{"nombre":"Acabado natural"},{"nombre":"Diseño Fender Seaside"},{"nombre":"Incluye funda tipo gig bag"},{"nombre":"Incluye afinador de clip"},{"nombre":"Incluye correa y soporte"},{"nombre":"Incluye cuerdas adicionales y púas"}]'::jsonb, '[{"url":"/productos/ukulele-fender-seaside-soprano-0971620521-the-music-site-1.jfif","alt":"Ukulele Fender Seaside Soprano"},{"url":"/productos/ukulele-fender-seaside-soprano-0971620521-the-music-site-4.jfif","alt":"Ukulele Fender Seaside Soprano"}]'::jsonb, 0::numeric, 0::integer, 'MiKet Store'::text, '2026-08-26'::date),
    ('0000000000026'::text, 'Violin Electrico Mc-Art LVE-W14'::text, 'Violín eléctrico Mc-Art LVE-W14 con diseño moderno y ligero, ideal para práctica, grabación y presentaciones en vivo. Ofrece un sonido claro y potente mediante su sistema electrónico integrado. Su construcción liviana facilita largas sesiones de interpretación y permite conectarlo a amplificadores o utilizar audífonos para practicar de forma silenciosa.'::text, 719100::numeric, 6::integer, 'Violines'::text, 10::numeric, '[{"nombre":"Violín eléctrico de 4 cuerdas"},{"nombre":"Diseño ergonómico y ligero"},{"nombre":"Sistema electrónico integrado"},{"nombre":"Control de volumen y tono incorporado"},{"nombre":"Salida para amplificador y para audífonos"},{"nombre":"Incluye arco"},{"nombre":"Incluye estuche"},{"nombre":"Incluye hombrera y colofonia"}]'::jsonb, '[{"url":"/productos/2_ec6ef224-569c-4a32-b2cb-9e5e10acc938.webp","alt":"Violin Electrico Mc-Art LVE-W14"},{"url":"/productos/3_c16dd3f9-d919-4721-88b6-bdecd4609691.webp","alt":"Violin Electrico Mc-Art LVE-W14"},{"url":"/productos/1_4483944c-c1e9-425c-a090-2db72cf5bea3.webp","alt":"Violin Electrico Mc-Art LVE-W14"}]'::jsonb, 0::numeric, 0::integer, 'MiKet Store'::text, '2026-08-26'::date),
    ('0000000000027'::text, 'Saxofon Alto Victory G2-UAGB'::text, 'Saxofón alto profesional Victory G2-UAGB de la serie Uprise, afinado en Mi bemol (Eb). Diseñado para músicos exigentes que buscan potencia, ergonomía y calidad sonora profesional. Incorpora una campana ampliada que mejora la proyección y presencia del sonido, chimeneas roladas individualmente que enriquecen la resonancia y prolongan la vida útil de las zapatillas, además de resonadores metálicos que aportan mayor brillo y volumen. Sus zapatillas italianas Pisoni premium, muelles de acero azul y llaves de palma ajustables garantizan una respuesta rápida, cómoda y precisa. Incluye estuche rígido de protección y transporte.'::text, 16000000::numeric, 4::integer, 'Saxofones'::text, 5::numeric, '[{"nombre":"Saxofón alto profesional afinado en Mi bemol (Eb)"},{"nombre":"Llave de Fa# agudo para mayor extensión tonal"},{"nombre":"Campana ampliada para mayor proyección y presencia sonora"},{"nombre":"Chimeneas roladas individualmente para mejorar la respuesta acústica"},{"nombre":"Zapatillas italianas Pisoni de grado premium"},{"nombre":"Muelles de acero azul para acción rápida y duradera"},{"nombre":"Llaves de palma ajustables para ergonomía personalizada"}]'::jsonb, '[{"url":"/productos/WhatsAppImage2026-06-25at2.37.51PM.webp","alt":"Saxofon Alto Victory G2-UAGB"}]'::jsonb, 0::numeric, 0::integer, 'MiKet Store'::text, '2026-08-26'::date),
    ('0000000000028'::text, 'Eufonio Besson BE164-2-0 4 Pistones'::text, 'Eufonio Besson Prodige BE164-2-0 afinado en Sib (Bb), diseñado para estudiantes avanzados y músicos que buscan la calidad y tradición sonora característica de la marca Besson. Fabricado en latón amarillo con acabado plateado, combina una respuesta equilibrada, excelente proyección y una gran facilidad de ejecución. Está equipado con cuatro pistones en línea de acero inoxidable que proporcionan una acción suave, rápida y precisa. Su campana de gran diámetro produce un sonido cálido, centrado y rico en armónicos, ideal tanto para bandas sinfónicas como para ensambles de metales. Incluye estuche rígido, boquilla, aceite para pistones y paño de limpieza.'::text, 10355000::numeric, 5::integer, 'Eufonios'::text, 5::numeric, '[{"nombre":"Afinación en Sib (Bb)"},{"nombre":"4 pistones en línea de acero inoxidable"},{"nombre":"Tubería de 14.72 mm (0.580 pulgadas)"},{"nombre":"Campana de 280 mm (11 pulgadas)"},{"nombre":"Cuerpo fabricado en latón amarillo"},{"nombre":"3 llaves de desagüe para mantenimiento"},{"nombre":"Soporte para lira integrado"}]'::jsonb, '[{"url":"/productos/Bessoneufonio4pistoniBE164-22_1.webp","alt":"Eufonio Besson BE164-2-0 4 Pistones"},{"url":"/productos/Bessoneufonio4pistoniBE164-22_3.webp","alt":"Eufonio Besson BE164-2-0 4 Pistones"},{"url":"/productos/Bessoneufonio4pistoniBE164-22_4.webp","alt":"Eufonio Besson BE164-2-0 4 Pistones"}]'::jsonb, 0::numeric, 0::integer, 'MiKet Store'::text, '2026-08-26'::date),
    ('0000000000029'::text, 'Fagot Schreiber WS5016-2-0'::text, 'Fagot Schreiber S16 WS5016-2-0 de sistema alemán, diseñado para estudiantes avanzados, conservatorios y escuelas de música que buscan un instrumento con características semiprofesionales. Fabricado en madera de arce alpino envejecida durante 10 años, ofrece una afinación precisa, gran proyección y un timbre cálido y equilibrado. Incorpora mejoras técnicas como bloqueador en la llave Whisper, segunda llave de Sib para el dedo anular y llave de trino de Do# para el dedo índice derecho, proporcionando mayor comodidad y versatilidad en la interpretación. Su taladro rediseñado con recubrimiento Luracast protege la madera de la humedad y mejora la respuesta acústica. Incluye estuche rígido con funda exterior tipo mochila y compartimentos para accesorios y partituras. 【1-5c8d83】【2-9cc316】'::text, 41705000::numeric, 4::integer, 'Fagotes'::text, 5::numeric, '[{"nombre":"Sistema alemán"},{"nombre":"Cuerpo fabricado en madera de arce alpino envejecida durante 10 años"},{"nombre":"25 llaves plateadas incluyendo llave de Re agudo"},{"nombre":"Llave doble de Do grave"},{"nombre":"Bloqueador integrado en la llave Whisper"},{"nombre":"Segunda llave de Sib para el dedo anular"},{"nombre":"Llave de trino de Do# para el dedo índice derecho"},{"nombre":"Taladro rediseñado con recubrimiento Luracast contra la humedad"},{"nombre":"2 tudeles plateados KER1 y KER2 martilleados a mano"}]'::jsonb, '[{"url":"/productos/fagot_schreiber_5016_estudiante_ws5016_ede8a51a-b844-4998-9c4a-60a33638f96b.webp","alt":"Fagot Schreiber WS5016-2-0"},{"url":"/productos/fagot_schreiber_5016_estudiante_ws5016__0.webp","alt":"Fagot Schreiber WS5016-2-0"}]'::jsonb, 0::numeric, 0::integer, 'MiKet Store'::text, '2026-08-26'::date),
    ('0000000000030'::text, 'Baritono Roy Benson BH-302 RB701468'::text, 'Barítono Roy Benson BH-302 RB701468, instrumento de viento-metal diseñado para estudiantes avanzados, bandas sinfónicas y músicos que buscan una respuesta equilibrada y una construcción robusta. Fabricado en latón con acabado lacado transparente, ofrece una sonoridad cálida y una excelente proyección. Su sistema de 3 pistones frontales de acero inoxidable proporciona una acción suave y precisa, mientras que la campana de gran diámetro contribuye a una emisión sonora rica y potente. Incluye estuche ligero tipo mochila para facilitar el transporte y almacenamiento del instrumento.'::text, 3030500::numeric, 5::integer, 'Barítonos'::text, 5::numeric, '[{"nombre":"Afinación en Sib (Bb)"},{"nombre":"3 pistones frontales de acero inoxidable"},{"nombre":"Diámetro de tubería de 13.2 mm"},{"nombre":"Campana de 240 mm de diámetro"},{"nombre":"Cuerpo fabricado en latón"},{"nombre":"Acabado lacado transparente"},{"nombre":"Llaves de desagüe para mantenimiento"},{"nombre":"Incluye boquilla original Roy Benson"},{"nombre":"Incluye estuche ligero tipo mochila"}]'::jsonb, '[{"url":"/productos/BH-302RB701468.webp","alt":"Baritono Roy Benson BH-302 RB701468"},{"url":"/productos/BH-302RB701468_3.webp","alt":"Baritono Roy Benson BH-302 RB701468"},{"url":"/productos/BH-302RB701468_1.webp","alt":"Baritono Roy Benson BH-302 RB701468"}]'::jsonb, 0::numeric, 0::integer, 'MiKet Store'::text, '2026-08-26'::date),
    ('0000000000031'::text, 'Flauta Piccolo Jupiter JPC-905ES / JPC 1100E'::text, 'Flauta Piccolo Jupiter JPC-1100E diseñada para músicos avanzados que buscan una sonoridad cálida, potente y con gran proyección. Fabricada con cuerpo y cabezal de madera de grenadilla, ofrece una respuesta refinada y una riqueza tonal característica de los instrumentos profesionales. Incorpora mecanismo Split E para mejorar la afinación y respuesta en el registro agudo, especialmente en la nota Mi, mientras que su diseño de taladro cónico favorece una entonación uniforme y una emisión rápida. Las llaves plateadas proporcionan precisión, durabilidad y una ejecución cómoda tanto en bandas sinfónicas como en repertorio de concierto. Incluye estuche de madera estilo francés para una protección segura del instrumento. 【1-440200】【2-75097b】'::text, 6165500::numeric, 6::integer, 'Flautas piccolo'::text, 5::numeric, '[{"nombre":"Afinación en Do (C)"},{"nombre":"Cuerpo fabricado en madera de grenadilla"},{"nombre":"Cabezal de grenadilla tallado a mano"},{"nombre":"Llaves de níquel plateado"},{"nombre":"Mecanismo Split E para mejorar la respuesta en el registro agudo"},{"nombre":"Sistema de llaves tipo Plateau"},{"nombre":"Muelles de acero inoxidable"},{"nombre":"Zapatillas de alta calidad"}]'::jsonb, '[{"url":"/productos/poccolojpc1100e.webp","alt":"Flauta Piccolo Jupiter JPC-905ES JPC-1100E"}]'::jsonb, 0::numeric, 0::integer, 'MiKet Store'::text, '2026-08-26'::date),
    ('0000000000032'::text, 'Tuba Victory VTU-TGL450R'::text, 'Tuba Victory VTU-TGL450R perteneciente a la serie Triumph, diseñada para intérpretes avanzados, bandas sinfónicas y agrupaciones de metales que requieren una sonoridad potente y una excelente proyección. Afinada en Sib (BBb), cuenta con una construcción robusta en latón lacado en oro que proporciona un sonido profundo, cálido y equilibrado. Su sistema de 4 pistones ofrece una respuesta rápida y una digitación cómoda, permitiendo una ejecución precisa en todos los registros. Incluye estuche rígido para facilitar el transporte y proteger el instrumento durante ensayos y presentaciones.'::text, 24605000::numeric, 1::integer, 'Tubas'::text, 5::numeric, '[{"nombre":"Afinación en Sib (BBb)"},{"nombre":"Serie Triumph Professional"},{"nombre":"Sistema de 4 pistones"},{"nombre":"Construcción en latón"},{"nombre":"Acabado Gold Lacquer (lacado dorado)"},{"nombre":"Incluye boquilla original"}]'::jsonb, '[{"url":"/productos/WhatsAppImage2024-05-22at14.53.36_146e7530.webp","alt":"Tuba Victory VTU-TGL450R"}]'::jsonb, 0::numeric, 0::integer, 'MiKet Store'::text, '2026-08-26'::date),
    ('0000000000033'::text, 'Trombone Tenor Victory VTRB-TSGL203'::text, 'Trombón tenor Victory VTRB-TSGL203 perteneciente a la serie Triumph, diseñado para estudiantes avanzados, bandas sinfónicas y músicos que buscan una combinación de potencia, precisión y durabilidad. Construido en latón con acabado Gold Lacquer, proporciona una sonoridad cálida, equilibrada y de excelente proyección. Su vara de deslizamiento ofrece un movimiento suave y preciso, facilitando la interpretación en todos los registros. El diseño de la campana favorece una respuesta uniforme y una proyección clara tanto en ensambles como en presentaciones solistas.'::text, 3705000::numeric, 9::integer, 'Trombones'::text, 5::numeric, '[{"nombre":"Trombón tenor afinado en Sib (Bb)"},{"nombre":"Serie Triumph Professional"},{"nombre":"Construcción en latón"},{"nombre":"Acabado Gold Lacquer (lacado dorado)"},{"nombre":"Incluye boquilla original"}]'::jsonb, '[{"url":"/productos/TB_triumph1.webp","alt":"Trombone Tenor Victory VTRB-TSGL203"}]'::jsonb, 0::numeric, 0::integer, 'MiKet Store'::text, '2026-08-26'::date),
    ('0000000000034'::text, 'Melodica Hohner Airboard C944014 32 Key Carbon'::text, 'Melódica Hohner AirBoard Carbon C944014 de 32 teclas, diseñada para músicos modernos que buscan un instrumento portátil, ligero y expresivo. Su diseño inspirado en instrumentos de escenario combina la facilidad de interpretación de un teclado con la expresividad de los instrumentos de viento. Cuenta con una carcasa robusta de color negro tipo carbono, teclado de respuesta cómoda y una boquilla ergonómica que permite tocar de pie o en movimiento. Es ideal para educación musical, ensambles, práctica personal y presentaciones en vivo. Incluye estuche acolchado para transporte seguro.'::text, 378100::numeric, 8::integer, 'Melódicas'::text, 5::numeric, '[{"nombre":"Melódica de 32 teclas"},{"nombre":"Rango tonal desde Fa hasta Do"},{"nombre":"Diseño AirBoard Carbon de apariencia moderna"},{"nombre":"Cuerpo ligero y resistente"}]'::jsonb, '[{"url":"/productos/s-l1600.webp","alt":"Melodica Hohner Airboard Carbon C944014 32"},{"url":"/productos/WhiteAirboard-5.webp","alt":"Melodica Hohner Airboard Carbon C944014 32"}]'::jsonb, 0::numeric, 0::integer, 'MiKet Store'::text, '2026-08-26'::date),
    ('0000000000035'::text, 'Aerofono Digital Roland AE-05'::text, 'Aerófono digital Roland AE-05 GO:LIVECAST, un instrumento de viento electrónico portátil diseñado para principiantes, estudiantes y músicos que desean explorar una amplia variedad de sonidos utilizando una digitación similar a la de instrumentos acústicos tradicionales. Incorpora tecnología SuperNATURAL de Roland, conectividad Bluetooth MIDI y audio, altavoz integrado y una gran selección de sonidos de saxofón, flauta, clarinete, trompeta, violín y sintetizadores. Su diseño ligero y compacto facilita la práctica en cualquier lugar, mientras que la aplicación Aerophone GO Plus amplía las posibilidades de aprendizaje e interpretación.'::text, 3231000::numeric, 7::integer, 'Aerófonos digitales'::text, 10::numeric, '[{"nombre":"Más de 50 sonidos integrados de instrumentos acústicos y electrónicos"},{"nombre":"Tecnología de sonido Roland SuperNATURAL"},{"nombre":"Boquilla sensible a la respiración y articulación"},{"nombre":"Conectividad Bluetooth MIDI y Bluetooth Audio"},{"nombre":"Salida para auriculares de 3.5 mm y Puerto USB para conexión con ordenador y dispositivos compatibles"},{"nombre":"Compatible con aplicación Aerophone GO Plus"},{"nombre":"Funcionamiento mediante baterías o adaptador de corriente"}]'::jsonb, '[{"url":"/productos/aerofono-digital-roland-go-ae-05-the-music-site-1.webp","alt":"Aerofono Digital Roland AE-05"}]'::jsonb, 0::numeric, 0::integer, 'MiKet Store'::text, '2026-08-26'::date),
    ('0000000000036'::text, 'Trompeta Victory VTRP-TSGL Triumph Series Gold Lacquer'::text, 'Trompeta Victory VTRP-TSGL perteneciente a la serie Triumph, diseñada para músicos que buscan un instrumento con excelente respuesta, proyección y fiabilidad. Afinada en Sib (Bb), combina una construcción robusta en latón con un elegante acabado Gold Lacquer que favorece tanto la estética como la durabilidad. Su diseño permite una emisión clara, articulaciones precisas y una respuesta equilibrada en todos los registros, convirtiéndola en una opción adecuada para estudiantes avanzados, bandas sinfónicas, agrupaciones de jazz y músicos en formación profesional.'::text, 3505500::numeric, 10::integer, 'Trompetas'::text, 5::numeric, '[{"nombre":"Trompeta afinada en Sib (Bb)"},{"nombre":"Serie Triumph Professional"},{"nombre":"Construcción en latón de alta resistencia"},{"nombre":"Acabado Gold Lacquer (lacado dorado)"},{"nombre":"Incluye boquilla original"}]'::jsonb, '[{"url":"/productos/trompeta-victory-vtrp-tsgl-triumph-series-gold-lacquer-the-music-site-1.webp","alt":"Trompeta Victory VTRP-TSGL Triumph Series Gold Lacquer"},{"url":"/productos/trompeta-victory-vtrp-tsgl-triumph-series-gold-lacquer-the-music-site-2.webp","alt":"Trompeta Victory VTRP-TSGL Triumph Series Gold Lacquer"}]'::jsonb, 0::numeric, 0::integer, 'MiKet Store'::text, '2026-08-26'::date)
)
INSERT INTO products (
  sku, name, description, price, stock, category_id, image_url,
  discount_percent, specifications, images, average_rating, total_reviews,
  seller_name, created_at
)
SELECT p.sku, p.name, p.description, p.price, p.stock, c.id, p.images -> 0 ->> 'url',
       p.discount_percent, p.specifications, p.images, p.average_rating, p.total_reviews,
       p.seller_name, p.created_at
FROM demo_products p
JOIN categories c ON c.name = p.category_name
ON CONFLICT (sku) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  price = EXCLUDED.price,
  stock = EXCLUDED.stock,
  category_id = EXCLUDED.category_id,
  image_url = EXCLUDED.image_url,
  discount_percent = EXCLUDED.discount_percent,
  specifications = EXCLUDED.specifications,
  images = EXCLUDED.images,
  average_rating = EXCLUDED.average_rating,
  total_reviews = EXCLUDED.total_reviews,
  seller_name = EXCLUDED.seller_name;

INSERT INTO users (
  first_name, last_name, email, phone, document_type, document_number,
  birth_date, hired_at, password_hash, role_id, status
)
SELECT demo.first_name, demo.last_name, demo.email, demo.phone,
       demo.document_type, demo.document_number, demo.birth_date, demo.hired_at,
       'demo-hash-no-autenticable', roles.id, 'active'
FROM (VALUES
  ('Cliente', 'Demostración', 'andrestafursoto41@gmail.com', '3000000001', 'CC', 'DEMO-CLIENT-001', '1998-05-12'::date, NULL::date, 'cliente'),
  ('Administrador', 'Demostración', 'tafursotoandres32@gmail.com', '3000000002', 'CC', 'DEMO-ADMIN-001', '1995-03-20'::date, '2026-01-10'::date, 'administrador')
) AS demo(first_name, last_name, email, phone, document_type, document_number, birth_date, hired_at, role_name)
JOIN roles ON roles.name = demo.role_name
ON CONFLICT (email) DO NOTHING;

INSERT INTO addresses (
  id, user_id, city, locality, neighborhood, street_type,
  street_number, unit_number, complement, is_default
)
VALUES (
  '20000000-0000-4000-8000-000000000001',
  (SELECT id FROM users WHERE email = 'andrestafursoto41@gmail.com'),
  'Bogotá', 'Centro', 'Barrio Demo', 'Carrera', '24', '45-18', 'Apto 302', true
)
ON CONFLICT (id) DO UPDATE SET
  user_id = EXCLUDED.user_id,
  city = EXCLUDED.city,
  locality = EXCLUDED.locality,
  neighborhood = EXCLUDED.neighborhood,
  street_type = EXCLUDED.street_type,
  street_number = EXCLUDED.street_number,
  unit_number = EXCLUDED.unit_number,
  complement = EXCLUDED.complement,
  is_default = EXCLUDED.is_default;

INSERT INTO sales (
  id, order_number, customer_id, employee_id, sale_type, status, total, invoice_requested, created_at
)
VALUES
  ('10000000-0000-4000-8000-000000000041', 'MK-20261002-900041', (SELECT id FROM users WHERE email = 'andrestafursoto41@gmail.com'), NULL, 'online', 'paid', 17425000, true, '2026-10-02T15:20:00Z'),
  ('10000000-0000-4000-8000-000000000040', 'MK-20261001-900040', NULL, (SELECT id FROM users WHERE email = 'tafursotoandres32@gmail.com'), 'pos', 'pending_payment', 4590000, false, '2026-10-01T18:10:00Z')
ON CONFLICT (id) DO UPDATE SET
  order_number = EXCLUDED.order_number,
  customer_id = EXCLUDED.customer_id,
  employee_id = EXCLUDED.employee_id,
  sale_type = EXCLUDED.sale_type,
  status = EXCLUDED.status,
  total = EXCLUDED.total,
  invoice_requested = EXCLUDED.invoice_requested;

DELETE FROM sale_items
WHERE sale_id IN ('10000000-0000-4000-8000-000000000041', '10000000-0000-4000-8000-000000000040');
INSERT INTO sale_items (sale_id, product_id, quantity, unit_price, subtotal)
SELECT demo.sale_id, products.id, demo.quantity, demo.unit_price, demo.unit_price * demo.quantity
FROM (VALUES
  ('10000000-0000-4000-8000-000000000041'::uuid, '0000000000017', 1, 17390000::numeric),
  ('10000000-0000-4000-8000-000000000040'::uuid, '0000000000019', 1, 1590000::numeric),
  ('10000000-0000-4000-8000-000000000040'::uuid, '0000000000009', 1, 3000000::numeric)
) AS demo(sale_id, sku, quantity, unit_price)
JOIN products ON products.sku = demo.sku;

DELETE FROM payments
WHERE sale_id IN ('10000000-0000-4000-8000-000000000041', '10000000-0000-4000-8000-000000000040');
INSERT INTO payments (sale_id, method, amount, status) VALUES
  ('10000000-0000-4000-8000-000000000041', 'Tarjeta débito o crédito', 17425000, 'paid'),
  ('10000000-0000-4000-8000-000000000040', 'Efectivo', 1590000, 'pending'),
  ('10000000-0000-4000-8000-000000000040', 'Transferencia bancaria', 3000000, 'pending');

INSERT INTO customer_orders (sale_id, delivery_address_id, delivery_fee, status)
VALUES ('10000000-0000-4000-8000-000000000041', '20000000-0000-4000-8000-000000000001', 35000, 'preparing')
ON CONFLICT (sale_id) DO UPDATE SET
  delivery_address_id = EXCLUDED.delivery_address_id,
  delivery_fee = EXCLUDED.delivery_fee,
  status = EXCLUDED.status;

INSERT INTO electronic_invoices (sale_id, prefix, invoice_number, cufe, status, issued_at, validated_at)
VALUES ('10000000-0000-4000-8000-000000000041', 'MK', '000041', 'CUFE-DEMO-2026-0041', 'validated', '2026-10-02T15:22:00Z', '2026-10-02T15:23:00Z')
ON CONFLICT (sale_id) DO UPDATE SET
  prefix = EXCLUDED.prefix,
  invoice_number = EXCLUDED.invoice_number,
  cufe = EXCLUDED.cufe,
  status = EXCLUDED.status,
  issued_at = EXCLUDED.issued_at,
  validated_at = EXCLUDED.validated_at;
