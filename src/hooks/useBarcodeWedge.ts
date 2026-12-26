import {useCallback, useEffect, useRef, useState} from 'react';

export type HardwareScanSource = 'wedge' | 'laser';

export interface HardwareScanEvent {
  code: string;
  source: HardwareScanSource;
  at: number;
  length: number;
  avgGapMs: number;
}

interface UseBarcodeWedgeOptions {
  /** Whether the global keyboard-wedge listener is active. */
  enabled: boolean;
  /** Callback invoked when a complete hardware barcode scan is captured. */
  onScan: (code: string, meta: HardwareScanEvent) => void;
  /** Maximum average/step interval (ms) between consecutive keystrokes to qualify as a scanner burst. */
  maxInterKeyMs?: number;
  /** Minimum barcode length before a suffix key triggers capture. */
  minLength?: number;
  /** Optional idle flush (ms) for scanners configured without an Enter/Tab suffix. */
  idleFlushMs?: number;
  /** Suppress identical consecutive hardware scans within this window (ms). */
  duplicateCooldownMs?: number;
}

export function cleanScannedBarcode(raw: string): string {
  // Strip ASCII control chars (STX/ETX/CR/LF/TAB/GS) emitted by some HID/DataWedge devices
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[\u0000-\u001F\u007F]/g, '').trim();
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.dataset.wedgeBypass === 'true') return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

/**
 * Listens globally for USB HID keyboard-wedge barcode scanners and Bluetooth/mobile
 * hardware laser scanners (Zebra DataWedge, Honeywell, Sunmi, Urovo, etc.).
 * Distinguishes rapid scanner bursts from human typing via inter-keystroke timing.
 */
export function useBarcodeWedge({
  enabled,
  onScan,
  maxInterKeyMs = 55,
  minLength = 3,
  idleFlushMs = 140,
  duplicateCooldownMs = 600,
}: UseBarcodeWedgeOptions) {
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  const bufferRef = useRef('');
  const gapsRef = useRef<number[]>([]);
  const lastKeyTimeRef = useRef(0);
  const idleTimerRef = useRef<number | null>(null);
  const lastDispatchRef = useRef<{code: string; at: number}>({code: '', at: 0});
  const pulseTimerRef = useRef<number | null>(null);

  const [lastHardwareScan, setLastHardwareScan] = useState<HardwareScanEvent | null>(null);
  const [pulseActive, setPulseActive] = useState(false);

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const resetBuffer = useCallback(() => {
    bufferRef.current = '';
    gapsRef.current = [];
    lastKeyTimeRef.current = 0;
    clearIdleTimer();
  }, [clearIdleTimer]);

  const dispatchScan = useCallback(
    (rawCode: string, source: HardwareScanSource, avgGapMs: number) => {
      const code = cleanScannedBarcode(rawCode);
      if (code.length < minLength) return;

      const now = Date.now();
      if (
        lastDispatchRef.current.code === code &&
        now - lastDispatchRef.current.at < duplicateCooldownMs
      ) {
        return;
      }
      lastDispatchRef.current = {code, at: now};

      const evt: HardwareScanEvent = {
        code,
        source,
        at: now,
        length: code.length,
        avgGapMs: Math.round(avgGapMs),
      };
      setLastHardwareScan(evt);
      setPulseActive(true);
      if (pulseTimerRef.current !== null) window.clearTimeout(pulseTimerRef.current);
      pulseTimerRef.current = window.setTimeout(() => setPulseActive(false), 750);

      onScanRef.current(code, evt);
    },
    [minLength, duplicateCooldownMs]
  );

  /**
   * Direct hook for mobile hardware laser inputs (paste / Android intent / locked focus input).
   */
  const submitHardwareScan = useCallback(
    (rawCode: string, source: HardwareScanSource = 'laser') => {
      resetBuffer();
      dispatchScan(rawCode, source, 0);
    },
    [resetBuffer, dispatchScan]
  );

  useEffect(() => {
    if (!enabled) {
      resetBuffer();
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (isEditableElement(e.target)) return;

      const now = performance.now();
      const isTerminator =
        e.key === 'Enter' || e.key === 'NumpadEnter' || e.key === 'Tab';

      if (isTerminator) {
        const buf = bufferRef.current;
        const gaps = gapsRef.current;
        const lastGap = lastKeyTimeRef.current ? now - lastKeyTimeRef.current : Infinity;
        const avgGap =
          gaps.length > 0 ? gaps.reduce((sum, g) => sum + g, 0) / gaps.length : 0;

        // Require rapid inter-key timing so pressing Enter on a focused button never falsely fires
        const looksLikeBurst =
          buf.length >= minLength &&
          gaps.length >= Math.max(1, minLength - 2) &&
          avgGap <= maxInterKeyMs &&
          lastGap <= maxInterKeyMs * 3;

        if (looksLikeBurst) {
          e.preventDefault();
          e.stopPropagation();
          resetBuffer();
          dispatchScan(buf, 'wedge', avgGap);
        } else if (buf.length > 0) {
          resetBuffer();
        }
        return;
      }

      // Ignore non-printable navigation/modifier keys during a scan
      if (e.key.length !== 1) return;

      const delta = lastKeyTimeRef.current ? now - lastKeyTimeRef.current : 0;
      if (lastKeyTimeRef.current && delta > maxInterKeyMs * 1.5) {
        // Too slow — treat as start of a potential new burst
        bufferRef.current = e.key;
        gapsRef.current = [];
      } else {
        if (lastKeyTimeRef.current) {
          gapsRef.current.push(delta);
        }
        bufferRef.current += e.key;
      }
      lastKeyTimeRef.current = now;

      // Optional fallback flush for scanners that omit Enter/Tab suffixes
      clearIdleTimer();
      if (idleFlushMs > 0) {
        idleTimerRef.current = window.setTimeout(() => {
          const buf = bufferRef.current;
          const gaps = gapsRef.current;
          const avgGap =
            gaps.length > 0 ? gaps.reduce((sum, g) => sum + g, 0) / gaps.length : Infinity;
          // Higher minimum length (6) prevents accidental flush on brief rapid human keys
          if (buf.length >= Math.max(minLength, 6) && avgGap <= Math.min(maxInterKeyMs, 40)) {
            resetBuffer();
            dispatchScan(buf, 'wedge', avgGap);
          } else {
            resetBuffer();
          }
        }, idleFlushMs);
      }
    };

    const handlePaste = (e: ClipboardEvent) => {
      if (isEditableElement(e.target)) return;
      const text = e.clipboardData?.getData('text') || '';
      const cleaned = cleanScannedBarcode(text);
      if (cleaned.length >= minLength && cleaned.length <= 128 && !cleaned.includes(' ')) {
        e.preventDefault();
        dispatchScan(cleaned, 'laser', 0);
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('paste', handlePaste);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('paste', handlePaste);
      clearIdleTimer();
    };
  }, [
    enabled,
    maxInterKeyMs,
    minLength,
    idleFlushMs,
    resetBuffer,
    clearIdleTimer,
    dispatchScan,
  ]);

  useEffect(() => {
    return () => {
      clearIdleTimer();
      if (pulseTimerRef.current !== null) window.clearTimeout(pulseTimerRef.current);
    };
  }, [clearIdleTimer]);

  return {lastHardwareScan, pulseActive, submitHardwareScan};
}
