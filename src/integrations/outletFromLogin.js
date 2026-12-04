import { normalizeOutletCode } from '../storage/outletContext.js';

const CODE_KEYS = ['outlet_code', 'outletcode', 'outlet-code', 'kode_outlet', 'kodeoutlet'];
const INNER_KEYS = ['code', 'outlet_code', 'outletcode', 'kode', 'kode_outlet'];
const MAX_DEPTH = 6;

function lower(key) { return String(key).toLowerCase(); }

function codeFromValue(value) {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, inner] of Object.entries(value)) {
      if (INNER_KEYS.includes(lower(key)) && typeof inner === 'string') return inner;
    }
  }
  return null;
}

// Mencari kode outlet di respons login POS tanpa mengandalkan satu bentuk tertentu.
// Mengembalikan daftar kode unik yang valid (kosong bila tidak ditemukan).
export function extractOutletCodes(payload) {
  // Bentuk respons login POS yang sebenarnya: outlet pengguna ada di user.staff_.branch_code.
  // (branch_code lain, mis. gudang di branch_.warehouse_, sengaja tidak dipakai.)
  const direct = payload?.user?.staff_?.branch_code;
  if (typeof direct === 'string') {
    try { return [normalizeOutletCode(direct)]; } catch { /* lanjut ke pencarian umum */ }
  }
  const found = [];
  const visit = (node, depth) => {
    if (!node || typeof node !== 'object' || depth > MAX_DEPTH) return;
    if (Array.isArray(node)) { for (const item of node) visit(item, depth + 1); return; }
    for (const [key, value] of Object.entries(node)) {
      const name = lower(key);
      if (CODE_KEYS.includes(name) && typeof value === 'string') {
        found.push(value);
      } else if (name === 'outlet') {
        const code = codeFromValue(value);
        if (code) found.push(code);
        else visit(value, depth + 1);
      } else if (name === 'outlets' || name === 'outlet_list' || name === 'outletlist') {
        if (Array.isArray(value)) {
          for (const item of value) {
            const code = codeFromValue(item);
            if (code) found.push(code); else visit(item, depth + 1);
          }
        }
      } else {
        visit(value, depth + 1);
      }
    }
  };
  visit(payload, 0);
  const unique = [];
  for (const raw of found) {
    try {
      const code = normalizeOutletCode(raw);
      if (!unique.includes(code)) unique.push(code);
    } catch { /* abaikan nilai yang bukan kode outlet valid */ }
  }
  return unique;
}

export function extractOutletName(payload) {
  const name = payload?.user?.staff_?.branch_?.branch_name;
  return typeof name === 'string' && name.trim() ? name.trim().slice(0, 100) : null;
}
