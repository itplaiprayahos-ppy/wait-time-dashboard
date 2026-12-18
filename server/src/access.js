// จำกัดผู้เข้าถึงแดชบอร์ด: รายการ IP ที่อนุญาต และ/หรือ รหัสผ่านแบบ HTTP Basic
// ตั้งค่าใน server/.env (ไม่ตั้ง = ไม่จำกัด เหมือนเดิม)
import crypto from 'node:crypto';

/** "::ffff:192.168.1.5" -> "192.168.1.5", "::1" -> "127.0.0.1" */
export function normalizeIp(ip) {
  if (!ip) return '';
  if (ip === '::1') return '127.0.0.1';
  return ip.startsWith('::ffff:') ? ip.slice(7) : ip;
}

const ipv4ToInt = (ip) => {
  const p = ip.split('.');
  if (p.length !== 4 || p.some((x) => !/^\d{1,3}$/.test(x) || Number(x) > 255)) return null;
  return p.reduce((n, x) => n * 256 + Number(x), 0);
};

/**
 * แปลง "192.168.10.0/24, 10.0.0.5" เป็นรายการช่วง IPv4
 * ค่าที่อ่านไม่ออกจะถูกส่งกลับใน invalid เพื่อแจ้งตอนเริ่มระบบ (ไม่ทิ้งเงียบ)
 */
export function parseAllowList(text) {
  const rules = [];
  const invalid = [];
  for (const raw of (text || '').split(',')) {
    const item = raw.trim();
    if (!item) continue;
    const [ip, bitsText] = item.split('/');
    const base = ipv4ToInt(ip);
    const bits = bitsText === undefined ? 32 : Number(bitsText);
    if (base === null || !Number.isInteger(bits) || bits < 0 || bits > 32) {
      invalid.push(item);
      continue;
    }
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    rules.push({ net: (base & mask) >>> 0, mask });
  }
  return { rules, invalid };
}

export function ipAllowed(ip, rules) {
  const n = ipv4ToInt(normalizeIp(ip));
  if (n === null) return false;
  if (n >>> 24 === 127) return true; // เครื่องตัวเองเข้าได้เสมอ
  return rules.some((r) => ((n & r.mask) >>> 0) === r.net);
}

const sameText = (a, b) => {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
};

export function basicAuthOk(header, user, password) {
  const m = /^Basic\s+(.+)$/i.exec(header || '');
  if (!m) return false;
  const decoded = Buffer.from(m[1], 'base64').toString('utf8');
  const i = decoded.indexOf(':');
  if (i < 0) return false;
  // ตรวจทั้งสองค่าเสมอ ไม่หยุดกลางทาง
  const okUser = sameText(decoded.slice(0, i), user);
  const okPass = sameText(decoded.slice(i + 1), password);
  return okUser && okPass;
}

/** middleware: ตรวจ IP ก่อน แล้วค่อยตรวจรหัสผ่าน (ถ้าตั้งไว้) */
export function accessControl({ allowIps = '', user = '', password = '' } = {}) {
  const { rules, invalid } = parseAllowList(allowIps);
  const ipOn = rules.length > 0;
  const authOn = Boolean(user && password);
  return {
    invalid,
    summary: { ip_limit: ipOn, password: authOn },
    middleware(req, res, next) {
      if (ipOn && !ipAllowed(req.socket.remoteAddress, rules)) {
        res.status(403).type('text/plain; charset=utf-8').send('ไม่อนุญาตให้เข้าถึงจากเครื่องนี้');
        return;
      }
      if (authOn && !basicAuthOk(req.headers.authorization, user, password)) {
        res.set('WWW-Authenticate', 'Basic realm="OPD dashboard", charset="UTF-8"');
        res.status(401).type('text/plain; charset=utf-8').send('ต้องเข้าสู่ระบบ');
        return;
      }
      next();
    },
  };
}
