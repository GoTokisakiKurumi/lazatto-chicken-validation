import { ApiError, calculateClosing, deleteHistory, getHealth, getHistory, getInitial, getSession, listMenuIdentifications, login, logout, saveClosing, saveMenuIdentification, setUnauthorizedHandler, updateMenuIdentification } from './api.js';
import { initMenuManager } from './menuManager.js';
import { collectGroupValues, initializeDisclosure } from './formSections.js';
import { confirmAndDeleteHistoryRecord } from './historyActions.js';
import { A4_PAGE_CSS, THERMAL_PAGE_CSS, buildPosReportHtml, buildResultReportHtml, menusFromRecord, overallStatus, printHtml, printedAtText, recordReportInput, shiftLabel } from './print.js';
import { buildClosingReceiptHtml, buildPosReceiptHtml } from './receipt.js';

const GROUPS = [
  { key: 'dadaPahaAtas', label: 'Dada + Paha Atas' },
  { key: 'pahaBawah', label: 'Paha Bawah' },
  { key: 'sayap', label: 'Sayap' }
];
const state = {
  initial: null,
  loadedContext: null,
  result: null,
  resultSignature: null,
  busy: null,
  history: [],
  resultWarnings: [],
  resultOverall: null,
  resultAudit: null,
  resultSaved: null,
  session: null
};
let menuManager = null;
const $ = (selector) => document.querySelector(selector);
const numberFormat = new Intl.NumberFormat('id-ID');

function localOperationalDate() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function setMessage(element, message = '', kind = '') {
  element.textContent = message;
  element.classList.toggle('error', kind === 'error');
  element.classList.toggle('success-text', kind === 'success');
}

function setHealth(online, message) {
  const status = $('#health-status');
  status.classList.toggle('online', online);
  status.classList.toggle('offline', !online);
  status.querySelector('span:last-child').textContent = message;
}

function friendlyError(error) {
  if (!(error instanceof ApiError)) return error?.message || 'Terjadi kesalahan. Coba lagi.';
  if (error.code === 'BACKEND_UNAVAILABLE') return 'Backend tidak aktif. Jalankan server Lazatto lalu coba lagi.';
  if (error.code === 'REQUEST_TIMEOUT' || error.code === 'UPSTREAM_TIMEOUT') return 'Permintaan terlalu lama. Periksa koneksi server dan coba lagi.';
  if (error.code === 'API_NOT_CONFIGURED') return 'Koneksi POS belum siap. Coba login ulang.';
  if (error.code === 'UPSTREAM_AUTH_FAILED') return 'Server gagal masuk ke POS. Coba keluar lalu login ulang; bila berulang, periksa akun POS.';
  if (error.code === 'SALES_NOT_FOUND') return 'Data penjualan untuk tanggal dan shift ini tidak ditemukan.';
  if (error.code === 'UNMAPPED_MENUS') return 'Ada menu yang belum teridentifikasi. Lengkapi pemetaan menu sebelum menghitung closing.';
  if (error.code === 'MENU_ALREADY_IDENTIFIED') return 'Mapping menu sudah ada dan tidak diubah. Koreksi lewat halaman Menu.';
  if (error.code === 'MENU_NOT_MAPPED') return 'Menu ini belum memiliki mapping.';
  if (error.code === 'UNAUTHORIZED') return 'Sesi berakhir. Silakan login kembali.';
  if (['INVALID_CREDENTIALS', 'TOO_MANY_ATTEMPTS', 'OUTLET_NOT_ALLOWED'].includes(error.code)) return error.message;
  if (error.code === 'DUPLICATE_CLOSING') return 'Closing dengan input yang sama sudah tersimpan.';
  if (error.status === 400) return error.message || 'Periksa kembali angka dan tanggal yang dimasukkan.';
  if (error.status === 404) return error.message || 'Data yang diminta tidak ditemukan.';
  if (error.status === 409) return error.message || 'Closing belum dapat diproses karena ada data yang perlu diperiksa.';
  if (error.status === 502 || error.status === 503) return error.message || 'Layanan POS sedang tidak tersedia.';
  if (error.status >= 500) return 'Server mengalami kendala. Input tetap tersimpan di halaman ini; coba lagi nanti.';
  return error.message;
}

function createInput(container, { id, name, label, value = '', required = true }) {
  const wrapper = document.createElement('div');
  wrapper.className = 'input-item';
  const fieldLabel = document.createElement('label');
  fieldLabel.htmlFor = id;
  fieldLabel.textContent = label;
  const input = document.createElement('input');
  input.className = 'control';
  input.id = id;
  input.name = name;
  input.type = 'number';
  input.min = '0';
  input.step = '1';
  input.inputMode = 'numeric';
  input.autocomplete = 'off';
  input.required = required;
  input.placeholder = '0';
  input.value = value;
  wrapper.append(fieldLabel, input);
  container.append(wrapper);
  return input;
}

function buildGroupInputs() {
  for (const group of GROUPS) {
    createInput($('#dismantled-fields'), {
      id: `dismantled-${group.key}`, name: `production.dismantledPieces.${group.key}`,
      label: group.label, value: '0'
    });
    createInput($('#extra-fields'), {
      id: `extra-${group.key}`, name: `production.extraPieces.${group.key}`,
      label: group.label, value: '0'
    });
    createInput($('#opening-fields'), {
      id: `opening-${group.key}`, name: `opening.${group.key}`, label: group.label
    });
    createInput($('#final-fields'), {
      id: `final-${group.key}`, name: `final.${group.key}`, label: group.label
    });
  }
}

function updateOptionalIndicators() {
  for (const [prefix, sectionId, indicatorId] of [
    ['dismantled', 'dismantled-group', 'dismantled-indicator'],
    ['extra', 'extra-group', 'extra-indicator']
  ]) {
    const inUse = GROUPS.some((group) => Number($(`#${prefix}-${group.key}`).value) !== 0);
    $(`#${sectionId}`).classList.toggle('in-use', inUse);
    $(`#${indicatorId}`).hidden = !inUse;
  }
}

function currentContext() {
  return { date: $('#operational-date').value, shift: $('#shift-select').value };
}

function contextKey(context) {
  return `${context.date}|${context.shift}`;
}

function readInteger(id, label) {
  const input = document.getElementById(id);
  const raw = input.value.trim();
  const value = Number(raw);
  if (!raw || !Number.isSafeInteger(value) || value < 0) {
    input.setAttribute('aria-invalid', 'true');
    input.focus();
    throw new Error(`${label} wajib diisi dengan bilangan bulat 0 atau lebih.`);
  }
  input.removeAttribute('aria-invalid');
  return value;
}

function collectInput() {
  const context = currentContext();
  const groups = (prefix, label) => collectGroupValues(
    GROUPS,
    prefix,
    (id, groupLabel) => readInteger(id, `${label} ${groupLabel}`)
  );
  const wholeBags = readInteger('whole-bags', 'Jumlah kantong ayam utuh');
  const dismantledPieces = groups('dismantled', 'Bongkaran');
  const extraPieces = groups('extra', 'Goreng tambahan');
  const composition = { dadaPahaAtas: 5, pahaBawah: 2, sayap: 2 };
  for (const group of GROUPS) {
    const maximum = wholeBags * composition[group.key];
    if (dismantledPieces[group.key] > maximum) {
      throw new Error(`Bongkaran ${group.label} tidak boleh melebihi ${maximum} pcs.`);
    }
  }
  return {
    date: context.date,
    shift: context.shift,
    production: { wholeBags, dismantledPieces, extraPieces },
    opening: groups('opening', 'Stok awal'),
    final: groups('final', 'Stok akhir')
  };
}

function inputSignature(input) {
  return JSON.stringify(input);
}

function formatValue(value) {
  if (value === null || value === undefined || value === '') return '—';
  return Number.isFinite(Number(value)) ? numberFormat.format(Number(value)) : '—';
}

function formatDateTime(value) {
  if (!value) return 'Waktu tidak tersedia';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Waktu tidak tersedia' : date.toLocaleString('id-ID');
}

function renderWarnings(container, warnings = []) {
  container.replaceChildren();
  container.hidden = warnings.length === 0;
  if (!warnings.length) return;
  const title = document.createElement('strong');
  title.textContent = warnings.length === 1 ? 'Perlu diperiksa' : `${warnings.length} hal perlu diperiksa`;
  const list = document.createElement('ul');
  for (const warning of warnings) {
    const item = document.createElement('li');
    item.textContent = warning.message;
    list.append(item);
  }
  container.append(title, list);
}

function findShiftBefore(shift) {
    if (shift == 1) return 3;
    else if (shift == 2) return 1;
    else if (shift == 3) return 2;
    else if (shift == "ALL") return 3;
    else return shift;
}

function renderInitial(data, context) {
  const sales = data.sales;
  const sourceTag = $('#sales-source');
  sourceTag.textContent = sales.source === 'SNAPSHOT' ? 'Snapshot lokal' : 'POS terbaru';
  sourceTag.className = 'tag good';

  const salesSummary = $('#sales-summary');
  salesSummary.replaceChildren();
  const amount = document.createElement('div');
  amount.className = 'sales-big';
  amount.textContent = sales.totalSales === null ? 'Nominal tidak tersedia' : `Rp ${formatValue(sales.totalSales)}`;
  const metadata = document.createElement('div');
  metadata.className = 'sales-meta';
  metadata.textContent = `${formatValue(sales.salesCount)} transaksi · ${sales.menus.length} menu · ${shiftLabel(context.shift)} · ${context.date}`;
  const fetched = document.createElement('div');
  fetched.className = 'sales-meta';
  fetched.textContent = sales.fetchedAt ? `Terakhir diambil ${formatDateTime(sales.fetchedAt)}` : 'Waktu pengambilan tidak tersedia';
  salesSummary.append(amount, metadata, fetched);
  if (Array.isArray(sales.shifts)) {
    const breakdown = document.createElement('div');
    breakdown.className = 'sales-meta';
    breakdown.textContent = sales.shifts.map((item) => `Shift ${item.shift}: ${formatValue(item.totalQty)} pcs`).join(' · ');
    salesSummary.append(breakdown);
  }
  $('#print-pos').disabled = false;
  renderWarnings($('#initial-warnings'), data.warnings);
  if (data.closingInput) {
    const stock = document.createElement('div');
    stock.className = 'stock-summary';
    stock.textContent = 'Stok awal dan akhir tersimpan tersedia; nilainya dimuat ke form dan masih bisa dikoreksi.';
    salesSummary.append(stock);
  } else {
    const stock = document.createElement('div');
    stock.className = 'stock-summary';
    stock.textContent = data.carryOver
      ? `Belum ada input stok untuk shift ini. Stok awal diisi dari stok akhir shift sebelumnya (${data.carryOver.date} shift ${data.carryOver.shift}); stok akhir isi manual.`
      : 'Belum ada input stok tersimpan untuk shift ini. Isi stok awal dan akhir secara manual.';
    salesSummary.append(stock);
  }

  const identification = data.identification;
  const identificationTag = $('#identification-status');
  identificationTag.textContent = identification.complete ? 'Lengkap' : 'Belum lengkap';
  identificationTag.className = `tag ${identification.complete ? 'good' : 'warning'}`;
  const identificationSummary = $('#identification-summary');
  identificationSummary.replaceChildren();
  const mappingText = document.createElement('div');
  mappingText.className = 'sales-big';
  mappingText.textContent = identification.complete
    ? `${identification.audit.length} menu diperiksa`
    : `${identification.unmapped.length} menu perlu dipetakan`;
  const pos = document.createElement('div');
  pos.className = 'sales-meta';
  if (data.pos) {
    pos.textContent = `POS ayam: Dada/Paha Atas ${formatValue(data.pos.dadaPahaAtas)} · Paha Bawah ${formatValue(data.pos.pahaBawah)} · Sayap ${formatValue(data.pos.sayap)} pcs`;
  } else {
    pos.textContent = 'Total potongan POS belum tersedia karena ada menu yang belum teridentifikasi.';
  }
  identificationSummary.append(mappingText, pos);

  const unmappedPanel = $('#unmapped-panel');
  unmappedPanel.hidden = identification.complete;
  renderMenuMappings(identification.unmapped, context);

  $('#start-closing').disabled = !identification.complete;
  $('#refresh-sales').disabled = Boolean(state.busy);
  $('#closing-context').textContent = `Tanggal ${context.date} · ${shiftLabel(context.shift)}`;
  $('#closing-sisa-matang-awal').textContent = `Sisa ayam matang shift sebelumnya. (shift ${findShiftBefore(context.shift)})`;
  $('#closing-sisa-matang-akhir').textContent = `Sisa ayam matang shift saat ini. (shift ${context.shift === 'ALL' ? 3 : context.shift})`;
  $('#closing-warning').hidden = identification.complete;
  $('#closing-warning').replaceChildren();
  if (!identification.complete) {
    const title = document.createElement('strong');
    title.textContent = 'Closing belum dapat dihitung';
    const text = document.createElement('p');
    text.textContent = 'Pemetaan menu POS belum lengkap. Petakan menu di dashboard, lalu muat ulang data shift.';
    const list = document.createElement('ul');
    for (const menu of identification.unmapped) {
      const item = document.createElement('li');
      item.textContent = `${menu.menuName || 'Menu tanpa nama'} (${menu.menuCode})`;
      list.append(item);
    }
    $('#closing-warning').append(title, text, list);
  }
  $('#calculate-button').disabled = !identification.complete || Boolean(state.busy);
  setMessage($('#dashboard-message'), '', '');
}

function renderMenuMappings(menus, context) {
  const panel = $('#unmapped-panel');
  const list = $('#unmapped-list');
  list.replaceChildren();
  panel.hidden = menus.length === 0;

  for (const menu of menus) {
    const card = document.createElement('article');
    card.className = 'mapping-card';
    const heading = document.createElement('div');
    heading.className = 'mapping-menu';
    const name = document.createElement('strong');
    name.textContent = menu.menuName || 'Menu tanpa nama';
    const metadata = document.createElement('span');
    metadata.textContent = `Kode: ${menu.menuCode} · Terjual: ${formatValue(menu.qty)} · Status: UNMAPPED`;
    heading.append(name, metadata);

    const controls = document.createElement('div');
    controls.className = 'mapping-controls';
    const statusLabel = document.createElement('label');
    statusLabel.className = 'field-label';
    statusLabel.textContent = 'Status identifikasi';
    const status = document.createElement('select');
    status.className = 'control mapping-status';
    for (const [value, label] of [
      ['', 'Pilih status'], ['CHICKEN', 'CHICKEN'],
      ['NON_CHICKEN', 'NON_CHICKEN'], ['EXCLUDED', 'EXCLUDED']
    ]) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      status.append(option);
    }
    statusLabel.append(status);

    const composition = document.createElement('div');
    composition.className = 'mapping-composition';
    composition.hidden = true;
    const compositionFields = {};
    for (const [key, label] of [
      ['dada', 'Dada'], ['pahaAtas', 'Paha atas'],
      ['pahaBawah', 'Paha bawah'], ['sayap', 'Sayap']
    ]) {
      const field = document.createElement('label');
      field.className = 'input-item';
      field.textContent = label;
      const input = document.createElement('input');
      input.className = 'control';
      input.type = 'number';
      input.min = '0';
      input.step = '1';
      input.inputMode = 'numeric';
      input.value = '0';
      input.required = true;
      field.append(input);
      compositionFields[key] = input;
      composition.append(field);
    }
    status.addEventListener('change', () => {
      composition.hidden = status.value !== 'CHICKEN';
    });

    const feedback = document.createElement('p');
    feedback.className = 'mapping-feedback';
    feedback.setAttribute('role', 'status');
    const save = document.createElement('button');
    save.className = 'button secondary';
    save.type = 'button';
    save.textContent = 'Simpan mapping';
    save.addEventListener('click', () => void submitMenuMapping({
      menu, context, status, compositionFields, feedback, save
    }));

    controls.append(statusLabel, composition, save, feedback);
    card.append(heading, controls);
    list.append(card);
  }
}

async function submitMenuMapping({ menu, context, status, compositionFields, feedback, save }) {
  if (state.busy) return;
  if (!status.value) {
    feedback.textContent = 'Pilih status identifikasi terlebih dahulu.';
    return;
  }

  let composition = { dada: 0, pahaAtas: 0, pahaBawah: 0, sayap: 0 };
  if (status.value === 'CHICKEN') {
    for (const [key, field] of Object.entries(compositionFields)) {
      const value = Number(field.value);
      if (field.value === '' || !Number.isSafeInteger(value) || value < 0) {
        feedback.textContent = 'Komposisi harus berupa bilangan bulat minimal nol.';
        field.focus();
        return;
      }
      composition[key] = value;
    }
    if (!Object.values(composition).some((value) => value > 0)) {
      feedback.textContent = 'Menu CHICKEN minimal harus memiliki satu potongan lebih dari nol.';
      return;
    }
  }

  state.busy = 'mapping';
  save.disabled = true;
  feedback.textContent = 'Menyimpan mapping…';
  updateButtons();
  try {
    await saveMenuIdentification({
      date: context.date,
      shift: context.shift,
      menuCode: menu.menuCode,
      status: status.value,
      composition
    });
    await loadInitial();
    setMessage($('#dashboard-message'), 'Mapping tersimpan; status identifikasi dan data POS sudah dimuat ulang.', 'success');
  } catch (error) {
    feedback.textContent = friendlyError(error);
    save.disabled = false;
  } finally {
    state.busy = null;
    updateButtons();
  }
}

function applyInitialToForm(data) {
  $('#whole-bags').value = '';
  for (const group of GROUPS) {
    $(`#dismantled-${group.key}`).value = '0';
    $(`#extra-${group.key}`).value = '0';
    $(`#opening-${group.key}`).value = data.closingInput
      ? String(data.closingInput.opening[group.key])
      : data.carryOver ? String(data.carryOver.final[group.key]) : '';
    $(`#final-${group.key}`).value = data.closingInput ? String(data.closingInput.final[group.key]) : '';
  }
  updateOptionalIndicators();
  invalidateResult(false);
  setMessage($('#form-message'), data.closingInput
    ? 'Stok awal dan akhir dimuat dari input shift tersimpan. Periksa sebelum menghitung.'
    : data.carryOver
      ? `Stok awal diisi dari stok akhir shift sebelumnya (${data.carryOver.date} shift ${data.carryOver.shift}). Periksa, lalu isi stok akhir.`
      : 'Isi stok awal dan stok akhir; belum ada input tersimpan untuk shift ini.', '');
}

async function loadInitial({ refresh = false } = {}) {
  const context = currentContext();
  if (!context.date) {
    setMessage($('#dashboard-message'), 'Tanggal operasional wajib dipilih.', 'error');
    return;
  }
  const key = contextKey(context);
  const isNewContext = state.loadedContext !== key;
  state.busy = refresh ? 'refresh' : 'initial';
  updateButtons();
  setMessage($('#dashboard-message'), refresh ? 'Mengambil ringkasan terbaru dari POS…' : 'Memuat data shift…');
  try {
    const response = await getInitial(context.date, context.shift, { refresh });
    state.initial = response.data;
    if (isNewContext) {
      state.loadedContext = key;
      applyInitialToForm(response.data);
    } else invalidateResult(false);
    renderInitial(response.data, context);
    setMessage($('#dashboard-message'), refresh ? 'Data POS terbaru berhasil dimuat.' : 'Data shift berhasil dimuat.', 'success');
  } catch (error) {
    if (isNewContext) {
      state.initial = null;
      $('#print-pos').disabled = true;
      state.loadedContext = null;
      $('#sales-source').textContent = 'Gagal dimuat';
      $('#sales-source').className = 'tag bad';
      $('#sales-summary').textContent = 'Data POS tidak tersedia. Angka nol tidak digunakan sebagai pengganti.';
      $('#identification-status').textContent = 'Tidak tersedia';
      $('#identification-status').className = 'tag bad';
      $('#identification-summary').textContent = 'Status identifikasi belum dapat diperiksa.';
      $('#start-closing').disabled = true;
      $('#refresh-sales').disabled = true;
      $('#calculate-button').disabled = true;
      $('#closing-warning').hidden = true;
      $('#unmapped-panel').hidden = true;
    }
    setMessage($('#dashboard-message'), friendlyError(error), 'error');
  } finally {
    state.busy = null;
    updateButtons();
  }
}

function invalidateResult(showMessage = true) {
  state.result = null;
  state.resultSignature = null;
  state.resultOverall = null;
  state.resultAudit = null;
  state.resultSaved = null;
  $('#result-section').hidden = true;
  $('#save-button').hidden = true;
  $('#save-button').disabled = true;
  $('#save-message').hidden = true;
  if (showMessage && state.initial) setMessage($('#form-message'), 'Input berubah — hitung ulang sebelum menyimpan.', '');
}

function updateButtons() {
  const busy = Boolean(state.busy);
  const contextMatches = state.initial &&
    state.initial.date === $('#operational-date').value &&
    String(state.initial.shift) === $('#shift-select').value;
  $('#load-initial').disabled = busy;
  $('#refresh-sales').disabled = busy || !state.initial;
  $('#operational-date').disabled = busy;
  $('#shift-select').disabled = busy;
  $('#start-closing').disabled = busy || !contextMatches || !state.initial?.identification.complete;
  $('#calculate-button').disabled = busy || !contextMatches || !state.initial?.identification.complete;
  if (state.result && state.resultSignature) {
    $('#save-button').disabled = busy || state.resultSignature !== inputSignature(collectInputSafely()) || !state.initial?.identification.complete;
  }
}

function collectInputSafely() {
  try { return collectInput(); } catch { return null; }
}

function renderResult(calculation, warnings = [], overall = null) {
  renderWarnings($('#result-warnings'), warnings);
  const status = overall || overallStatus(calculation.rows);
  const overallLine = $('#result-overall');
  overallLine.textContent = '';
  const overallLabel = document.createElement('span');
  overallLabel.textContent = 'Status keseluruhan (dinilai per potongan)';
  const overallValue = document.createElement('strong');
  overallValue.textContent = status === 'CAMPURAN' ? 'KURANG & LEBIH KETIK' : status;
  overallLine.className = `result-overall status-${status === 'VALID' ? 'valid' : status === 'LEBIH KETIK' ? 'lebih' : 'kurang'}`;
  overallLine.append(overallLabel, overallValue);
  const rows = $('#result-cards');
  rows.replaceChildren();
  for (const row of calculation.rows) {
    const card = document.createElement('article');
    const statusClass = row.status === 'VALID' ? 'status-valid' : row.status === 'LEBIH KETIK' ? 'status-lebih' : 'status-kurang';
    card.className = `result-card ${statusClass}`;
    const top = document.createElement('div');
    top.className = 'result-card-top';
    const group = document.createElement('strong');
    group.textContent = row.label;
    const status = document.createElement('span');
    status.className = `tag ${row.status === 'VALID' ? 'good' : row.status === 'LEBIH KETIK' ? 'warning' : 'bad'}`;
    status.textContent = row.status;
    top.append(group, status);
    const metrics = document.createElement('div');
    metrics.className = 'result-metrics';
    for (const [label, value] of [
      ['Produksi', row.fried], ['Penjualan POS', row.pos], ['Pemakaian fisik', row.physicalUse], ['Selisih', row.difference]
    ]) {
      const metric = document.createElement('div');
      metric.className = 'metric';
      const metricLabel = document.createElement('span');
      metricLabel.textContent = label;
      const metricValue = document.createElement('strong');
      metricValue.textContent = `${formatValue(value)} pcs`;
      metric.append(metricLabel, metricValue);
      metrics.append(metric);
    }
    card.append(top, metrics);
    rows.append(card);
  }
  const totals = calculation.totals;
  $('#result-total').replaceChildren();
  const totalText = document.createElement('span');
  totalText.textContent = `Total pemakaian ${formatValue(totals.physicalUse)} pcs · POS ${formatValue(totals.pos)} pcs`;
  const totalDifference = document.createElement('strong');
  totalDifference.textContent = `Selisih ${formatValue(totals.difference)} pcs`;
  $('#result-total').append(totalText, totalDifference);
  $('#result-freshness').textContent = 'Hasil terbaru';
  $('#result-freshness').className = 'tag good';
  $('#result-section').hidden = false;
}

async function onCalculate(event) {
  event.preventDefault();
  if (state.busy || !state.initial || !state.initial.identification.complete) return;
  let input;
  try { input = collectInput(); }
  catch (error) { setMessage($('#form-message'), error.message, 'error'); return; }
  state.busy = 'calculate';
  updateButtons();
  setMessage($('#form-message'), 'Menghitung dengan kalkulator closing…');
  try {
    const response = await calculateClosing(input);
    state.result = response.data.calculation;
    state.resultWarnings = response.data.warnings || [];
    state.resultSignature = inputSignature(input);
    state.resultOverall = response.data.overall || null;
    state.resultAudit = response.data.audit || null;
    state.resultSaved = null;
    renderResult(state.result, state.resultWarnings, state.resultOverall);
    $('#save-button').hidden = false;
    $('#save-button').disabled = false;
    setMessage($('#form-message'), 'Hasil siap diperiksa. Belum ada riwayat yang disimpan.', 'success');
  } catch (error) {
    invalidateResult(false);
    setMessage($('#form-message'), friendlyError(error), 'error');
    if (error instanceof ApiError && error.code === 'UNMAPPED_MENUS' && Array.isArray(error.details)) {
      markUnmappedMenus(error.details);
    }
  } finally {
    state.busy = null;
    updateButtons();
  }
}

function showUnmappedInForm(menus) {
  const warning = $('#closing-warning');
  warning.replaceChildren();
  warning.hidden = false;
  const title = document.createElement('strong');
  title.textContent = 'Menu belum teridentifikasi';
  const explanation = document.createElement('p');
  explanation.textContent = 'Hasil tidak dapat dihitung atau disimpan sampai pemetaan menu dilengkapi dari dashboard.';
  const list = document.createElement('ul');
  for (const menu of menus) {
    const item = document.createElement('li');
    item.textContent = `${menu.menuName || 'Menu tanpa nama'} (${menu.menuCode})`;
    list.append(item);
  }
  warning.append(title, explanation, list);
}

function markUnmappedMenus(menus) {
  if (state.initial) {
    state.initial.identification.complete = false;
    state.initial.identification.unmapped = menus;
    renderMenuMappings(menus, { date: state.initial.date, shift: state.initial.shift });
    $('#identification-status').textContent = 'Belum lengkap';
    $('#identification-status').className = 'tag warning';
  }
  showUnmappedInForm(menus);
  updateButtons();
}

async function onSave() {
  if (state.busy || !state.result || !state.resultSignature || !state.initial?.identification.complete) return;
  let input;
  try { input = collectInput(); }
  catch (error) { invalidateResult(); setMessage($('#form-message'), error.message, 'error'); return; }
  if (inputSignature(input) !== state.resultSignature) {
    invalidateResult();
    setMessage($('#form-message'), 'Input berubah — hitung ulang sebelum menyimpan.', 'error');
    return;
  }
  if (!window.confirm(`Simpan closing tanggal ${input.date}, ${shiftLabel(input.shift).toLowerCase()}? Backend akan menghitung ulang sebelum menyimpan.`)) return;
  state.busy = 'save';
  updateButtons();
  setMessage($('#form-message'), 'Menyimpan closing…');
  try {
    const response = await saveClosing(input);
    const record = response.data.record;
    state.result = record.result;
    state.resultSaved = { savedAt: record.savedAt };
    renderResult(record.result, state.resultWarnings, state.resultOverall);
    $('#result-freshness').textContent = 'Sudah disimpan';
    $('#result-freshness').className = 'tag good';
    $('#save-message').textContent = `Closing tanggal ${record.date}, ${shiftLabel(record.shift).toLowerCase()} berhasil disimpan ke riwayat.`;
    $('#save-message').hidden = false;
    $('#save-button').hidden = true;
    $('#save-button').disabled = true;
    setMessage($('#form-message'), 'Tersimpan. Anda dapat melihat catatan di bagian Riwayat.', 'success');
  } catch (error) {
    setMessage($('#form-message'), friendlyError(error), 'error');
    if (error instanceof ApiError && error.code === 'UNMAPPED_MENUS' && Array.isArray(error.details)) {
      invalidateResult(false);
      markUnmappedMenus(error.details);
    }
  } finally {
    state.busy = null;
    updateButtons();
  }
}

function reportContext() {
  return { outletCode: state.session?.outletCode || '', outletName: state.session?.outletName || '' };
}

// Pratinjau struk 58 mm; dari sini pengguna memilih cetak struk atau A4. Mencetak hanya membaca data.
let previewJob = null;

function openPreview(job) {
  previewJob = job;
  $('#preview-paper').innerHTML = job.thermal;
  $('#print-preview').hidden = false;
  $('#preview-print-thermal').focus();
}

function closePreview() {
  previewJob = null;
  $('#print-preview').hidden = true;
  $('#preview-paper').replaceChildren();
}

function printPreview(format) {
  if (!previewJob) return;
  const { title, thermal, a4 } = previewJob;
  if (format === 'a4') printHtml(a4, { title, pageCss: A4_PAGE_CSS });
  else printHtml(thermal, { title, pageCss: THERMAL_PAGE_CSS });
}

function printPosSource() {
  if (!state.initial) return;
  const { date, shift, sales } = state.initial;
  const data = { ...reportContext(), outletCode: sales.outletCode || state.session?.outletCode || '', date, shift, menus: sales.menus, printedAt: printedAtText() };
  openPreview({ title: `Laporan-POS ${date} ${shiftLabel(shift)}`, thermal: buildPosReceiptHtml(data), a4: buildPosReportHtml(data) });
}

function printCurrentResult() {
  if (!state.result || !state.initial) return;
  const { date, shift, sales } = state.initial;
  const audit = state.initial.identification?.audit;
  const data = {
    ...reportContext(), outletCode: sales.outletCode || state.session?.outletCode || '', date, shift,
    result: state.result, overall: state.resultOverall, audit: state.resultAudit || audit,
    saved: Boolean(state.resultSaved), savedAt: state.resultSaved?.savedAt ? formatDateTime(state.resultSaved.savedAt) : null,
    printedAt: printedAtText()
  };
  openPreview({ title: `Hasil-Closing ${date} ${shiftLabel(shift)}`, thermal: buildClosingReceiptHtml(data), a4: buildResultReportHtml(data) });
}

// Riwayat dicetak dari record tersimpan, bukan data POS terbaru.
function printRecordResult(record) {
  const data = {
    ...recordReportInput(record, state.session), result: record.result, production: record.production, opening: record.opening,
    final: record.final, audit: record.audit, provisional: Boolean(record.provisional),
    saved: true, savedAt: record.savedAt ? formatDateTime(record.savedAt) : null, printedAt: printedAtText()
  };
  openPreview({ title: `Hasil-Closing ${record.date} ${shiftLabel(record.shift)}`, thermal: buildClosingReceiptHtml(data), a4: buildResultReportHtml(data) });
}

function printRecordPos(record) {
  const data = { ...recordReportInput(record, state.session), menus: menusFromRecord(record), printedAt: printedAtText() };
  openPreview({ title: `Laporan-POS ${record.date} ${shiftLabel(record.shift)}`, thermal: buildPosReceiptHtml(data), a4: buildPosReportHtml(data) });
}

function statusSummary(record) {
  if (record.provisional) return 'BELUM LENGKAP';
  const statuses = [...new Set((record.result?.rows || []).map((row) => row.status).filter(Boolean))];
  if (statuses.length) return statuses.join(' · ');
  return record.status || 'Tersimpan';
}

function statusTagClass(status) {
  if (status === 'VALID') return 'good';
  if (status === 'LEBIH KETIK' || status === 'UNDER_RECORDED') return 'warning';
  if (status === 'KURANG KETIK' || status === 'OVER_RECORDED' || status === 'CLOP') return 'bad';
  return 'neutral';
}

function makeHistoryCard(record) {
  const card = document.createElement('article');
  card.className = 'history-card';
  const head = document.createElement('div');
  head.className = 'history-card-head';
  const heading = document.createElement('div');
  const title = document.createElement('h3');
  title.textContent = record.date ? new Date(`${record.date}T00:00:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }) : 'Tanggal tidak tersedia';
  const sub = document.createElement('p');
  sub.textContent = `${shiftLabel(record.shift)} · ${record.inputSource || 'Sumber tidak tersedia'}`;
  heading.append(title, sub);
  const status = statusSummary(record);
  const tag = document.createElement('span');
  tag.className = `tag ${statusTagClass(status)}`;
  tag.textContent = status;
  head.append(heading, tag);
  card.append(head);

  const rows = record.result?.rows;
  if (Array.isArray(rows) && rows.length) {
    for (const row of rows) {
      const line = document.createElement('div');
      line.className = 'history-row';
      const rowHead = document.createElement('div');
      rowHead.className = 'history-row-head';
      const group = document.createElement('strong');
      group.textContent = row.label || row.group || 'Kelompok';
      const rowStatus = document.createElement('span');
      rowStatus.className = `tag ${statusTagClass(row.status)}`;
      rowStatus.textContent = row.status || 'Status tidak tersedia';
      rowHead.append(group, rowStatus);
      const metrics = document.createElement('div');
      metrics.className = 'history-row-metrics';
      for (const [label, value] of [['POS', row.pos], ['Fisik', row.physicalUse], ['Selisih', row.difference]]) {
        const metric = document.createElement('span');
        metric.textContent = `${label} ${formatValue(value)} pcs`;
        metrics.append(metric);
      }
      line.append(rowHead, metrics);
      card.append(line);
    }
  } else {
    const note = document.createElement('p');
    note.className = 'muted';
    note.textContent = 'Rincian kalkulasi tidak tersedia pada record lama ini.';
    card.append(note);
  }

  const meta = document.createElement('div');
  meta.className = 'history-meta';
  const production = record.production?.fried || record.fried || {};
  const productionText = document.createElement('span');
  productionText.textContent = `Produksi: ${formatValue(production.dadaPahaAtas)} / ${formatValue(production.pahaBawah)} / ${formatValue(production.sayap)} pcs`;
  const savedText = document.createElement('span');
  savedText.textContent = record.savedAt ? `Disimpan: ${formatDateTime(record.savedAt)}` : 'Waktu simpan tidak tersedia';
  meta.append(productionText, savedText);
  card.append(meta);

  const actions = document.createElement('div');
  actions.className = 'history-actions';
  const deleteButton = document.createElement('button');
  deleteButton.className = 'button danger-outline';
  deleteButton.type = 'button';
  deleteButton.textContent = 'Hapus';
  deleteButton.setAttribute('aria-label', `Hapus closing tanggal ${record.date || 'tidak diketahui'}, shift ${record.shift ?? 'tidak diketahui'}`);
  if (typeof record.id !== 'string' || !record.id) {
    deleteButton.disabled = true;
    deleteButton.title = 'Record lama ini tidak memiliki ID untuk penghapusan yang aman.';
    deleteButton.setAttribute('aria-label', 'Hapus tidak tersedia: ID record tidak ditemukan');
  } else {
    deleteButton.addEventListener('click', () => {
      void confirmAndDeleteHistoryRecord(record, {
        confirm: (target) => window.confirm(`Hapus closing tanggal ${target.date || 'tidak diketahui'}, shift ${target.shift ?? 'tidak diketahui'}? Record ini tidak dapat dipulihkan.`),
        deleteRecord: deleteHistory,
        onConfirmed: () => {
          deleteButton.disabled = true;
          deleteButton.textContent = 'Menghapus…';
          setMessage($('#history-message'), `Menghapus closing ${record.date}, shift ${record.shift}…`);
        },
        onSuccess: () => {
          state.history = state.history.filter((item) => item.id !== record.id);
          card.remove();
          if (!state.history.length) {
            const empty = document.createElement('div');
            empty.className = 'empty-state panel';
            empty.textContent = 'Belum ada closing yang cocok dengan filter ini.';
            $('#history-list').append(empty);
          }
          setMessage($('#history-message'), `Closing ${record.date}, shift ${record.shift} berhasil dihapus.`, 'success');
        },
        onError: (error) => {
          deleteButton.disabled = false;
          deleteButton.textContent = 'Hapus';
          setMessage($('#history-message'), friendlyError(error), 'error');
        }
      });
    });
  }
  const printResult = document.createElement('button');
  printResult.className = 'button secondary';
  printResult.type = 'button';
  printResult.textContent = 'Cetak Hasil Closing';
  if (!Array.isArray(rows) || !rows.length) {
    printResult.disabled = true;
    printResult.title = 'Rincian kalkulasi tidak tersedia pada record lama ini.';
  } else {
    printResult.addEventListener('click', () => printRecordResult(record));
  }
  const printPos = document.createElement('button');
  printPos.className = 'button secondary';
  printPos.type = 'button';
  printPos.textContent = 'Cetak Laporan POS';
  if (!menusFromRecord(record)) {
    printPos.disabled = true;
    printPos.title = 'Record lama ini tidak menyimpan rincian menu POS.';
  } else {
    printPos.addEventListener('click', () => printRecordPos(record));
  }
  actions.append(printResult, printPos, deleteButton);
  card.append(actions);
  return card;
}

async function loadHistory() {
  const filters = {
    limit: 30,
    date: $('#history-date').value || undefined,
    shift: $('#history-shift').value || undefined
  };
  $('#load-history').disabled = true;
  setMessage($('#history-message'), 'Memuat riwayat…');
  try {
    const response = await getHistory(filters);
    state.history = response.data.records;
    const list = $('#history-list');
    list.replaceChildren();
    if (!state.history.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state panel';
      empty.textContent = 'Belum ada closing yang cocok dengan filter ini.';
      list.append(empty);
    } else {
      for (const record of state.history) list.append(makeHistoryCard(record));
    }
    setMessage($('#history-message'), `${state.history.length} record dimuat.`, 'success');
  } catch (error) {
    setMessage($('#history-message'), friendlyError(error), 'error');
  } finally {
    $('#load-history').disabled = false;
  }
}

function showView(name) {
  for (const view of document.querySelectorAll('.view')) {
    const active = view.id === `view-${name}`;
    view.classList.toggle('active', active);
    view.hidden = !active;
  }
  for (const button of document.querySelectorAll('.nav-button')) {
    button.classList.toggle('active', button.dataset.view === name);
  }
  if (name === 'history') void loadHistory();
  if (name === 'menus') {
    showMenuCriticalNoticeOnce();
    void menuManager?.load();
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function showMenuCriticalNoticeOnce() {
  const notice = $('#menu-critical-notice');
  if (!notice || sessionStorage.getItem('lazatto-menu-critical-notice-shown') === '1') return;
  notice.hidden = false;
  sessionStorage.setItem('lazatto-menu-critical-notice-shown', '1');
}

function init() {
  $('#operational-date').value = localOperationalDate();
  buildGroupInputs();
  initializeDisclosure($('#dismantled-toggle'), $('#dismantled-panel'), {
    collapsedLabel: 'Tambah bongkaran', expandedLabel: 'Tutup bongkaran'
  });
  initializeDisclosure($('#extra-toggle'), $('#extra-panel'), {
    collapsedLabel: 'Tambah goreng tambahan', expandedLabel: 'Tutup goreng tambahan'
  });
  updateOptionalIndicators();
  for (const selector of [$('#operational-date'), $('#shift-select')]) {
    selector.addEventListener('change', () => {
      invalidateResult(false);
      if (state.initial && (state.initial.date !== $('#operational-date').value || String(state.initial.shift) !== $('#shift-select').value)) {
        setMessage($('#dashboard-message'), 'Tanggal atau shift berubah. Muat data shift tersebut sebelum melanjutkan.', '');
      }
      updateButtons();
    });
  }
  $('#print-pos').addEventListener('click', printPosSource);
  $('#preview-close').addEventListener('click', closePreview);
  $('#preview-print-thermal').addEventListener('click', () => printPreview('thermal'));
  $('#preview-print-a4').addEventListener('click', () => printPreview('a4'));
  $('#print-preview').addEventListener('click', (event) => { if (event.target.id === 'print-preview') closePreview(); });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !$('#print-preview').hidden) closePreview(); });
  $('#print-result').addEventListener('click', printCurrentResult);
  $('#load-initial').addEventListener('click', () => void loadInitial());
  $('#refresh-sales').addEventListener('click', () => void loadInitial({ refresh: true }));
  $('#start-closing').addEventListener('click', () => showView('closing'));
  $('#closing-form').addEventListener('submit', (event) => void onCalculate(event));
  $('#save-button').addEventListener('click', () => void onSave());
  $('#load-history').addEventListener('click', () => void loadHistory());
  $('#dismiss-menu-critical-notice').addEventListener('click', () => {
    $('#menu-critical-notice').hidden = true;
  });
  for (const button of document.querySelectorAll('.nav-button')) {
    button.addEventListener('click', () => showView(button.dataset.view));
  }
  $('#closing-form').addEventListener('input', (event) => {
    if (event.target.matches('input')) {
      updateOptionalIndicators();
      invalidateResult();
      updateButtons();
    }
  });
  menuManager = initMenuManager({
    elements: {
      list: $('#menu-list'), search: $('#menu-search'), filter: $('#menu-filter'),
      summary: $('#menu-summary'), message: $('#menu-message'), reload: $('#reload-menus')
    },
    listMenus: () => listMenuIdentifications(),
    updateMenu: (menuCode, body) => updateMenuIdentification(menuCode, body),
    friendlyError,
    setMessage,
    onChanged: () => {
      invalidateResult(false);
      if (state.initial) void loadInitial();
    }
  });
  void getHealth().then(() => setHealth(true, 'Backend terhubung')).catch(() => setHealth(false, 'Backend tidak terhubung'));
  initAuth();
}

function showLogin(message = '') {
  sessionStorage.removeItem('lazatto-menu-critical-notice-shown');
  document.body.dataset.screen = 'login';
  $('#app-shell').hidden = true;
  $('#session-bar').hidden = true;
  $('#login-screen').hidden = false;
  setMessage($('#login-message'), message, message ? 'error' : '');
  ($('#login-username').value ? $('#login-password') : $('#login-username')).focus();
}

function showApp(session) {
  state.session = session;
  document.body.dataset.screen = 'app';
  $('#login-screen').hidden = true;
  $('#app-shell').hidden = false;
  $('#session-bar').hidden = false;
  /*$('#session-outlet').textContent = session.outletCode;*/
  $('#session-outlet-name').textContent = session.outletName || '';
  $('#session-user').textContent = session.username;
  document.title = `Lazatto Chicken — ${session.outletCode}`;
  if (sessionStorage.getItem('lazatto-show-post-login-notices') === '1') {
    sessionStorage.removeItem('lazatto-show-post-login-notices');
    showPostLoginNotices();
  }
}

function showPostLoginNotices() {
  const container = $('#post-login-notices');
  if (!container) return;
  container.hidden = false;
  container.querySelectorAll('[data-dismiss-notice]').forEach((button) => {
    button.addEventListener('click', () => {
      button.closest('.post-login-card')?.remove();
      if (!container.querySelector('.post-login-card')) container.hidden = true;
    }, { once: true });
  });
}

// Data tiap outlet tidak boleh tertinggal di layar: setelah login/logout halaman dimuat ulang.
function initAuth() {
  let sessionActive = false;
  setUnauthorizedHandler(() => {
    if (!sessionActive) return;
    sessionActive = false;
    showLogin('Sesi berakhir. Silakan login kembali.');
  });
  $('#toggle-password').addEventListener('click', (event) => {
    const input = $('#login-password');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    event.currentTarget.textContent = show ? 'Sembunyikan' : 'Tampilkan';
    event.currentTarget.setAttribute('aria-pressed', String(show));
    input.focus();
  });
  $('#login-outlet').addEventListener('input', (event) => {
    event.target.value = event.target.value.toUpperCase();
  });
  // Outlet diambil otomatis dari respons login POS. Kolom outlet hanya muncul bila akun
  // punya beberapa outlet (pilih) atau POS tidak menyebutkan outlet (isi manual).
  const showOutletChoice = (details) => {
    const select = $('#login-outlet-choice');
    select.replaceChildren(...details.map((item) => {
      const option = document.createElement('option');
      option.value = option.textContent = item.outletCode;
      return option;
    }));
    $('#outlet-choice-field').hidden = false;
    $('#outlet-manual-field').hidden = true;
    select.focus();
  };
  const showOutletManual = () => {
    $('#outlet-choice-field').hidden = true;
    $('#outlet-manual-field').hidden = false;
    $('#login-outlet').focus();
  };
  $('#login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = $('#login-submit');
    const credentials = {
      username: $('#login-username').value.trim(),
      password: $('#login-password').value
    };
    if (!$('#outlet-choice-field').hidden) credentials.outletCode = $('#login-outlet-choice').value;
    if (!$('#outlet-manual-field').hidden) credentials.outletCode = $('#login-outlet').value.trim().toUpperCase();
    if (!credentials.username || !credentials.password) {
      setMessage($('#login-message'), 'Username dan password wajib diisi.', 'error');
      return;
    }
    submit.disabled = true;
    submit.textContent = 'Memeriksa…';
    setMessage($('#login-message'), '');
    try {
      await login(credentials);
      $('#login-password').value = '';
      sessionStorage.setItem('lazatto-show-post-login-notices', '1');
      window.location.reload();
      return;
    } catch (error) {
      if (error instanceof ApiError && error.code === 'OUTLET_CHOICE_REQUIRED') {
        showOutletChoice(error.details);
        setMessage($('#login-message'), error.message);
      } else if (error instanceof ApiError && error.code === 'OUTLET_NOT_FOUND') {
        showOutletManual();
        setMessage($('#login-message'), error.message, 'error');
      } else {
        setMessage($('#login-message'), friendlyError(error), 'error');
        $('#login-password').value = '';
      }
      submit.disabled = false;
      submit.textContent = 'Masuk';
    }
  });
  $('#logout-button').addEventListener('click', async () => {
    $('#logout-button').disabled = true;
    try { await logout(); } catch { /* sesi di server akan kedaluwarsa sendiri */ }
    window.location.reload();
  });
  getSession().then((response) => {
    if (response.data.authenticated) {
      sessionActive = true;
      showApp(response.data);
    } else {
      showLogin();
    }
  }).catch((error) => showLogin(friendlyError(error)));
}

init();
