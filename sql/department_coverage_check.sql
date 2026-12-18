-- ตรวจว่าแต่ละแผนกผ่านขั้นตอน OPD ปกติ (คัดกรอง -> แพทย์ -> ห้องยา) มากน้อยแค่ไหน
-- ใช้เลือกแผนกที่ควรกันออกจาก KPI ระยะเวลารอคอย (EXCLUDE_DEPCODES ใน server/.env)
-- HOSxP XE 4 / PostgreSQL / อ่านอย่างเดียว / ได้เฉพาะจำนวนนับรายแผนก ไม่มีข้อมูลผู้ป่วย
-- แผนกใช้หลักเดียวกับแดชบอร์ด (TIME_MAPPING=xe4): service_time.service2_dep ถ้าว่างใช้ ovst.main_dep
-- ช่วงวันที่: แก้ที่ CTE prm ที่เดียว

WITH prm AS (
  SELECT CURRENT_DATE - 30 AS d_from, CURRENT_DATE AS d_to
),
er AS (
  SELECT DISTINCT e.vn::text AS vn
  FROM er_regist e
  JOIN ovst o ON o.vn::text = e.vn::text
  CROSS JOIN prm
  WHERE o.vstdate BETWEEN prm.d_from AND prm.d_to
),
v AS (
  SELECT
    COALESCE(NULLIF(btrim(svt.service2_dep::text), ''), NULLIF(btrim(o.main_dep::text), ''), 'UNKNOWN') AS depcode,
    NULLIF(NULLIF(btrim(svt.service1::text), ''), '00:00:00') IS NOT NULL AS has_screen,
    NULLIF(NULLIF(btrim(svt.service2::text), ''), '00:00:00') IS NOT NULL AS has_doctor,
    (NULLIF(NULLIF(btrim(svt.service5::text), ''), '00:00:00') IS NOT NULL
      OR NULLIF(NULLIF(btrim(svt.service7::text), ''), '00:00:00') IS NOT NULL) AS has_rx
  FROM ovst o
  CROSS JOIN prm
  LEFT JOIN service_time svt ON svt.vn::text = o.vn::text
  LEFT JOIN er ON er.vn = o.vn::text
  WHERE o.vstdate BETWEEN prm.d_from AND prm.d_to
    AND er.vn IS NULL
),
d AS (
  SELECT depcode::text AS depcode, MAX(department) AS department
  FROM kskdepartment
  GROUP BY depcode
)
SELECT
  v.depcode,
  d.department,
  COUNT(*) AS visits,
  ROUND(100.0 * COUNT(*) FILTER (WHERE v.has_screen) / COUNT(*), 1) AS pct_screen,
  ROUND(100.0 * COUNT(*) FILTER (WHERE v.has_doctor) / COUNT(*), 1) AS pct_doctor,
  ROUND(100.0 * COUNT(*) FILTER (WHERE v.has_rx) / COUNT(*), 1) AS pct_rx,
  ROUND(100.0 * COUNT(*) FILTER (WHERE v.has_screen AND v.has_doctor) / COUNT(*), 1) AS pct_screen_doctor,
  CASE
    WHEN COUNT(*) FILTER (WHERE v.has_screen AND v.has_doctor) < 0.3 * COUNT(*) THEN 'ควรกันออก'
    WHEN COUNT(*) FILTER (WHERE v.has_screen AND v.has_doctor) < 0.6 * COUNT(*) THEN 'พิจารณา'
    ELSE 'เก็บไว้'
  END AS suggestion
FROM v
LEFT JOIN d ON d.depcode = v.depcode
GROUP BY v.depcode, d.department
HAVING COUNT(*) >= 10
ORDER BY pct_screen_doctor, visits DESC, v.depcode;
