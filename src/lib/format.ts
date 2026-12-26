import {
  CurrencyCode,
  FirestoreTimestampLike,
  MOVEMENT_LABELS,
  MovementType,
  SCHEMA_LIMITS,
} from '../types';

export function formatTimestamp(ts?: FirestoreTimestampLike | string | null): string {
  if (!ts) return '—';
  let date: Date;
  if (typeof ts === 'string') {
    date = new Date(ts);
  } else if (typeof ts.toDate === 'function') {
    date = ts.toDate();
  } else {
    return '—';
  }
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatShortDate(ts?: FirestoreTimestampLike | string | null): string {
  if (!ts) return '—';
  let date: Date;
  if (typeof ts === 'string') {
    date = new Date(ts);
  } else if (typeof ts.toDate === 'function') {
    date = ts.toDate();
  } else {
    return '—';
  }
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

export function formatCurrency(amount: number, currency: CurrencyCode = 'USD'): string {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

export function generateReferenceNo(type: MovementType): string {
  const prefix = MOVEMENT_LABELS[type].prefix;
  const year = new Date().getFullYear();
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  const seq = String(Math.floor(100 + Math.random() * 899));
  return `${prefix}-${year}-${seq}${suffix.slice(0, 1)}`;
}

export function normalizeAssetTag(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, SCHEMA_LIMITS.assetTagMax);
}

export function normalizeLocationCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, SCHEMA_LIMITS.locationCodeMax);
}

export function sanitizeText(raw: string, maxLen: number): string {
  return raw.trim().slice(0, maxLen);
}

export function extractTagFromQr(rawPayload: string): string {
  const trimmed = rawPayload.trim();
  if (trimmed.toUpperCase().startsWith('TLG:')) {
    return trimmed.slice(4).trim().toUpperCase();
  }
  return trimmed.toUpperCase();
}

export function makeQrPayload(assetTag: string): string {
  return `TLG:${normalizeAssetTag(assetTag)}`.slice(0, SCHEMA_LIMITS.qrPayloadMax);
}

const SCAN_SOUND_KEY = 'tagledger_scan_sound';
let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {
      // Ignore autoplay rejection until next user gesture
    });
  }
  return sharedAudioCtx;
}

export function unlockScanAudio(): void {
  try {
    getAudioContext();
  } catch {
    // Ignore unsupported audio contexts
  }
}

export function isScanSoundEnabled(): boolean {
  try {
    return localStorage.getItem(SCAN_SOUND_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setScanSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SCAN_SOUND_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  type: OscillatorType,
  peakGain: number
): void {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(peakGain, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function triggerScanFeedback(
  tone: 'ok' | 'warn' | 'unknown' | 'error' = 'ok',
  options?: {sound?: boolean}
): void {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(
        tone === 'ok'
          ? 40
          : tone === 'warn'
          ? [30, 30, 30]
          : [80, 45, 80]
      );
    }
  } catch {
    // Ignore unsupported vibration APIs
  }

  const shouldPlay = options?.sound ?? isScanSoundEnabled();
  if (!shouldPlay) return;

  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (tone === 'ok') {
      // Crisp ascending dual-tone confirmation beep (A5 -> D6)
      playTone(ctx, 880, 0, 0.075, 'triangle', 0.14);
      playTone(ctx, 1174.66, 0.07, 0.11, 'triangle', 0.14);
    } else if (tone === 'warn') {
      // Short double mid-pitch pip (already scanned / duplicate)
      playTone(ctx, 523.25, 0, 0.06, 'sine', 0.11);
      playTone(ctx, 523.25, 0.09, 0.06, 'sine', 0.11);
    } else {
      // Distinct descending two-note alert beep (unknown code / error)
      playTone(ctx, 310, 0, 0.11, 'sawtooth', 0.07);
      playTone(ctx, 220, 0.11, 0.16, 'sawtooth', 0.07);
    }
  } catch {
    // Ignore blocked audio contexts
  }
}

export function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escapeCell = (val: string | number) => {
    let s = String(val ?? '');
    // Prevent CSV formula injection in Excel / Sheets.
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    if (/[",\n\r]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const csv = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob([csv], {type: 'text/csv;charset=utf-8;'});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function getWarrantyState(warrantyEnd: string): {label: string; tone: 'nominal' | 'caution' | 'alert' | 'muted'} {
  if (!warrantyEnd) return {label: 'No warranty date', tone: 'muted'};
  const end = new Date(`${warrantyEnd}T23:59:59`);
  if (Number.isNaN(end.getTime())) return {label: warrantyEnd, tone: 'muted'};
  const diffDays = Math.ceil((end.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return {label: `Expired ${warrantyEnd}`, tone: 'alert'};
  if (diffDays <= 60) return {label: `${diffDays}d left (${warrantyEnd})`, tone: 'caution'};
  return {label: `Valid to ${warrantyEnd}`, tone: 'nominal'};
}

export function getDueState(
  expectedReturnDate?: string,
  status?: string
): {isOverdue: boolean; label: string; tone: 'nominal' | 'caution' | 'alert' | 'muted'} {
  if (!expectedReturnDate || status !== 'assigned') {
    return {isOverdue: false, label: '', tone: 'muted'};
  }
  const due = new Date(`${expectedReturnDate}T23:59:59`);
  if (Number.isNaN(due.getTime())) return {isOverdue: false, label: '', tone: 'muted'};
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.floor((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) {
    return {isOverdue: true, label: `Overdue ${Math.abs(diffDays)}d`, tone: 'alert'};
  }
  if (diffDays <= 2) {
    return {isOverdue: false, label: diffDays === 0 ? 'Due today' : `Due in ${diffDays}d`, tone: 'caution'};
  }
  return {isOverdue: false, label: `Due ${expectedReturnDate}`, tone: 'nominal'};
}

export function isLowStock(asset: {isSerialized: boolean; quantity: number; minStock?: number; status: string}): boolean {
  if (asset.isSerialized || asset.status === 'retired') return false;
  if (typeof asset.minStock !== 'number' || asset.minStock <= 0) return false;
  return asset.quantity <= asset.minStock;
}

export function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  // Local calendar day, not UTC: Nepal is UTC+5:45 and toISOString() would
  // report the previous day in the early morning.
  return localDateIso(d);
}

// Local calendar date (YYYY-MM-DD). Nepal is UTC+5:45, so toISOString()
// would report the previous day between midnight and 05:45 local time.
export function localDateIso(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && next === '\n') i++;
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((c) => c.length > 0)) rows.push(row);
  }
  return rows;
}

export function normalizeMac(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-F0-9]/g, '').match(/.{1,2}/g)?.join(':') || raw.trim().toUpperCase();
}

export function formatQtyWithUnit(qty: number, unitType?: 'pcs' | 'meters' | 'box' | 'roll'): string {
  if (!unitType || unitType === 'pcs') return String(qty);
  if (unitType === 'meters') return `${qty} m`;
  if (unitType === 'roll') return `${qty} roll`;
  return `${qty} box`;
}

export function getBatteryAgeLabel(manufactureDate?: string): {label: string; tone: 'nominal' | 'caution' | 'alert' | 'muted'} {
  if (!manufactureDate) return {label: '—', tone: 'muted'};
  const mfg = new Date(`${manufactureDate}T00:00:00`);
  if (Number.isNaN(mfg.getTime())) return {label: manufactureDate, tone: 'muted'};
  const months = Math.floor((Date.now() - mfg.getTime()) / (1000 * 60 * 60 * 24 * 30.4));
  if (months >= 36) return {label: `${months} mo old (Replace soon)`, tone: 'alert'};
  if (months >= 24) return {label: `${months} mo old`, tone: 'caution'};
  return {label: `${Math.max(0, months)} mo old`, tone: 'nominal'};
}

export function createClientId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '').slice(0, 20);
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}
