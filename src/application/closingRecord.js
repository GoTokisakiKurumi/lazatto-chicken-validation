import { randomBytes } from 'node:crypto';

export function newClosingId(date, shift, now = Date.now()) {
  return `${date}-S${shift}-${now}-${randomBytes(3).toString('hex')}`;
}

// Satu pembentuk record history (16 kunci, urutan tetap).
export function buildClosingRecord({
  date, shift, outletCode, fetchedAt, inputSource, production, opening, final,
  pos, audit, result, provisional = false, now = new Date(), id
}) {
  return {
    id: id ?? newClosingId(date, shift, now.getTime()),
    date,
    shift: String(shift),
    outletCode,
    fetchedAt,
    inputSource,
    friedPacks: production.wholeBags,
    production,
    opening,
    fried: production.fried,
    final,
    pos,
    audit,
    result,
    savedAt: now.toISOString(),
    provisional
  };
}
