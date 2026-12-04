// Pesanan online = semua kanal selain penjualan di toko (take-away).
export const IN_STORE_CLASSES = ['take-away'];

export const CHANNEL_LABELS = {
  'shopee-food': 'ShopeeFood',
  'go-food': 'GoFood',
  'grab-food': 'GrabFood',
  'qpon-merchant': 'Qpon'
};

export function channelLabel(code) {
  return CHANNEL_LABELS[code] || String(code).split('-').map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(' ');
}

// Gabungkan beberapa `channels` (satu per shift) jadi satu; kanal toko dibuang.
export function buildOnlineOrders(channelsList) {
  const merged = new Map();
  for (const channels of channelsList) {
    for (const [code, entry] of Object.entries(channels || {})) {
      if (IN_STORE_CLASSES.includes(code)) continue;
      const target = merged.get(code) ?? new Map();
      merged.set(code, target);
      for (const menu of entry.menus) {
        const existing = target.get(menu.menuCode);
        if (existing) existing.qty += menu.qty;
        else target.set(menu.menuCode, { ...menu });
      }
    }
  }
  const platforms = [...merged.entries()].map(([code, menuMap]) => {
    const menus = [...menuMap.values()].sort((a, b) => b.qty - a.qty || a.menuName.localeCompare(b.menuName));
    return { code, label: channelLabel(code), totalQty: menus.reduce((t, m) => t + m.qty, 0), menus };
  }).sort((a, b) => b.totalQty - a.totalQty || a.label.localeCompare(b.label));
  return { totalQty: platforms.reduce((t, p) => t + p.totalQty, 0), platforms };
}
