// Laporan cetak (A4). Semua fungsi pembangun HTML murni dan meng-escape setiap nilai,
// sehingga bisa diuji di Node dan aman terhadap nama menu yang berisi karakter HTML.

const number = new Intl.NumberFormat('id-ID');
export const fmt = (value) => (Number.isFinite(Number(value)) && value !== null && value !== undefined && value !== '' ? number.format(Number(value)) : '—');

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]
  ));
}

export function shiftLabel(shift) {
  return String(shift).toUpperCase() === 'ALL' ? 'Semua Shift (1 + 2 + 3)' : `Shift ${shift ?? '—'}`;
}

export function dateLabel(date) {
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(String(date)) ? new Date(`${date}T00:00:00`) : null;
  return parsed && !Number.isNaN(parsed.getTime())
    ? parsed.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    : String(date || 'Tanggal tidak tersedia');
}

// Sama dengan summarizeOverallStatus di backend (src/business/closing.js); diuji agar tetap sejajar.
// Dipakai untuk riwayat lama yang tidak menyimpan status keseluruhan.
export function overallStatus(rows) {
  const deviating = new Set((rows || []).map((row) => row.status).filter((status) => status && status !== 'VALID'));
  if (deviating.size === 0) return 'VALID';
  if (deviating.size === 1) return [...deviating][0];
  return 'CAMPURAN';
}

const OVERALL_TEXT = {
  VALID: 'VALID',
  'KURANG KETIK': 'KURANG KETIK',
  'LEBIH KETIK': 'LEBIH KETIK',
  CAMPURAN: 'KURANG & LEBIH KETIK (CAMPURAN)'
};

function header({ title, outletCode, outletName, date, shift, printedAt }) {
  const outlet = [outletName, outletCode].filter(Boolean);
  return `
    <header class="print-head">
      <p class="print-brand">LAZATTO CHICKEN</p>
      <h1>${esc(title)}</h1>
      <dl class="print-meta">
        <div><dt>Outlet</dt><dd>${outlet.length ? esc(outletName && outletCode ? `${outletName} (${outletCode})` : outlet[0]) : '—'}</dd></div>
        <div><dt>Tanggal</dt><dd>${esc(dateLabel(date))}</dd></div>
        <div><dt>Shift</dt><dd>${esc(shiftLabel(shift))}</dd></div>
        <div><dt>Dicetak</dt><dd>${esc(printedAt)}</dd></div>
      </dl>
    </header>`;
}

export function printedAtText(now = new Date()) {
  return now.toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
}

/** Sumber penjualan POS: nama menu dan qty saja. */
export function buildPosReportHtml({ outletCode, outletName, date, shift, menus, printedAt = printedAtText() }) {
  const list = [...(menus || [])].sort((a, b) => String(a.menuName).localeCompare(String(b.menuName), 'id'));
  const totalQty = list.reduce((total, menu) => total + (Number(menu.qty) || 0), 0);
  const rows = list.length
    ? list.map((menu, index) => `<tr><td class="num">${index + 1}</td><td>${esc(menu.menuName || menu.menuCode)}</td><td class="num">${fmt(menu.qty)}</td></tr>`).join('')
    : '<tr><td colspan="3" class="empty">Tidak ada penjualan.</td></tr>';
  return `<article class="print-page print-pos">
    ${header({ title: 'Laporan Penjualan POS', outletCode, outletName, date, shift, printedAt })}
    <table class="print-table">
      <thead><tr><th class="num">No</th><th>Nama menu</th><th class="num">Qty</th></tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr><td></td><td>TOTAL QTY</td><td class="num">${fmt(totalQty)}</td></tr></tfoot>
    </table>
  </article>`;
}

/** Hasil kalkulator closing per potongan (kelompok pembukuan). */
export function buildResultReportHtml({ outletCode, outletName, date, shift, result, overall, provisional = false, saved = false, savedAt = null, printedAt = printedAtText() }) {
  const rows = Array.isArray(result?.rows) ? result.rows : [];
  const status = overall || overallStatus(rows);
  const body = rows.map((row) => `<tr>
      <td>${esc(row.label || row.group || 'Kelompok')}</td>
      <td class="num">${fmt(row.opening)}</td>
      <td class="num">${fmt(row.fried)}</td>
      <td class="num">${fmt(row.final)}</td>
      <td class="num">${fmt(row.physicalUse)}</td>
      <td class="num">${fmt(row.pos)}</td>
      <td class="num diff">${row.difference > 0 ? '+' : ''}${fmt(row.difference)}</td>
      <td class="status status-${esc(String(row.status || '').replace(/\s+/g, '-').toLowerCase())}">${esc(row.status || '—')}</td>
    </tr>`).join('');
  const totals = result?.totals;
  const totalRow = totals ? `<tr class="total-row">
      <td>Total</td><td class="num">${fmt(totals.opening)}</td><td class="num">${fmt(totals.fried)}</td><td class="num">${fmt(totals.final)}</td>
      <td class="num">${fmt(totals.physicalUse)}</td><td class="num">${fmt(totals.pos)}</td><td class="num diff">${totals.difference > 0 ? '+' : ''}${fmt(totals.difference)}</td><td></td>
    </tr>` : '';
  const stateText = saved
    ? `Tersimpan di riwayat${savedAt ? ` (${savedAt})` : ''}`
    : 'Hasil perhitungan, belum disimpan ke riwayat';
  const whole = result?.production?.wholeBags;
  return `<article class="print-page print-result">
    ${header({ title: 'Hasil Closing Ayam', outletCode, outletName, date, shift, printedAt })}
    <p class="print-overall status-${esc(status.replace(/\s+/g, '-').toLowerCase())}"><span>Status keseluruhan</span><strong>${esc(OVERALL_TEXT[status] || status)}</strong></p>
    ${provisional ? '<p class="print-note">Hasil sementara: ada menu POS yang belum teridentifikasi saat closing ini dibuat.</p>' : ''}
    <table class="print-table">
      <thead><tr>
        <th>Potongan</th><th class="num">Stok awal</th><th class="num">Produksi</th><th class="num">Sisa matang akhir</th>
        <th class="num">Pemakaian aktual</th><th class="num">Penjualan POS</th><th class="num">Selisih</th><th>Status</th>
      </tr></thead>
      <tbody>${body || '<tr><td colspan="8" class="empty">Rincian kalkulasi tidak tersedia.</td></tr>'}</tbody>
      <tfoot>${totalRow}</tfoot>
    </table>
    <p class="print-foot">Pemakaian aktual = stok awal + produksi − sisa matang akhir. Selisih = pemakaian aktual − penjualan POS (0 = VALID, positif = KURANG KETIK, negatif = LEBIH KETIK). Status dinilai per potongan.${Number.isFinite(whole) ? ` Kantong utuh digoreng: ${fmt(whole)}.` : ''}</p>
    <p class="print-foot">${esc(stateText)}</p>
  </article>`;
}

/** Sumber POS dari record riwayat: audit menyimpan nama menu dan qty. Null bila record lama tak punya audit. */
export function menusFromRecord(record) {
  if (!Array.isArray(record?.audit) || record.audit.length === 0) return null;
  return record.audit.map((item) => ({ menuCode: item.menuCode, menuName: item.menuName, qty: item.qty }));
}

export function recordReportInput(record, session = null) {
  const sameOutlet = session && record.outletCode && session.outletCode === record.outletCode;
  return {
    outletCode: record.outletCode || session?.outletCode || '',
    outletName: sameOutlet ? session.outletName || '' : '',
    date: record.date,
    shift: record.shift
  };
}

/** Mengisi #print-root lalu memanggil dialog cetak browser; membersihkan setelahnya.
 *  `pageCss` (mis. "@page { size: 58mm auto; margin: 0 }") dipasang hanya selama pencetakan. */
export function printHtml(html, { documentRef = globalThis.document, windowRef = globalThis.window, title = null, pageCss = null } = {}) {
  const root = documentRef.querySelector('#print-root');
  if (!root) throw new Error('Area cetak tidak ditemukan.');
  const previousTitle = documentRef.title;
  let pageStyle = null;
  if (pageCss) {
    pageStyle = documentRef.createElement('style');
    pageStyle.id = 'print-page-style';
    pageStyle.textContent = pageCss;
    documentRef.head.append(pageStyle);
  }
  const cleanup = () => {
    root.replaceChildren();
    pageStyle?.remove();
    documentRef.body.classList.remove('printing');
    documentRef.title = previousTitle;
    windowRef.removeEventListener('afterprint', cleanup);
  };
  root.innerHTML = html;
  documentRef.body.classList.add('printing');
  if (title) documentRef.title = title;
  windowRef.addEventListener('afterprint', cleanup);
  windowRef.print();
}

export const A4_PAGE_CSS = '@page { size: A4 portrait; margin: 14mm; }';
export const THERMAL_PAGE_CSS = '@page { size: 58mm auto; margin: 0; }';
