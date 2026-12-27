-- Nouvelle installation propre : cette migration efface volontairement les données métier existantes.
TRUNCATE TABLE correction_log, allocations, order_lines, orders, contributions, employees, products RESTART IDENTITY CASCADE;
CREATE TABLE IF NOT EXISTS app_users (
 id BIGSERIAL PRIMARY KEY,
 username TEXT NOT NULL UNIQUE,
 password_hash TEXT NOT NULL,
 active BOOLEAN NOT NULL DEFAULT TRUE,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
TRUNCATE TABLE app_users RESTART IDENTITY;
ALTER TABLE contributions ADD COLUMN IF NOT EXISTS created_by BIGINT REFERENCES app_users(id) ON DELETE SET NULL;
INSERT INTO employees(first_name,last_name) SELECT 'Fermier '||n,'' FROM generate_series(1,10) n;
INSERT INTO products(name,category,unit_price) VALUES
('Patates','Fruits & légumes',4),('Laitue','Fruits & légumes',4),('Oignon','Fruits & légumes',4),
('Tomates','Fruits & légumes',4),('Fraises','Fruits & légumes',4),('Lait','Produits laitiers',4),
('Mozzarella','Produits laitiers',4),('Fromage en tranches','Produits laitiers',4),
('Beurre','Produits laitiers',4),('Farine de blé','Produits laitiers',4),
('Bacon','Viandes',5),('Jambon de Parme','Viandes',5),('Steak cru','Viandes',5),
('Pepperoni','Viandes',5),('Tenders de poulet','Viandes',5)
ON CONFLICT(name) DO NOTHING;
