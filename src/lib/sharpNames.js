/**
 * A memorable, stable name for a sharp from their wallet's short id, e.g.
 * "Iron Heron". Same id, same name, everywhere it is used. Names are
 * invented and say nothing about the person behind the wallet.
 */
const ADJ = [
  'Iron', 'Quiet', 'Silver', 'Cold', 'Early', 'Patient', 'Steady', 'Velvet', 'Midnight', 'Copper',
  'Granite', 'Hollow', 'Northern', 'Salt', 'Amber', 'Shadow', 'Signal', 'Lucky', 'Dry', 'Harbor',
  'Stone', 'Winter', 'Grey', 'Sharp', 'Deep', 'Ghost', 'Calm', 'Static', 'Low', 'High',
];
const NOUN = [
  'Heron', 'Closer', 'Marlin', 'Falcon', 'Otter', 'Lynx', 'Raven', 'Badger', 'Orca', 'Wolf',
  'Tide', 'Anchor', 'Compass', 'Ledger', 'Pilot', 'Mason', 'Archer', 'Ranger', 'Barber', 'Mariner',
  'Fox', 'Hawk', 'Bison', 'Manta', 'Pike', 'Shark', 'Owl', 'Eel', 'Moth', 'Stag',
];

export function sharpName(short) {
  const s = String(short || '').toLowerCase();
  if (!s) return 'Unknown sharp';
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return `${ADJ[h % ADJ.length]} ${NOUN[(h >>> 7) % NOUN.length]}`;
}
