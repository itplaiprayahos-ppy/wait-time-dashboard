// ตัวช่วยจัดรูปแบบและเรียก API

export const COLORS = {
  series: '#257de0',
  seriesSoft: '#b6d5f8',
  good: '#0aac23',
  pass: '#84c98f',
  warning: '#fbb315',
  serious: '#f18a59',
  critical: '#dc3c3d',
  grid: '#e7e7e7',
  axis: '#c2c2c2',
  ink2: '#666666',
};

export const STAGES = [
  { key: 'avg_wait_screen_min', label: 'รอซักประวัติ', wait: true },
  { key: 'avg_screening_min', label: 'ซักประวัติ' },
  { key: 'avg_wait_doctor_min', label: 'รอพบแพทย์', wait: true },
  { key: 'avg_doctor_exam_min', label: 'พบแพทย์' },
  { key: 'avg_pharmacy_min', label: 'รอรับยา', wait: true },
];

export const BOTTLENECK_LABEL = {
  wait_doctor: 'รอเข้าพบแพทย์',
  pharmacy: 'รอจัดยา/รับยา',
  wait_screen: 'รอซักประวัติ/ทำบัตร',
};

export const STATUS = {
  pass: { label: 'ผ่านเกณฑ์', icon: '✓', color: COLORS.good },
  watch: { label: 'เฝ้าระวัง', icon: '!', color: COLORS.warning },
  over: { label: 'เกินเกณฑ์', icon: '✕', color: COLORS.critical },
};

const nf1 = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 0 });
export const fmt = (v, digits = 1) =>
  v === null || v === undefined || Number.isNaN(v) ? '–' : (digits === 0 ? nf0 : nf1).format(v);
export const fmtPct = (v) => (v === null || v === undefined ? '–' : `${nf1.format(v)}%`);

export const thDate = (s, opts = { day: 'numeric', month: 'short', year: '2-digit' }) =>
  s ? new Date(`${s}T00:00:00`).toLocaleDateString('th-TH', opts) : '';

export const thMonth = (ym) =>
  new Date(`${ym}-01T00:00:00`).toLocaleDateString('th-TH', { month: 'short', year: '2-digit' });

export const ymd = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function presetRange(key) {
  const today = new Date();
  const back = (n) => {
    const d = new Date(today);
    d.setDate(d.getDate() - n);
    return d;
  };
  switch (key) {
    case 'today':
      return { from: ymd(today), to: ymd(today) };
    case '7d':
      return { from: ymd(back(6)), to: ymd(today) };
    case '30d':
      return { from: ymd(back(29)), to: ymd(today) };
    case 'mtd':
      return { from: ymd(new Date(today.getFullYear(), today.getMonth(), 1)), to: ymd(today) };
    case '90d':
      return { from: ymd(back(89)), to: ymd(today) };
    default:
      return null;
  }
}

export async function getJson(url) {
  const res = await fetch(url);
  let body = null;
  try {
    body = await res.json();
  } catch {
    /* ignore */
  }
  if (!res.ok) throw new Error(body?.error || `เรียก API ไม่สำเร็จ (${res.status})`);
  return body;
}
