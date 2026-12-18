-- ตรวจว่า lab_head / xray_report มีคอลัมน์วันที่-เวลาใดบ้าง และบันทึกครบกี่ %
-- ใช้ตัดสินว่าจะจับเวลา "รอผลแลป / รอผลรังสี" ในแดชบอร์ดได้หรือไม่
-- HOSxP XE 4 / PostgreSQL / อ่านอย่างเดียว
-- ผลลัพธ์มีเฉพาะชื่อคอลัมน์ จำนวนนับ และ % ไม่มีค่าข้อมูลหรือข้อมูลผู้ป่วย
-- ไม่ต้องรู้ชื่อคอลัมน์ล่วงหน้า: แปลงแต่ละแถวเป็น jsonb แล้วนับเฉพาะคอลัมน์ที่ชื่อมี date/time
-- ช่วงวันที่: แก้ที่ CTE prm (ค่าเริ่มต้น 30 วันล่าสุด)

WITH prm AS (
  SELECT CURRENT_DATE - 30 AS d_from, CURRENT_DATE AS d_to
),
lab AS (
  SELECT 'lab_head' AS tbl, kv.key AS col,
         (kv.value <> 'null'::jsonb AND btrim(kv.value #>> '{}') NOT IN ('', '00:00:00')) AS filled
  FROM lab_head l
  CROSS JOIN prm
  CROSS JOIN LATERAL jsonb_each(to_jsonb(l)) kv
  WHERE l.order_date BETWEEN prm.d_from AND prm.d_to
    AND kv.key ~* '(date|time)'
),
xr AS (
  SELECT 'xray_report' AS tbl, kv.key AS col,
         (kv.value <> 'null'::jsonb AND btrim(kv.value #>> '{}') NOT IN ('', '00:00:00')) AS filled
  FROM xray_report x
  CROSS JOIN prm
  CROSS JOIN LATERAL jsonb_each(to_jsonb(x)) kv
  WHERE x.request_date BETWEEN prm.d_from AND prm.d_to
    AND kv.key ~* '(date|time)'
)
SELECT tbl, col,
       COUNT(*) AS rows_,
       COUNT(*) FILTER (WHERE filled) AS filled_rows,
       ROUND(100.0 * COUNT(*) FILTER (WHERE filled) / COUNT(*), 1) AS pct_filled
FROM (SELECT * FROM lab UNION ALL SELECT * FROM xr) t
GROUP BY tbl, col
ORDER BY tbl, col;
