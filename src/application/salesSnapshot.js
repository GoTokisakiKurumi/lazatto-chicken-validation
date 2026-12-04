import { AppError } from './errors.js';

// Satu-satunya bentuk snapshot penjualan yang boleh disimpan atau dibaca.
// Payload mentah POS (`raw`) sengaja dibuang.
export function normalizeSales(sales, date, shift) {
  const hasMenus = sales && typeof sales === 'object' && Array.isArray(sales.menus);
  const salesCount = Number(sales?.salesCount);
  // Shift tanpa penjualan hanya sah bila POS menyatakan eksplisit 0 transaksi.
  const explicitlyEmpty = hasMenus && sales.menus.length === 0 && Number.isFinite(salesCount) && salesCount === 0;
  if (!hasMenus || (sales.menus.length === 0 && !explicitlyEmpty)) {
    throw new AppError('INVALID_SALES_DATA', 'Data penjualan tidak memiliki rincian menu yang valid.');
  }
  const menus = sales.menus.map((menu, index) => {
    if (!menu || typeof menu.menuCode !== 'string' || !menu.menuCode.trim() ||
        typeof menu.qty !== 'number' || !Number.isFinite(menu.qty) || menu.qty < 0) {
      throw new AppError('INVALID_SALES_DATA', 'Rincian penjualan tidak valid.', [{ field: `menus.${index}` }]);
    }
    return { menuCode: menu.menuCode, menuName: String(menu.menuName || 'Nama menu tidak tersedia'), qty: menu.qty };
  });
  const channels = sanitizeChannels(sales.channels);
  return {
    date,
    shift: String(shift),
    outletCode: String(sales.outletCode || ''),
    fetchedAt: typeof sales.fetchedAt === 'string' ? sales.fetchedAt : null,
    totalSales: Number.isFinite(Number(sales.totalSales)) ? Number(sales.totalSales) : null,
    salesCount: Number.isFinite(salesCount) ? salesCount : null,
    menus,
    ...(channels ? { channels } : {})
  };
}

// Rincian kanal bersifat tambahan: bentuk yang tidak valid dibuang, bukan menolak snapshot.
function sanitizeChannels(channels) {
  if (!channels || typeof channels !== 'object' || Array.isArray(channels)) return null;
  const result = {};
  for (const [code, entry] of Object.entries(channels)) {
    if (!entry || !Array.isArray(entry.menus)) return null;
    const menus = [];
    for (const menu of entry.menus) {
      if (!menu || typeof menu.menuCode !== 'string' || !menu.menuCode.trim() ||
          typeof menu.qty !== 'number' || !Number.isFinite(menu.qty) || menu.qty < 0) return null;
      menus.push({ menuCode: menu.menuCode, menuName: String(menu.menuName || 'Nama menu tidak tersedia'), qty: menu.qty });
    }
    result[code] = { qty: menus.reduce((t, m) => t + m.qty, 0), menus };
  }
  return Object.keys(result).length ? result : null;
}
