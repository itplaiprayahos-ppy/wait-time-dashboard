import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { query, pool } from './db.js';
import { loadSchema } from './schema.js';
import {
  overviewSql,
  departmentSql,
  hourlySql,
  dailySql,
  groupSql,
  schemaCheckSql,
  dataRangeSql,
  features,
  paymentEnabled,
  labTimingEnabled,
  serviceTimingSql,
  servicePairSql,
} from './sql.js';
import { buildDashboard } from './aggregate.js';
import { validateRange } from './range.js';
import { accessControl } from './access.js';

const app = express();
app.use(cors());
app.disable('x-powered-by');

// จำกัดผู้เข้าถึง (ALLOW_IPS / DASHBOARD_USER + DASHBOARD_PASSWORD ใน .env) ใช้กับทุกหน้าและทุก API
// ค่าเริ่มต้น: ไม่จำกัด ทุกเครื่องในเครือข่ายเปิดได้
const access = accessControl({
  allowIps: process.env.ALLOW_IPS,
  user: process.env.DASHBOARD_USER,
  password: process.env.DASHBOARD_PASSWORD,
});
if (access.invalid.length) console.warn('ALLOW_IPS มีค่าที่อ่านไม่ออก (ข้ามไป):', access.invalid.join(', '));
console.log('การจำกัดผู้เข้าถึง:', access.summary);
app.use(access.middleware);

// ---------- memory cache (ลดภาระฐานข้อมูล HIS ตามข้อแนะนำ 30-60 วินาที) ----------
const cache = new Map();
async function cached(key, fn) {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.exp > now) return hit.value;
  const value = fn();
  cache.set(key, { exp: now + config.cacheTtlSec * 1000, value });
  try {
    return await value;
  } catch (e) {
    cache.delete(key);
    throw e;
  }
}

const thresholds = () => ({
  target_min: config.targetMin,
  good_min: config.goodMin,
  warn_max_min: config.warnMaxMin,
  max_valid_min: config.maxValidMin,
});

app.get('/api/health', async (_req, res) => {
  try {
    await query('SELECT 1');
    res.json({ ok: true });
  } catch (e) {
    res.status(503).json({ ok: false, error: e.message });
  }
});

app.get('/api/config', async (_req, res, next) => {
  try {
    const s = await loadSchema();
    res.json({
      thresholds: thresholds(),
      mapping: { name: config.mappingName, columns: config.mapping },
      features: features(s),
      max_range_days: config.maxRangeDays,
    });
  } catch (e) {
    next(e);
  }
});

app.get('/api/dashboard', async (req, res, next) => {
  try {
    const { from, to } = validateRange(req.query.from, req.query.to, config.maxRangeDays);
    const data = await cached(`dash:${from}:${to}`, async () => {
      const s = await loadSchema();
      const p = [from, to];
      const [ov, departments, hourly, daily, groups] = await Promise.all([
        query(overviewSql(s), p),
        query(departmentSql(s), p),
        query(hourlySql(s), p),
        query(dailySql(s), p),
        query(groupSql(s), p),
      ]);
      return {
        start_date: from,
        end_date: to,
        generated_at: new Date().toISOString(),
        thresholds: thresholds(),
        mapping: config.mappingName,
        payment_enabled: paymentEnabled(s),
        lab_timing_enabled: labTimingEnabled(s),
        ...buildDashboard({ overview: ov[0], departments, hourly, daily, groups }, config),
      };
    });
    res.json(data);
  } catch (e) {
    next(e);
  }
});

// ส่วนที่ 0.1 : ตรวจโครงสร้าง service_time (ข้อมูลโครงสร้าง + จำนวนนับเท่านั้น ไม่มีข้อมูลผู้ป่วย)
app.get('/api/schema-check', async (_req, res, next) => {
  try {
    const s = await loadSchema(true);
    const { cols, sql } = schemaCheckSql(s);
    const [counts] = await query(sql);
    const [range] = await query(dataRangeSql);
    const used = cols.filter((c) => counts[c] > 0);
    const timing = used.length ? await query(serviceTimingSql(s, used)) : [];
    const pairSql = servicePairSql(s, timing.map((t) => t.col));
    const pairs = pairSql ? await query(pairSql) : [];
    const n = (c) => counts[c] ?? 0;
    const stdScore = n('service2') + n('service7');
    const extScore = n('service11') + n('service12') + n('service19');
    res.json({
      schema: config.schema,
      current_mapping: config.mappingName,
      suggested_mapping:
        n('service4') === 0 && features(s).ovst_service_time
          ? 'xe4'
          : extScore > stdScore
            ? 'extended'
            : 'standard',
      data_range: range,
      service_time_columns_checked: cols,
      counts_last_14_days: counts,
      timing_last_14_days: timing,
      pair_order_last_14_days: pairs,
      mapping_columns: config.mapping,
      features: features(s),
      tables: Object.fromEntries(
        Object.entries(s.tables).map(([t, c]) => [t, Object.keys(c).length]),
      ),
      column_types: {
        'ovst.vn': s.tables.ovst?.vn ?? null,
        'ovst.vsttime': s.tables.ovst?.vsttime ?? null,
        'service_time.vn': s.tables.service_time?.vn ?? null,
        ...Object.fromEntries(cols.map((c) => [`service_time.${c}`, s.tables.service_time[c]])),
        'rx_stat.vn': s.tables.rx_stat?.vn ?? null,
        'rx_stat.dispense_datetime': s.tables.rx_stat?.dispense_datetime ?? null,
      },
    });
  } catch (e) {
    next(e);
  }
});

// เสิร์ฟหน้าเว็บที่ build แล้ว (client/dist) จากพอร์ตเดียวกัน
const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(here, '../../client/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  const status = err.status || 500;
  if (status >= 500) console.error('[api]', err.message);
  res.status(status).json({ error: err.message });
});

const server = app.listen(config.port, () => {
  console.log(`OPD wait-time API: http://localhost:${config.port}  (mapping=${config.mappingName})`);
});

const shutdown = () => server.close(() => pool.end().then(() => process.exit(0)));
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
