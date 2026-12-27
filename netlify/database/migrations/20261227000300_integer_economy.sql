-- L'économie RP n'accepte que des quantités et des montants entiers.
-- Les anciennes valeurs décimales sont arrondies à l'entier le plus proche.
ALTER TABLE products ALTER COLUMN unit_price TYPE BIGINT USING ROUND(unit_price)::BIGINT;
ALTER TABLE contributions ALTER COLUMN quantity TYPE BIGINT USING GREATEST(1, ROUND(quantity)::BIGINT);
ALTER TABLE orders ALTER COLUMN total TYPE BIGINT USING ROUND(total)::BIGINT;
ALTER TABLE order_lines ALTER COLUMN quantity TYPE BIGINT USING GREATEST(1, ROUND(quantity)::BIGINT);
ALTER TABLE order_lines ALTER COLUMN unit_price TYPE BIGINT USING ROUND(unit_price)::BIGINT;
ALTER TABLE order_lines ALTER COLUMN line_total TYPE BIGINT USING ROUND(line_total)::BIGINT;
ALTER TABLE allocations ALTER COLUMN quantity TYPE BIGINT USING ROUND(quantity)::BIGINT;
ALTER TABLE allocations ALTER COLUMN revenue_share TYPE BIGINT USING ROUND(revenue_share)::BIGINT;
ALTER TABLE correction_log ALTER COLUMN old_quantity TYPE BIGINT USING ROUND(old_quantity)::BIGINT;
ALTER TABLE correction_log ALTER COLUMN new_quantity TYPE BIGINT USING ROUND(new_quantity)::BIGINT;

-- Reconstitue les parts de CA en entiers, sans perte ni création d'argent.
WITH ranked AS (
 SELECT a.id, l.line_total, COUNT(*) OVER (PARTITION BY a.order_line_id) AS n,
        ROW_NUMBER() OVER (PARTITION BY a.order_line_id ORDER BY a.employee_id, a.id) AS rn
 FROM allocations a JOIN order_lines l ON l.id=a.order_line_id
), shares AS (
 SELECT id, (line_total / n) + CASE WHEN rn <= (line_total % n) THEN 1 ELSE 0 END AS amount
 FROM ranked
)
UPDATE allocations a SET revenue_share=s.amount FROM shares s WHERE s.id=a.id;
UPDATE orders o SET total=COALESCE((SELECT SUM(l.line_total) FROM order_lines l WHERE l.order_id=o.id),0);
