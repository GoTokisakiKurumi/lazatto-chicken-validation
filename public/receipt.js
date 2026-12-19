// Template struk thermal 58 mm. Fungsi murni: menerima data yang SUDAH ada (hasil kalkulator
// asli, atau record riwayat tersimpan) dan menghasilkan HTML ter-escape. Tidak menghitung
// apa pun yang baru dan tidak mengubah data masukan.
import { dateLabel, esc, fmt, overallStatus, printedAtText, shiftLabel } from './print.js';

const GROUP_LABELS = { dadaPahaAtas: 'Dada/Paha Atas', pahaBawah: 'Paha Bawah', sayap: 'Sayap' };
const GROUPS = Object.keys(GROUP_LABELS);
const OVERALL_TEXT = { VALID: 'VALID', 'KURANG KETIK': 'KURANG KETIK', 'LEBIH KETIK': 'LEBIH KETIK', CAMPURAN: 'KURANG & LEBIH KETIK' };
const signed = (value) => (Number(value) > 0 ? `+${fmt(value)}` : fmt(value));

const line = '<div class="rc-line"></div>';
const kv = (label, value, cls = '') => `<div class="rc-row ${cls}"><span>${esc(label)}</span><span>${value}</span></div>`;
const title = (text) => `<div class="rc-title">${esc(text)}</div>`;

function head({ heading, outletCode, outletName, date, shift }) {
  const outlet = outletName || outletCode || '';
  return `
    <div class="rc-center rc-brand">LAZATTO CHICKEN</div>
    ${outlet ? `<div class="rc-center">${esc(outlet)}</div>` : ''}
    ${line}
    <div class="rc-center rc-heading">${esc(heading)}</div>
    ${line}
    ${kv('Tanggal', esc(dateLabel(date)), 'rc-wrap')}
    ${kv('Shift', esc(shiftLabel(shift)), 'rc-wrap')}
    ${line}`;
}

/** Struk sumber penjualan POS: nama menu dan qty saja (shift ALL = hasil agregasi). */
export function buildPosReceiptHtml({ outletCode, outletName, date, shift, menus, printedAt = printedAtText() }) {
  const list = [...(menus || [])].sort((a, b) => String(a.menuName).localeCompare(String(b.menuName), 'id'));
  const totalQty = list.reduce((total, menu) => total + (Number(menu.qty) || 0), 0);
  const body = list.length
    ? list.map((menu) => `<div class="rc-item"><span class="rc-name">${esc(menu.menuName || '(tanpa nama)')}</span><span class="rc-qty">${fmt(menu.qty)}</span></div>`).join('')
    : '<div class="rc-center">Tidak ada penjualan</div>';
  return `<article class="receipt receipt-pos">
    ${head({ heading: 'LAPORAN SUMBER POS', outletCode, outletName, date, shift })}
    ${String(shift).toUpperCase() === 'ALL' ? '<div class="rc-center rc-small">Gabungan Shift 1, 2, 3</div>' + line : ''}
    <div class="rc-item rc-bold"><span class="rc-name">MENU</span><span class="rc-qty">QTY</span></div>
    ${line}
    ${body}
    ${line}
    ${kv('Total menu', fmt(list.length), 'rc-bold')}
    ${kv('Total qty', fmt(totalQty), 'rc-bold')}
    ${line}
    <div class="rc-center rc-small">Dicetak ${esc(printedAt)}</div>
    <div class="rc-feed"></div>
  </article>`;
}

// Rincian POS Dada vs Paha Atas dari audit tersimpan (pieces per menu). Hanya ditampilkan bila
// jumlahnya sama persis dengan angka POS kelompok pada hasil kalkulasi; bila tidak, dihilangkan.
function posCutBreakdown(audit, row) {
  if (!Array.isArray(audit) || row.group !== 'dadaPahaAtas') return null;
  let dada = 0; let pahaAtas = 0;
  for (const item of audit) {
    dada += Number(item?.pieces?.dada) || 0;
    pahaAtas += Number(item?.pieces?.pahaAtas) || 0;
  }
  return dada + pahaAtas === Number(row.pos) ? { dada, pahaAtas } : null;
}

function groupValueRows(values) {
  return GROUPS.map((group) => kv(GROUP_LABELS[group], fmt(values?.[group]))).join('');
}

function nonZeroRows(values) {
  const rows = GROUPS.filter((group) => Number(values?.[group]) > 0).map((group) => kv(GROUP_LABELS[group], fmt(values[group]))).join('');
  return rows || kv('Tidak ada', '-');
}

/** Struk hasil closing. `result` = hasil kalkulator asli / record.result tersimpan. */
export function buildClosingReceiptHtml({
  outletCode, outletName, date, shift, result, production, opening, final, audit, overall,
  provisional = false, saved = false, savedAt = null, printedAt = printedAtText()
}) {
  const rows = Array.isArray(result?.rows) ? result.rows : [];
  const prod = production || result?.production || null;
  const status = overall || overallStatus(rows);
  const open = opening || Object.fromEntries(rows.map((row) => [row.group, row.opening]));
  const fin = final || Object.fromEntries(rows.map((row) => [row.group, row.final]));

  const productionBlock = prod ? `
    ${title('PRODUKSI')}
    ${kv('Kantong utuh digoreng', fmt(prod.wholeBags))}
    <div class="rc-sub">Bongkaran (${prod.dismantledPieces ? 'pcs' : 'kantong'})</div>
    ${nonZeroRows(prod.dismantledPieces || prod.dismantledBags)}
    <div class="rc-sub">Goreng tambahan (pcs)</div>
    ${nonZeroRows(prod.extraPieces)}
    <div class="rc-sub">Total digoreng (pcs)</div>
    ${groupValueRows(prod.fried)}` : `
    ${title('PRODUKSI')}
    ${kv('Total digoreng (pcs)', '')}
    ${rows.length ? rows.map((row) => kv(row.label || GROUP_LABELS[row.group] || 'Kelompok', fmt(row.fried))).join('') : kv('Rincian tidak tersimpan', '-')}`;

  const comparison = rows.length ? rows.map((row) => {
    const cut = posCutBreakdown(audit, row);
    return `
      <div class="rc-sub rc-upper">${esc(row.label || GROUP_LABELS[row.group] || 'Kelompok')}</div>
      ${cut ? `<div class="rc-small">POS: Dada ${fmt(cut.dada)} + Paha Atas ${fmt(cut.pahaAtas)}</div>` : ''}
      ${kv('Pakai fisik', fmt(row.physicalUse))}
      ${kv('Pakai POS', fmt(row.pos))}
      ${kv('Selisih', signed(row.difference), 'rc-bold')}
      ${kv('Status', esc(row.status || '-'), 'rc-bold')}`;
  }).join('<div class="rc-dots"></div>') : '<div class="rc-center">Rincian kalkulasi tidak tersedia</div>';

  const totals = result?.totals;
  return `<article class="receipt receipt-closing">
    ${head({ heading: 'HASIL CLOSING AYAM', outletCode, outletName, date, shift })}
    ${provisional ? '<div class="rc-box rc-small">Hasil sementara: ada menu POS belum teridentifikasi saat closing dibuat.</div>' : ''}
    ${title('STOK AWAL (pcs)')}
    ${groupValueRows(open)}
    ${line}
    ${productionBlock}
    ${line}
    ${title('STOK AKHIR (pcs)')}
    ${groupValueRows(fin)}
    ${line}
    ${title('FISIK vs POS (pcs)')}
    ${comparison}
    ${totals ? `<div class="rc-dots"></div>${kv('Total fisik', fmt(totals.physicalUse))}${kv('Total POS', fmt(totals.pos))}${kv('Total selisih', signed(totals.difference))}` : ''}
    ${line}
    <div class="rc-box rc-center"><div class="rc-small">STATUS KESELURUHAN</div><div class="rc-overall">${esc(OVERALL_TEXT[status] || status)}</div></div>
    <div class="rc-center rc-small">Status dinilai per kelompok</div>
    ${line}
    <div class="rc-center rc-small">${saved ? `Tersimpan di riwayat${savedAt ? ` ${esc(savedAt)}` : ''}` : 'Belum disimpan ke riwayat'}</div>
    <div class="rc-center rc-small">Dicetak ${esc(printedAt)}</div>
    <div class="rc-feed"></div>
  </article>`;
}
