import { CUTS, zeroCuts } from '../shared/format.js';

export function identifySalesMenus(sales, db) {
  const map = new Map(db.items.map((item) => [item.menuCode, item]));
  const totals = zeroCuts();
  const audit = [];
  const unmapped = [];
  for (const menu of sales.menus) {
    const mapping = map.get(menu.menuCode);
    if (!mapping) {
      unmapped.push(menu); audit.push({ ...menu, status: 'UNMAPPED', pieces: zeroCuts() }); continue;
    }
    if (mapping.status === 'CHICKEN' && mapping.active) {
      const pieces = Object.fromEntries(CUTS.map((cut) => [cut, menu.qty * Number(mapping.composition[cut] || 0)]));
      for (const cut of CUTS) totals[cut] += pieces[cut];
      audit.push({ ...menu, status: 'CHICKEN', pieces });
    } else {
      audit.push({ ...menu, status: mapping.status, pieces: zeroCuts() });
    }
  }
  return { totals, audit, unmapped };
}
