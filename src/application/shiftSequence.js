import { validDate } from '../shared/format.js';

// Shift sebelumnya: shift 2 -> shift 1 hari yang sama; shift 1 -> shift 3 hari sebelumnya.
export function previousShift(date, shift) {
  if (!validDate(date)) return null;
  // Semua Shift dimulai dari awal shift 1, jadi pendahulunya sama dengan shift 1.
  const current = String(shift).toUpperCase() === 'ALL' ? '1' : String(shift);
  if (current === '2' || current === '3') return { date, shift: String(Number(current) - 1) };
  if (current !== '1') return null;
  const [year, month, day] = date.split('-').map(Number);
  const previous = new Date(Date.UTC(year, month - 1, day - 1));
  return { date: previous.toISOString().slice(0, 10), shift: '3' };
}
