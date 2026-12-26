/**
 * Lightweight offline Gregorian (AD) <-> Nepali Bikram Sambat (BS) date converter.
 * Covers BS 2075–2088 (AD 2018–2032) with exact month-day tables for local
 * accounting, slips, invoices, warranty cards, and VAT CSV exports.
 */
import {localDateIso} from './format';

export const BS_MONTHS = [
  'Baisakh',
  'Jestha',
  'Ashadh',
  'Shrawan',
  'Bhadra',
  'Ashwin',
  'Kartik',
  'Mangsir',
  'Poush',
  'Magh',
  'Falgun',
  'Chaitra',
] as const;

// Number of days in each BS month [Baisakh..Chaitra] for BS years 2075..2088
// Anchor: 2075-01-01 BS == 2018-04-14 AD (UTC midnight)
const BS_ANCHOR_YEAR = 2075;
const AD_ANCHOR_UTC = Date.UTC(2018, 3, 14); // 2018-04-14

const BS_MONTH_DAYS: Record<number, number[]> = {
  2075: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2076: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2077: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2078: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2079: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2080: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2081: [31, 31, 32, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2082: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2083: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2084: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2085: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2086: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2087: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2088: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
};

export interface BsDate {
  year: number;
  month: number; // 1..12
  day: number; // 1..32
  monthName: string;
}

const MS_PER_DAY = 86_400_000;

export function adToBs(input: Date | string | null | undefined): BsDate | null {
  if (!input) return null;
  let y: number;
  let m: number;
  let day: number;
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      // Calendar-only string: take the day as written.
      [y, m, day] = trimmed.split('-').map(Number);
    } else {
      const parsed = new Date(trimmed);
      if (Number.isNaN(parsed.getTime())) return null;
      // Nepal is UTC+5:45: use the local calendar day, not the UTC one.
      y = parsed.getFullYear();
      m = parsed.getMonth() + 1;
      day = parsed.getDate();
    }
  } else {
    if (Number.isNaN(input.getTime())) return null;
    y = input.getFullYear();
    m = input.getMonth() + 1;
    day = input.getDate();
  }

  const targetUtc = Date.UTC(y, m - 1, day);
  let diffDays = Math.floor((targetUtc - AD_ANCHOR_UTC) / MS_PER_DAY);
  if (diffDays < 0) return null;

  let year = BS_ANCHOR_YEAR;
  while (BS_MONTH_DAYS[year]) {
    const days = BS_MONTH_DAYS[year];
    for (let m = 0; m < 12; m++) {
      if (diffDays < days[m]) {
        return {
          year,
          month: m + 1,
          day: diffDays + 1,
          monthName: BS_MONTHS[m],
        };
      }
      diffDays -= days[m];
    }
    year += 1;
  }
  return null;
}

export function formatBsDate(input: Date | string | null | undefined, style: 'iso' | 'short' = 'iso'): string {
  const bs = adToBs(input);
  if (!bs) return '';
  if (style === 'short') {
    return `${bs.day} ${bs.monthName} ${bs.year} BS`;
  }
  return `${bs.year}-${String(bs.month).padStart(2, '0')}-${String(bs.day).padStart(2, '0')} BS`;
}

export function formatDualDate(input: Date | string | null | undefined): string {
  if (!input) return '—';
  const adStr =
    typeof input === 'string'
      ? input.slice(0, 10)
      : localDateIso(input);
  const bsStr = formatBsDate(input, 'iso');
  return bsStr ? `${adStr} AD · ${bsStr}` : adStr;
}
