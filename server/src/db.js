import pg from 'pg';
import { config } from './config.js';

// numeric / bigint ให้เป็น number ใน JS (ค่าที่ได้เป็นสถิติรวม ไม่เกินช่วง safe integer)
pg.types.setTypeParser(1700, (v) => (v === null ? null : Number.parseFloat(v)));
pg.types.setTypeParser(20, (v) => (v === null ? null : Number.parseInt(v, 10)));
// DATE คืนเป็นข้อความ YYYY-MM-DD ป้องกันปัญหา timezone
pg.types.setTypeParser(1082, (v) => v);

// ทุก session เป็น READ ONLY และมี statement_timeout ป้องกันคิวรีค้างบนฐานโรงพยาบาล
export const pool = new pg.Pool({
  max: 4,
  idleTimeoutMillis: 30000,
  application_name: 'opd_wait_dashboard',
  options: `-c default_transaction_read_only=on -c statement_timeout=${config.statementTimeoutMs} -c search_path=${config.schema},public`,
});

export async function query(sql, params = []) {
  const res = await pool.query(sql, params);
  return res.rows;
}
