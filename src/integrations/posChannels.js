// Memecah penjualan satu shift per kanal (take-away, shopee-food, go-food, ...) dari
// `detail_variant` POS. Kunci varian berbentuk `KODE_MENU.varian.kelas`; nama menu diambil dari `detail`.
// Mengembalikan null bila data tidak ada atau rusak: kanal hanyalah info tambahan dan
// tidak boleh menggagalkan closing.
export function parseChannelBreakdown(detailVariant, detail) {
  if (!detailVariant || typeof detailVariant !== 'object' || Array.isArray(detailVariant)) return null;
  const names = new Map();
  if (detail && typeof detail === 'object' && !Array.isArray(detail)) {
    for (const item of Object.values(detail)) {
      if (item?.menu_code) names.set(String(item.menu_code), String(item.menu_name || '').trim());
    }
  }
  const channels = {};
  for (const item of Object.values(detailVariant)) {
    const channel = String(item?.menu_class_code ?? '').trim();
    const menuCode = String(item?.menu_detail_code ?? '').split('.')[0].trim();
    const qty = Number(item?.total_qty);
    if (!channel || !menuCode || !Number.isFinite(qty) || qty < 0) return null;
    const entry = (channels[channel] ??= { qty: 0, menus: [] });
    const existing = entry.menus.find((menu) => menu.menuCode === menuCode);
    if (existing) existing.qty += qty;
    else entry.menus.push({ menuCode, menuName: names.get(menuCode) || 'Nama menu tidak tersedia', qty });
    entry.qty += qty;
  }
  return Object.keys(channels).length ? channels : null;
}
