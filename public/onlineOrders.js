// Halaman Pesanan Online: daftar per platform (ShopeeFood, GoFood, ...) berisi nama menu dan qty.
export function platformSummary(data) {
  if (!data?.available) return { state: 'unavailable', text: 'Rincian pesanan online belum tersimpan untuk data ini. Tekan "Ambil POS terbaru".' };
  if (!data.platforms.length) return { state: 'empty', text: 'Tidak ada pesanan online pada tanggal dan shift ini.' };
  const count = data.platforms.length;
  return { state: 'ready', text: `${data.totalQty} porsi dari ${count} platform` };
}

export function initOnlineOrders({ elements, loadOrders, friendlyError, setMessage, getSelection }) {
  const state = { busy: false };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function render(data) {
    const summary = platformSummary(data);
    elements.summary.textContent = summary.text;
    elements.summary.dataset.state = summary.state;
    elements.list.replaceChildren();
    if (summary.state !== 'ready') return;
    for (const platform of data.platforms) {
      const card = el('article', 'online-card');
      card.dataset.platform = platform.code;
      const head = el('header', 'online-card-head');
      head.append(el('h2', '', platform.label), el('span', 'online-total', `${platform.totalQty} porsi`));
      const list = el('ul', 'online-menu-list');
      for (const menu of platform.menus) {
        const row = el('li');
        row.append(el('span', 'online-menu-name', menu.menuName), el('strong', 'online-menu-qty', String(menu.qty)));
        list.append(row);
      }
      card.append(head, list);
      elements.list.append(card);
    }
  }

  async function load({ refresh = false } = {}) {
    if (state.busy) return;
    const { date, shift } = getSelection();
    if (!date) { setMessage(elements.message, 'Pilih tanggal terlebih dahulu.', 'error'); return; }
    state.busy = true;
    elements.load.disabled = true;
    elements.refresh.disabled = true;
    setMessage(elements.message, 'Mengambil data pesanan online…', '');
    try {
      const data = await loadOrders(date, shift, { refresh });
      render(data);
      setMessage(elements.message, data.source === 'API' ? 'Data diambil langsung dari POS.' : 'Data dari penyimpanan lokal.', 'success');
    } catch (error) {
      elements.list.replaceChildren();
      elements.summary.textContent = '';
      setMessage(elements.message, friendlyError(error), 'error');
    } finally {
      state.busy = false;
      elements.load.disabled = false;
      elements.refresh.disabled = false;
    }
  }

  elements.load.addEventListener('click', () => void load());
  elements.refresh.addEventListener('click', () => void load({ refresh: true }));
  return { load, render };
}
