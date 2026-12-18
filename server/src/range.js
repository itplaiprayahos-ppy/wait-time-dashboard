const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const badRequest = (msg) => Object.assign(new Error(msg), { status: 400 });

const parse = (s) => {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? null : d;
};

/** ตรวจช่วงวันที่ (YYYY-MM-DD, ค.ศ.) และจำกัดจำนวนวันต่อการเรียก */
export function validateRange(from, to, maxDays) {
  const f = parse(from);
  const t = parse(to);
  if (!f || !t) throw badRequest('ต้องระบุ from และ to เป็นรูปแบบ YYYY-MM-DD (ค.ศ.)');
  if (f > t) throw badRequest('วันที่เริ่มต้นต้องไม่เกินวันที่สิ้นสุด');
  const days = Math.round((t - f) / 86400000) + 1;
  if (days > maxDays) throw badRequest(`ช่วงวันที่ยาวเกิน ${maxDays} วัน (เลือก ${days} วัน)`);
  return { from, to, days };
}
