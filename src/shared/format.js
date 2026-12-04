// Detail POS tetap empat potongan; kalkulator fisik memakai tiga kelompok pembukuan.
export const CUTS = ['dada', 'pahaAtas', 'pahaBawah', 'sayap'];
export const GROUPS = ['dadaPahaAtas', 'pahaBawah', 'sayap'];
export const GROUP_LABELS = {
  dadaPahaAtas: 'Dada/Paha Atas', pahaBawah: 'Paha Bawah', sayap: 'Sayap'
};
export const zeroCuts = () => Object.fromEntries(CUTS.map((cut) => [cut, 0]));
export const zeroGroups = () => Object.fromEntries(GROUPS.map((group) => [group, 0]));
export function toClosingGroups(cuts) {
  return {
    dadaPahaAtas: Number(cuts.dada || 0) + Number(cuts.pahaAtas || 0),
    pahaBawah: Number(cuts.pahaBawah || 0),
    sayap: Number(cuts.sayap || 0)
  };
}
export function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
}
