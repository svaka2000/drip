// Turns a drip count into gallons a year. Pure functions.

export const DEFAULT_DROP_ML = 0.25; // USGS: about 1/4 mL per drip
export const ML_PER_GALLON = 3785.41;
export const MINUTES_PER_YEAR = 525600;

// null means "not known yet", which is different from zero.
export function gallonsPerYear(dripsPerMinute, dropMl = DEFAULT_DROP_ML) {
  if (!Number.isFinite(dripsPerMinute)) return null;
  return (dripsPerMinute * MINUTES_PER_YEAR * dropMl) / ML_PER_GALLON;
}

// The user catches 100 drips in a measuring cup and types the mL.
export function dropSizeFrom100(input) {
  const text = String(input ?? '').replace(/ml\s*$/i, '').trim().replace(',', '.');
  const ml = text === '' ? NaN : Number(text);
  if (!Number.isFinite(ml)) return { ok: false, message: 'Type how many mL you collected, like 18.' };
  if (ml < 1 || ml > 100) {
    return { ok: false, message: '100 drips should come to between 1 and 100 mL. Check the count and the cup.' };
  }
  return { ok: true, ml: ml / 100 };
}

export function percentDifference(appCount, handCount) {
  if (!(handCount > 0) || !Number.isFinite(appCount)) return null;
  return ((appCount - handCount) / handCount) * 100;
}

// Three significant figures. The drop size is an estimate, so more digits would be false precision.
export function formatGallons(gallons) {
  if (!Number.isFinite(gallons)) return '–';
  return Number(gallons.toPrecision(3)).toLocaleString('en-US', { maximumFractionDigits: gallons < 10 ? 1 : 0 });
}

export function formatPercent(diff) {
  if (!Number.isFinite(diff)) return '–';
  if (diff === 0) return 'exact match';
  return `${Number(Math.abs(diff).toFixed(1))}% ${diff > 0 ? 'over' : 'under'}`;
}
