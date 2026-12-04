const STATUS_LABELS = { CHICKEN: 'Ayam', NON_CHICKEN: 'Non-ayam', EXCLUDED: 'Dikecualikan' };
const STATUS_TAGS = { CHICKEN: 'good', NON_CHICKEN: 'neutral', EXCLUDED: 'warning' };
const CUTS = [['dada', 'Dada'], ['pahaAtas', 'Paha atas'], ['pahaBawah', 'Paha bawah'], ['sayap', 'Sayap']];

export function describeComposition(item) {
  if (item.status !== 'CHICKEN') return item.status === 'EXCLUDED' && item.note ? `Catatan: ${item.note}` : 'Tidak memakai ayam pada closing';
  const parts = CUTS.filter(([key]) => item.composition?.[key] > 0).map(([key, label]) => `${label} ${item.composition[key]}`);
  return parts.length ? parts.join(' · ') : 'Komposisi kosong';
}

export function filterMenus(items, { query = '', status = '' } = {}) {
  const needle = query.trim().toLowerCase();
  return items.filter((item) =>
    (!status || item.status === status) &&
    (!needle || `${item.menuName} ${item.menuCode}`.toLowerCase().includes(needle)));
}

export function buildMappingBody({ status, composition, note }) {
  if (!['CHICKEN', 'NON_CHICKEN', 'EXCLUDED'].includes(status)) throw new Error('Pilih status identifikasi.');
  const body = { status };
  if (status === 'CHICKEN') {
    for (const [key, label] of CUTS) {
      const value = composition[key];
      if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${label} harus bilangan bulat >= 0.`);
    }
    if (!CUTS.some(([key]) => composition[key] > 0)) throw new Error('Menu ayam minimal memiliki satu potongan lebih dari nol.');
    body.composition = Object.fromEntries(CUTS.map(([key]) => [key, composition[key]]));
  }
  if (status === 'EXCLUDED' && note?.trim()) body.note = note.trim();
  return body;
}

export function initMenuManager({ elements, listMenus, updateMenu, friendlyError, setMessage, confirmFn = (text) => window.confirm(text), onChanged = () => {} }) {
  const state = { items: [], editing: null, busy: false };

  function tag(text, kind) {
    const element = document.createElement('span');
    element.className = `tag ${kind}`;
    element.textContent = text;
    return element;
  }

  function renderSummary(counts, total) {
    elements.summary.textContent = `${total} menu terdaftar · ${counts.CHICKEN} ayam · ${counts.NON_CHICKEN} non-ayam · ${counts.EXCLUDED} dikecualikan`;
  }

  function buildEditor(item) {
    const form = document.createElement('div');
    form.className = 'menu-editor';

    const statusLabel = document.createElement('label');
    statusLabel.className = 'field-label';
    statusLabel.textContent = 'Status identifikasi';
    const status = document.createElement('select');
    status.className = 'control';
    for (const value of Object.keys(STATUS_LABELS)) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = `${value} (${STATUS_LABELS[value]})`;
      status.append(option);
    }
    status.value = item.status;
    statusLabel.append(status);

    const composition = document.createElement('div');
    composition.className = 'mapping-composition';
    const fields = {};
    for (const [key, label] of CUTS) {
      const field = document.createElement('label');
      field.className = 'input-item';
      field.textContent = label;
      const input = document.createElement('input');
      input.className = 'control';
      input.type = 'number';
      input.min = '0';
      input.step = '1';
      input.inputMode = 'numeric';
      input.value = String(item.composition?.[key] ?? 0);
      field.append(input);
      fields[key] = input;
      composition.append(field);
    }

    const noteLabel = document.createElement('label');
    noteLabel.className = 'field-label';
    noteLabel.textContent = 'Catatan (opsional)';
    const note = document.createElement('input');
    note.className = 'control';
    note.type = 'text';
    note.maxLength = 200;
    note.value = item.note || '';
    noteLabel.append(note);

    const sync = () => {
      composition.hidden = status.value !== 'CHICKEN';
      noteLabel.hidden = status.value !== 'EXCLUDED';
    };
    status.addEventListener('change', sync);
    sync();

    const feedback = document.createElement('p');
    feedback.className = 'mapping-feedback';
    feedback.setAttribute('role', 'status');

    const actions = document.createElement('div');
    actions.className = 'menu-actions';
    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'button primary';
    save.textContent = 'Simpan koreksi';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'button secondary';
    cancel.textContent = 'Batal';
    cancel.addEventListener('click', () => { state.editing = null; render(); });
    save.addEventListener('click', () => void submit(item, { status, fields, note, feedback, save }));
    actions.append(save, cancel);

    form.append(statusLabel, composition, noteLabel, actions, feedback);
    return form;
  }

  async function submit(item, { status, fields, note, feedback, save }) {
    if (state.busy) return;
    let body;
    try {
      body = buildMappingBody({
        status: status.value,
        composition: Object.fromEntries(CUTS.map(([key]) => [key, Number(fields[key].value)])),
        note: note.value
      });
    } catch (error) {
      setMessage(feedback, error.message, 'error');
      return;
    }
    const before = `${item.status}${item.status === 'CHICKEN' ? ` (${describeComposition(item)})` : ''}`;
    const after = `${body.status}${body.composition ? ` (${describeComposition({ status: 'CHICKEN', composition: body.composition })})` : ''}`;
    if (!confirmFn(`Ubah mapping "${item.menuName}"?\n\nDari: ${before}\nMenjadi: ${after}\n\nPerubahan berlaku untuk perhitungan closing berikutnya. Riwayat yang sudah tersimpan tidak berubah.`)) return;
    state.busy = true;
    save.disabled = true;
    setMessage(feedback, 'Menyimpan koreksi…');
    try {
      await updateMenu(item.menuCode, body);
      state.editing = null;
      await load();
      setMessage(elements.message, `Mapping "${item.menuName}" diperbarui. Muat ulang data shift sebelum menghitung closing.`, 'success');
      onChanged(item.menuCode);
    } catch (error) {
      setMessage(feedback, friendlyError(error), 'error');
      save.disabled = false;
    } finally {
      state.busy = false;
    }
  }

  function render() {
    elements.list.replaceChildren();
    const visible = filterMenus(state.items, { query: elements.search.value, status: elements.filter.value });
    if (!visible.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = state.items.length ? 'Tidak ada menu yang cocok dengan pencarian.' : 'Belum ada menu yang dipetakan.';
      elements.list.append(empty);
      return;
    }
    for (const item of visible) {
      const card = document.createElement('article');
      card.className = 'mapping-card menu-card';
      const head = document.createElement('div');
      head.className = 'menu-card-head';
      const info = document.createElement('div');
      info.className = 'mapping-menu';
      const name = document.createElement('strong');
      name.textContent = item.menuName || 'Menu tanpa nama';
      const meta = document.createElement('span');
      meta.textContent = `Kode: ${item.menuCode}`;
      const detail = document.createElement('span');
      detail.textContent = describeComposition(item);
      info.append(name, meta, detail);
      const tags = document.createElement('div');
      tags.className = 'menu-tags';
      tags.append(tag(STATUS_LABELS[item.status] || item.status, STATUS_TAGS[item.status] || 'neutral'));
      if (item.status === 'CHICKEN' && item.active === false) tags.append(tag('Nonaktif', 'bad'));
      head.append(info, tags);
      card.append(head);

      if (state.editing === item.menuCode) card.append(buildEditor(item));
      else {
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.className = 'button secondary';
        edit.textContent = 'Koreksi mapping';
        edit.setAttribute('aria-label', `Koreksi mapping ${item.menuName}`);
        edit.addEventListener('click', () => { state.editing = item.menuCode; render(); });
        card.append(edit);
      }
      elements.list.append(card);
    }
  }

  async function load() {
    setMessage(elements.message, 'Memuat daftar menu…');
    try {
      const response = await listMenus();
      state.items = response.data.items;
      renderSummary(response.data.counts, response.data.total);
      setMessage(elements.message, '', '');
      render();
    } catch (error) {
      setMessage(elements.message, friendlyError(error), 'error');
    }
  }

  elements.search.addEventListener('input', render);
  elements.filter.addEventListener('change', render);
  elements.reload.addEventListener('click', () => void load());
  return { load };
}
