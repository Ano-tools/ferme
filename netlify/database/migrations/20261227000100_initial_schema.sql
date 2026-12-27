CREATE TABLE IF NOT EXISTS employees (
 id BIGSERIAL PRIMARY KEY, first_name TEXT NOT NULL, last_name TEXT NOT NULL DEFAULT '',
 active BOOLEAN NOT NULL DEFAULT TRUE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS products (
 id BIGSERIAL PRIMARY KEY, name TEXT NOT NULL UNIQUE, category TEXT NOT NULL,
 unit_price NUMERIC(12,2) NOT NULL DEFAULT 0, active BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE TABLE IF NOT EXISTS contributions (
 id BIGSERIAL PRIMARY KEY, employee_id BIGINT NOT NULL REFERENCES employees(id),
 product_id BIGINT NOT NULL REFERENCES products(id), quantity NUMERIC(14,2) NOT NULL CHECK(quantity>0),
 note TEXT, source TEXT NOT NULL DEFAULT 'manual', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS orders (
 id BIGSERIAL PRIMARY KEY, customer TEXT NOT NULL, order_date DATE NOT NULL,
 total NUMERIC(14,2) NOT NULL DEFAULT 0, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS order_lines (
 id BIGSERIAL PRIMARY KEY, order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
 product_id BIGINT NOT NULL REFERENCES products(id), quantity NUMERIC(14,2) NOT NULL,
 unit_price NUMERIC(12,2) NOT NULL, line_total NUMERIC(14,2) NOT NULL
);
CREATE TABLE IF NOT EXISTS allocations (
 id BIGSERIAL PRIMARY KEY, order_line_id BIGINT NOT NULL REFERENCES order_lines(id) ON DELETE CASCADE,
 employee_id BIGINT NOT NULL REFERENCES employees(id), product_id BIGINT NOT NULL REFERENCES products(id),
 quantity NUMERIC(14,2) NOT NULL, revenue_share NUMERIC(14,2) NOT NULL
);
INSERT INTO employees(first_name,last_name)
SELECT 'Fermier '||n,'' FROM generate_series(1,10) n
WHERE NOT EXISTS (SELECT 1 FROM employees);
INSERT INTO products(name,category,unit_price) VALUES
('Patates','Fruits & légumes',4),('Laitue','Fruits & légumes',4),('Oignon','Fruits & légumes',4),
('Tomates','Fruits & légumes',4),('Fraises','Fruits & légumes',4),('Lait','Produits laitiers',4),
('Mozzarella','Produits laitiers',4),('Fromage en tranches','Produits laitiers',4),
('Beurre','Produits laitiers',4),('Farine de blé','Produits laitiers',4),
('Bacon','Viandes',5),('Jambon de Parme','Viandes',5),('Steak cru','Viandes',5),
('Pepperoni','Viandes',5),('Tenders de poulet','Viandes',5)
ON CONFLICT(name) DO NOTHING;
