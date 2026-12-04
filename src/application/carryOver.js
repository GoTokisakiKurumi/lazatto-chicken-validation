import { loadClosingInput } from '../storage/closingInputs.js';
import { findLatestHistory } from '../storage/history.js';
import { previousShift } from './shiftSequence.js';

// Stok akhir shift sebelumnya: dari input tersimpan, atau dari closing terakhir di history.
export async function findPreviousFinal(date, shift) {
  const previous = previousShift(date, shift);
  if (!previous) return null;
  const input = await loadClosingInput(previous.date, previous.shift);
  if (input) return { ...previous, final: input.final, source: 'INPUT' };
  const record = await findLatestHistory(previous.date, previous.shift);
  if (record?.final) return { ...previous, final: record.final, source: 'HISTORY' };
  // Hari sebelumnya mungkin ditutup dengan Semua Shift: stok akhirnya = stok akhir shift 3.
  if (previous.shift === '3') {
    const allInput = await loadClosingInput(previous.date, 'ALL');
    if (allInput) return { ...previous, final: allInput.final, source: 'INPUT', fromAllShifts: true };
    const allRecord = await findLatestHistory(previous.date, 'ALL');
    if (allRecord?.final) return { ...previous, final: allRecord.final, source: 'HISTORY', fromAllShifts: true };
  }
  return null;
}
