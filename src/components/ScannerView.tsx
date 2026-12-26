import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import jsQR from 'jsqr';
import {
  ArrowLeftRight,
  Camera,
  CameraOff,
  CheckCircle2,
  ClipboardCheck,
  FileWarning,
  Flashlight,
  Lock,
  PackagePlus,
  Plus,
  Printer,
  RotateCcw,
  ScanBarcode,
  Search,
  Send,
  Trash2,
  Unlock,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import {useBarcodeWedge} from '../hooks/useBarcodeWedge';
import {
  addDaysIso,
  createClientId,
  extractTagFromQr,
  formatQtyWithUnit,
  generateReferenceNo,
  getBatteryAgeLabel,
  getDueState,
  getWarrantyState,
  isLowStock,
  isScanSoundEnabled,
  makeQrPayload,
  normalizeAssetTag,
  normalizeLocationCode,
  normalizeMac,
  setScanSoundEnabled,
  triggerScanFeedback,
  unlockScanAudio,
} from '../lib/format';
import {SIMULATOR_PRESET_TAGS} from '../lib/seedData';
import {
  AdjustmentRequestPayload,
  AssetCategory,
  AssetCondition,
  AssetRecord,
  AssetStatus,
  AssetUnitType,
  CATEGORY_LABELS,
  CHECK_IN_ACCESSORIES,
  CONDITION_LABELS,
  CPE_STAGE_META,
  CurrencyCode,
  LocationRecord,
  MovementPayload,
  RegisterAssetPayload,
  SlipData,
} from '../types';
import {ModalShell, StatusLabel} from './UI';

type ScanMode = 'single' | 'batch_grn' | 'batch_audit';
type QuickActionType = Exclude<MovementPayload['type'], 'audit'> | 'audit' | 'request_adjustment';

interface ScannerViewProps {
  assets: AssetRecord[];
  locations: LocationRecord[];
  isAdmin: boolean;
  isOnline: boolean;
  actorName: string;
  onExecuteMovement: (payload: MovementPayload, currentAsset: AssetRecord | undefined) => Promise<SlipData | null>;
  onRegisterAsset: (payload: RegisterAssetPayload) => Promise<SlipData | null>;
  onCommitBatch: (
    items: MovementPayload[],
    sessionName: string,
    location: LocationRecord,
    mode: 'batch_grn' | 'batch_audit'
  ) => Promise<SlipData | null>;
  onSubmitAdjustment: (payload: AdjustmentRequestPayload) => Promise<void>;
  onOpenLabelForAsset: (assetId: string) => void;
  onOpenSlip: (slip: SlipData) => void;
  onCreateLocation?: (name: string, code: string) => Promise<string | null>;
}

export const ScannerView: React.FC<ScannerViewProps> = ({
  assets,
  locations,
  isAdmin,
  isOnline,
  onExecuteMovement,
  onRegisterAsset,
  onCommitBatch,
  onSubmitAdjustment,
  onOpenLabelForAsset,
  onOpenSlip,
  onCreateLocation,
}) => {
  const [scanMode, setScanMode] = useState<ScanMode>('single');
  const [manualInput, setManualInput] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => isScanSoundEnabled());
  const [wedgeEnabled, setWedgeEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('tagledger_wedge_enabled') !== 'false';
    } catch {
      return true;
    }
  });
  const [laserLock, setLaserLock] = useState(false);
  const [laserBuffer, setLaserBuffer] = useState('');
  const laserInputRef = useRef<HTMLInputElement | null>(null);
  const [scanFlash, setScanFlash] = useState<'none' | 'ok' | 'error' | 'warn'>('none');
  const flashTimerRef = useRef<number | null>(null);

  const pulseScanFlash = useCallback((tone: 'ok' | 'error' | 'warn') => {
    setScanFlash(tone);
    if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => setScanFlash('none'), 450);
  }, []);

  useEffect(() => () => {
    if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
  }, []);

  const toggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    setScanSoundEnabled(next);
    if (next) {
      unlockScanAudio();
      triggerScanFeedback('ok', {sound: true});
    }
  };

  const toggleWedge = () => {
    const next = !wedgeEnabled;
    setWedgeEnabled(next);
    try {
      localStorage.setItem('tagledger_wedge_enabled', String(next));
    } catch {
      // ignore storage errors
    }
    if (!next) setLaserLock(false);
  };

  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [unknownCode, setUnknownCode] = useState<string | null>(null);
  const [activeAction, setActiveAction] = useState<QuickActionType | null>(null);
  const [sessionHistory, setSessionHistory] = useState<
    {tag: string; label: string; found: boolean; at: string; source?: string}[]
  >([]);

  // Batch scanning state
  const [batchLocationId, setBatchLocationId] = useState<string>('');
  const [batchItems, setBatchItems] = useState<{asset: AssetRecord; qty: number; note: string}[]>([]);
  const [batchNote, setBatchNote] = useState('');
  const [flagUnscannedMissing, setFlagUnscannedMissing] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Action form state
  const [actionLocId, setActionLocId] = useState('');
  const [actionCustodian, setActionCustodian] = useState('');
  const [actionDueDate, setActionDueDate] = useState('');
  const [actionSubId, setActionSubId] = useState('');
  const [actionSubPhone, setActionSubPhone] = useState('');
  const [actionPonPort, setActionPonPort] = useState('');
  const [actionQty, setActionQty] = useState(1);
  const [actionCondition, setActionCondition] = useState<AssetCondition>('good');
  const [actionAccessories, setActionAccessories] = useState<string[]>([]);
  const [actionNotes, setActionNotes] = useState('');
  const [adjType, setAdjType] = useState<'quantity_adjustment' | 'discrepancy' | 'retire_asset'>('discrepancy');
  const [adjDelta, setAdjDelta] = useState(0);
  const [adjStatus, setAdjStatus] = useState<'unchanged' | 'available' | 'missing' | 'maintenance' | 'retired'>('missing');

  // Unknown QR registration state
  const [regName, setRegName] = useState('');
  const [regCategory, setRegCategory] = useState<AssetCategory>('cpe');
  const [regMfg, setRegMfg] = useState('');
  const [regModel, setRegModel] = useState('');
  const [regSerial, setRegSerial] = useState('');
  const [regSecondarySerial, setRegSecondarySerial] = useState('');
  const [regMac, setRegMac] = useState('');
  const [regGpon, setRegGpon] = useState('');
  const [regUnitType, setRegUnitType] = useState<AssetUnitType>('pcs');
  const [regMfgDate, setRegMfgDate] = useState('');
  const [regSerialized, setRegSerialized] = useState(true);
  const [regQty, setRegQty] = useState(1);
  const [regMinStock, setRegMinStock] = useState('');
  const [regLocId, setRegLocId] = useState('');
  const [newLocName, setNewLocName] = useState('HQ Store');
  const [newLocCode, setNewLocCode] = useState('HQ-STORE');
  const [creatingLoc, setCreatingLoc] = useState(false);
  const [locError, setLocError] = useState('');
  const [regCond, setRegCond] = useState<AssetCondition>('new');
  const [regWarranty, setRegWarranty] = useState('');
  const [regNotes, setRegNotes] = useState('');
  const [regCost, setRegCost] = useState('');
  const [regCurrency, setRegCurrency] = useState<CurrencyCode>('NPR');
  const [regVendor, setRegVendor] = useState('');
  const [regPo, setRegPo] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastScanRef = useRef<{code: string; time: number}>({code: '', time: 0});
  // Latest decode handler / modal state for the rAF loop (avoids stale closures).
  const decodeRef = useRef<(code: string) => void>(() => {});
  const modalOpenRef = useRef(false);
  const startingRef = useRef(false);
  const mountedRef = useRef(true);

  const activeAsset = useMemo(
    () => assets.find((a) => a.id === selectedAssetId) || null,
    [assets, selectedAssetId]
  );

  useEffect(() => {
    if (!batchLocationId && locations.length > 0) setBatchLocationId(locations[0].id);
    if (!regLocId && locations.length > 0) setRegLocId(locations[0].id);
  }, [locations, batchLocationId, regLocId]);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleDecodedCode = useCallback(
    (rawCode: string, source: 'camera' | 'manual' | 'simulator' | 'wedge' | 'laser' = 'manual') => {
      unlockScanAudio();
      const normalized = normalizeAssetTag(extractTagFromQr(rawCode));
      if (!normalized) {
        triggerScanFeedback('error', {sound: soundEnabled});
        pulseScanFlash('error');
        return;
      }

      const rawUpper = rawCode.trim().toUpperCase();
      const rawMacNorm = rawUpper.replace(/[^A-F0-9]/g, '');
      const match = assets.find((a) => {
        const assetMacNorm = (a.macAddress || '').toUpperCase().replace(/[^A-F0-9]/g, '');
        return (
          a.assetTag.toUpperCase() === normalized ||
          extractTagFromQr(a.qrPayload) === normalized ||
          a.serialNumber.toUpperCase() === normalized ||
          (a.serialNumber && a.serialNumber.toUpperCase() === rawUpper) ||
          (a.secondarySerial && a.secondarySerial.toUpperCase() === rawUpper) ||
          (a.gponSn && a.gponSn.toUpperCase() === rawUpper) ||
          (a.subscriberId && a.subscriberId.toUpperCase() === rawUpper) ||
          (rawMacNorm.length >= 6 && assetMacNorm && assetMacNorm === rawMacNorm)
        );
      });

      const timeStr = new Date().toLocaleTimeString([], {hour: '2-digit', minute: '2-digit', second: '2-digit'});
      const sourceLabel =
        source === 'wedge'
          ? 'USB'
          : source === 'laser'
          ? 'Laser'
          : source === 'camera'
          ? 'QR'
          : source === 'simulator'
          ? 'Sim'
          : 'Manual';

      if (match) {
        const alreadyInBatch = scanMode !== 'single' && batchItems.some((p) => p.asset.id === match.id);
        const isDuplicateSerialized = alreadyInBatch && (scanMode === 'batch_audit' || match.isSerialized);
        triggerScanFeedback(isDuplicateSerialized ? 'warn' : 'ok', {sound: soundEnabled});
        pulseScanFlash(isDuplicateSerialized ? 'warn' : 'ok');
        setSessionHistory((prev) =>
          [
            {
              tag: match.assetTag,
              label: isDuplicateSerialized ? `${match.name} (already scanned)` : match.name,
              found: true,
              at: timeStr,
              source: sourceLabel,
            },
            ...prev,
          ].slice(0, 8)
        );
        if (scanMode === 'single') {
          setSelectedAssetId(match.id);
          setActiveAction(null);
          setUnknownCode(null);
        } else {
          setBatchItems((prev) => {
            const exists = prev.find((p) => p.asset.id === match.id);
            if (exists) {
              if (scanMode === 'batch_grn' && !match.isSerialized) {
                return prev.map((p) => (p.asset.id === match.id ? {...p, qty: p.qty + 1} : p));
              }
              return prev;
            }
            return [{asset: match, qty: 1, note: ''}, ...prev];
          });
        }
      } else {
        triggerScanFeedback('error', {sound: soundEnabled});
        pulseScanFlash('error');
        setSessionHistory((prev) =>
          [{tag: normalized, label: 'Unregistered code', found: false, at: timeStr, source: sourceLabel}, ...prev].slice(0, 8)
        );
        setUnknownCode(normalized);
        setRegName('');
        setRegSerial('');
        setRegSecondarySerial('');
        setRegMac('');
        setRegGpon('');
        setRegUnitType('pcs');
        setRegMfgDate('');
        setRegModel('');
        setRegMfg('');
        setRegMinStock('');
        setRegNotes('');
        if (locations.length > 0 && !regLocId) setRegLocId(locations[0].id);
      }
    },
    [assets, scanMode, batchItems, locations, regLocId, soundEnabled, pulseScanFlash]
  );

  const modalOpen = Boolean(unknownCode || activeAction);

  useEffect(() => {
    decodeRef.current = (code) => handleDecodedCode(code, 'camera');
  }, [handleDecodedCode]);

  useEffect(() => {
    modalOpenRef.current = modalOpen;
  }, [modalOpen]);
  const {lastHardwareScan, pulseActive: wedgePulse, submitHardwareScan} = useBarcodeWedge({
    enabled: wedgeEnabled && !modalOpen,
    onScan: (code, meta) => {
      handleDecodedCode(code, meta.source);
    },
  });

  // Keep mobile hardware laser input focused when Laser Focus Lock is enabled
  useEffect(() => {
    if (!laserLock || !wedgeEnabled || modalOpen) return;
    laserInputRef.current?.focus();
    const onRefocus = () => {
      window.setTimeout(() => {
        if (!modalOpen && laserLock) {
          const active = document.activeElement;
          if (
            !(active instanceof HTMLElement) ||
            (active.tagName !== 'INPUT' && active.tagName !== 'TEXTAREA' && active.tagName !== 'SELECT')
          ) {
            laserInputRef.current?.focus();
          }
        }
      }, 60);
    };
    window.addEventListener('pointerup', onRefocus);
    return () => window.removeEventListener('pointerup', onRefocus);
  }, [laserLock, wedgeEnabled, modalOpen]);

  const startCamera = async () => {
    unlockScanAudio();
    setCameraError(null);
    if (startingRef.current || streamRef.current) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      triggerScanFeedback('error', {sound: soundEnabled});
      setCameraError(
        !window.isSecureContext
          ? 'Camera needs HTTPS on phones. Open the app via https://<LAN-IP>:3003 (install guide shows how) or use localhost. Meanwhile, use the quick-tap simulator or manual tag input below.'
          : 'Camera API unavailable in this browser. Use the quick-tap simulator or manual tag input below.'
      );
      return;
    }
    startingRef.current = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {facingMode: {ideal: 'environment'}, width: {ideal: 1280}, height: {ideal: 720}},
        audio: false,
      });
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      const track = stream.getVideoTracks()[0];
      const caps = (track.getCapabilities?.() || {}) as {torch?: boolean};
      setTorchSupported(Boolean(caps.torch));

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);

      let lastTick = 0;
      const scanLoop = (now: number) => {
        if (!streamRef.current) return;
        // Skip decoding while a modal is open so the registration form
        // is not reset by the QR code still in front of the camera.
        if (!modalOpenRef.current && now - lastTick > 90 && videoRef.current && videoRef.current.readyState === 4) {
          lastTick = now;
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (canvas) {
            const w = Math.min(640, video.videoWidth);
            const h = Math.round((video.videoHeight / video.videoWidth) * w) || 480;
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d', {willReadFrequently: true});
            if (ctx) {
              ctx.drawImage(video, 0, 0, w, h);
              const imgData = ctx.getImageData(0, 0, w, h);
              const qr = jsQR(imgData.data, w, h, {inversionAttempts: 'dontInvert'});
              if (qr?.data) {
                const nowMs = Date.now();
                if (qr.data !== lastScanRef.current.code || nowMs - lastScanRef.current.time > 2200) {
                  lastScanRef.current = {code: qr.data, time: nowMs};
                  decodeRef.current(qr.data);
                }
              }
            }
          }
        }
        rafRef.current = requestAnimationFrame(scanLoop);
      };
      rafRef.current = requestAnimationFrame(scanLoop);
    } catch (err) {
      stopCamera();
      triggerScanFeedback('error', {sound: soundEnabled});
      const msg = err instanceof Error ? err.message : 'Camera permission denied.';
      setCameraError(`Unable to access camera (${msg}). Use the quick-tap simulator or manual code box below.`);
    } finally {
      startingRef.current = false;
    }
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      const next = !torchOn;
      await track.applyConstraints({advanced: [{torch: next} as MediaTrackConstraintSet]});
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const openActionPanel = (action: QuickActionType) => {
    if (!activeAsset) return;
    setActiveAction(action);
    setActionLocId(activeAsset.locationId || locations[0]?.id || '');
    setActionCustodian(action === 'issue' ? '' : activeAsset.assignedTo || '');
    setActionDueDate('');
    setActionSubId(activeAsset.subscriberId || '');
    setActionSubPhone(activeAsset.subscriberPhone || '');
    setActionPonPort(activeAsset.ponPort || '');
    setActionQty(activeAsset.unitType === 'meters' ? Math.min(50, Math.max(1, activeAsset.quantity)) : 1);
    setActionCondition(activeAsset.condition);
    setActionAccessories([]);
    setActionNotes('');
  };

  const handleConfirmTransferReceipt = async (asset: AssetRecord) => {
    setSubmitting(true);
    try {
      const refNo = generateReferenceNo('return');
      const slip = await onExecuteMovement(
        {
          assetId: asset.id,
          assetTag: asset.assetTag,
          assetName: asset.name,
          serialNumber: asset.serialNumber,
          type: 'return',
          quantityDelta: 0,
          newStatus: 'available',
          fromLocationId: asset.locationId,
          fromLocationName: asset.locationName,
          toLocationId: asset.locationId,
          toLocationName: asset.locationName,
          custodianName: '',
          notes: 'Transfer shipment received and verified at destination.',
          referenceNo: refNo,
        },
        asset
      );
      if (slip) onOpenSlip(slip);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAsset || !activeAction) return;
    setSubmitting(true);
    try {
      if (activeAction === 'request_adjustment') {
        await onSubmitAdjustment({
          assetId: activeAsset.id,
          assetTag: activeAsset.assetTag,
          requestType: adjType,
          reason: actionNotes.trim() || 'Requested from scanner',
          proposedQtyDelta: adjType === 'quantity_adjustment' ? adjDelta : 0,
          proposedStatus: adjType === 'retire_asset' ? 'retired' : adjStatus,
        });
        setActiveAction(null);
        return;
      }

      const targetLoc = locations.find((l) => l.id === actionLocId) || {
        id: activeAsset.locationId,
        name: activeAsset.locationName,
      };
      let nextStatus: AssetStatus = activeAsset.status;
      let qtyDelta = 0;

      if (activeAction === 'grn') {
        nextStatus = 'available';
        qtyDelta = activeAsset.isSerialized ? 0 : Math.max(1, actionQty);
      } else if (activeAction === 'issue') {
        nextStatus = activeAsset.isSerialized ? 'assigned' : activeAsset.quantity - actionQty <= 0 ? 'assigned' : 'available';
        qtyDelta = activeAsset.isSerialized ? -1 : -Math.max(1, actionQty);
      } else if (activeAction === 'return') {
        nextStatus = 'available';
        qtyDelta = activeAsset.isSerialized ? 1 : Math.max(1, actionQty);
      } else if (activeAction === 'transfer') {
        nextStatus = 'in_transit';
        qtyDelta = 0;
      } else if (activeAction === 'maintenance') {
        nextStatus = 'maintenance';
        qtyDelta = 0;
      } else if (activeAction === 'audit') {
        nextStatus = activeAsset.status;
        qtyDelta = 0;
      }

      const refNo = generateReferenceNo(activeAction);
      const slip = await onExecuteMovement(
        {
          assetId: activeAsset.id,
          assetTag: activeAsset.assetTag,
          assetName: activeAsset.name,
          serialNumber: activeAsset.serialNumber,
          type: activeAction,
          quantityDelta: qtyDelta,
          newStatus: nextStatus,
          fromLocationId: activeAsset.locationId,
          fromLocationName: activeAsset.locationName,
          toLocationId: targetLoc.id,
          toLocationName: targetLoc.name,
          custodianName: actionCustodian.trim(),
          expectedReturnDate: activeAction === 'issue' ? actionDueDate : '',
          ...(activeAction === 'issue'
            ? {
                subscriberId: actionSubId.trim(),
                subscriberName: actionSubId.trim() ? actionCustodian.trim() : '',
                subscriberPhone: actionSubPhone.trim(),
                ponPort: actionPonPort.trim(),
              }
            : {}),
          notes: actionNotes.trim(),
          condition: actionCondition,
          ...(activeAction === 'return' && actionAccessories.length > 0
            ? {accessoriesChecked: actionAccessories}
            : {}),
          referenceNo: refNo,
        },
        activeAsset
      );
      setActiveAction(null);
      if (slip && (activeAction === 'grn' || activeAction === 'issue' || activeAction === 'transfer' || activeAction === 'return')) {
        onOpenSlip(slip);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unknownCode || !regName.trim() || !regLocId) return;
    const loc = locations.find((l) => l.id === regLocId);
    if (!loc) return;
    setSubmitting(true);
    try {
      const refNo = generateReferenceNo('grn');
      const slip = await onRegisterAsset({
        assetTag: unknownCode,
        qrPayload: makeQrPayload(unknownCode),
        name: regName.trim(),
        category: regCategory,
        manufacturer: regMfg.trim(),
        model: regModel.trim(),
        serialNumber: regSerial.trim(),
        secondarySerial: regSecondarySerial.trim() || undefined,
        macAddress: regMac.trim() ? normalizeMac(regMac) : undefined,
        gponSn: regGpon.trim() || undefined,
        unitType: regUnitType,
        manufactureDate: regMfgDate || undefined,
        isSerialized: regSerialized,
        quantity: regSerialized ? 1 : Math.max(1, regQty),
        ...( !regSerialized && regMinStock !== '' ? {minStock: Math.max(0, Number(regMinStock) || 0)} : {} ),
        locationId: loc.id,
        locationName: loc.name,
        condition: regCond,
        warrantyEnd: regWarranty,
        notes: regNotes.trim(),
        referenceNo: refNo,
        unitCost: isAdmin && regCost ? Number(regCost) : undefined,
        currency: isAdmin ? regCurrency : undefined,
        vendor: isAdmin ? regVendor.trim() : undefined,
        poNumber: isAdmin ? regPo.trim() : undefined,
      });
      setUnknownCode(null);
      if (slip) onOpenSlip(slip);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCommitBatch = async () => {
    if (batchItems.length === 0) return;
    const loc = locations.find((l) => l.id === batchLocationId) || locations[0];
    if (!loc) return;
    setSubmitting(true);
    try {
      const refNo = generateReferenceNo(scanMode === 'batch_grn' ? 'grn' : 'audit');
      const batchId = `BCH-${createClientId().slice(0, 8).toUpperCase()}`;
      const payloads: MovementPayload[] = batchItems.map(({asset, qty, note}) => ({
        assetId: asset.id,
        assetTag: asset.assetTag,
        assetName: asset.name,
        serialNumber: asset.serialNumber,
        type: scanMode === 'batch_grn' ? 'grn' : 'audit',
        quantityDelta: scanMode === 'batch_grn' ? (asset.isSerialized ? 0 : qty) : 0,
        newStatus: scanMode === 'batch_grn' ? 'available' : asset.status,
        fromLocationId: asset.locationId,
        fromLocationName: asset.locationName,
        toLocationId: loc.id,
        toLocationName: loc.name,
        custodianName: '',
        notes: note || batchNote.trim() || (scanMode === 'batch_grn' ? 'Batch GRN receiving' : 'Batch cycle audit'),
        referenceNo: refNo,
        batchId,
      }));
      const slip = await onCommitBatch(
        payloads,
        `${scanMode === 'batch_grn' ? 'Batch GRN' : 'Audit Sweep'} — ${loc.name}`,
        loc,
        scanMode === 'batch_grn' ? 'batch_grn' : 'batch_audit'
      );
      if (scanMode === 'batch_audit' && flagUnscannedMissing && unscannedAtLocation.length > 0) {
        for (const missingAsset of unscannedAtLocation) {
          await onSubmitAdjustment({
            assetId: missingAsset.id,
            assetTag: missingAsset.assetTag,
            requestType: 'discrepancy',
            reason: `Not scanned during cycle audit at ${loc.name}${batchNote ? ` (${batchNote})` : ''}`,
            proposedQtyDelta: 0,
            proposedStatus: 'missing',
          });
        }
      }
      setBatchItems([]);
      setBatchNote('');
      setFlagUnscannedMissing(false);
      if (slip) onOpenSlip(slip);
    } finally {
      setSubmitting(false);
    }
  };

  const expectedAtLocation = useMemo(
    () => assets.filter((a) => a.locationId === batchLocationId && a.status !== 'retired'),
    [assets, batchLocationId]
  );

  const scannedIdSet = useMemo(() => new Set(batchItems.map((b) => b.asset.id)), [batchItems]);

  const unscannedAtLocation = useMemo(
    () => expectedAtLocation.filter((a) => !scannedIdSet.has(a.id)),
    [expectedAtLocation, scannedIdSet]
  );

  const unexpectedScannedCount = useMemo(
    () => batchItems.filter((b) => b.asset.locationId !== batchLocationId).length,
    [batchItems, batchLocationId]
  );

  const simulatorChips = useMemo(() => {
    if (assets.length > 0) {
      return assets.slice(0, 6).map((a) => ({
        tag: a.assetTag,
        label: a.name,
        sub: a.isSerialized ? a.status.replace('_', ' ') : `Qty ${a.quantity}`,
      }));
    }
    return SIMULATOR_PRESET_TAGS;
  }, [assets]);

  return (
    <div className="space-y-5">
      {/* Mode Switcher Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-ink tracking-tight">QR Scanner</h1>
          <p className="text-xs text-ink-muted mt-0.5">
            {isOnline
              ? 'Live camera lookup or quick-tap simulator synced to cloud'
              : 'Offline mode active — scans will queue locally until reconnected'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            onClick={toggleWedge}
            aria-pressed={wedgeEnabled}
            title={wedgeEnabled ? 'Disable USB & laser barcode listener' : 'Enable USB & laser barcode listener'}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              wedgeEnabled
                ? 'bg-surface border-line text-ink hover:bg-surface-subtle'
                : 'bg-surface-subtle border-line text-ink-subtle hover:text-ink'
            }`}
          >
            <ScanBarcode className={`w-3.5 h-3.5 ${wedgeEnabled ? 'text-accent' : ''}`} />
            <span>{wedgeEnabled ? 'Wedge On' : 'Wedge Off'}</span>
          </button>

          <button
            onClick={toggleSound}
            aria-pressed={soundEnabled}
            title={soundEnabled ? 'Mute scan beep sounds' : 'Enable scan beep sounds'}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              soundEnabled
                ? 'bg-surface border-line text-ink hover:bg-surface-subtle'
                : 'bg-surface-subtle border-line text-ink-subtle hover:text-ink'
            }`}
          >
            {soundEnabled ? <Volume2 className="w-3.5 h-3.5 text-nominal" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{soundEnabled ? 'Beep On' : 'Muted'}</span>
          </button>

          <div className="inline-flex items-center p-1 bg-surface-subtle border border-line rounded-lg">
            {[
              {id: 'single' as ScanMode, label: 'Single Lookup'},
              {id: 'batch_grn' as ScanMode, label: 'Batch GRN'},
              {id: 'batch_audit' as ScanMode, label: 'Batch Audit'},
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setScanMode(tab.id)}
                className={`px-3 py-1.5 min-h-[36px] text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  scanMode === tab.id
                    ? 'bg-surface text-ink shadow-xs border border-line'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main 2-Column Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT COLUMN: Camera + Manual + Quick-Tap Simulator */}
        <div className="lg:col-span-6 space-y-4">
          <div
            className={`bg-surface border rounded-xl overflow-hidden transition-shadow duration-200 ${
              scanFlash === 'ok'
                ? 'border-nominal ring-2 ring-nominal/40'
                : scanFlash === 'error'
                ? 'border-alert ring-2 ring-alert/40'
                : scanFlash === 'warn'
                ? 'border-caution ring-2 ring-caution/40'
                : 'border-line'
            }`}
          >
            <div className="relative aspect-[16/10] bg-[#0F172A] flex items-center justify-center overflow-hidden">
              <video
                ref={videoRef}
                playsInline
                muted
                className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
              />
              <canvas ref={canvasRef} className="hidden" />

              {cameraActive ? (
                <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                  <div className="relative w-52 h-52 sm:w-60 sm:h-60">
                    <span className="absolute top-0 left-0 w-7 h-7 border-t-2 border-l-2 border-white rounded-tl-md" />
                    <span className="absolute top-0 right-0 w-7 h-7 border-t-2 border-r-2 border-white rounded-tr-md" />
                    <span className="absolute bottom-0 left-0 w-7 h-7 border-b-2 border-l-2 border-white rounded-bl-md" />
                    <span className="absolute bottom-0 right-0 w-7 h-7 border-b-2 border-r-2 border-white rounded-br-md" />
                    <div className="absolute inset-x-2 top-0 h-0.5 bg-accent animate-scanline" />
                  </div>
                </div>
              ) : (
                <div className="text-center px-6 py-8">
                  <div className="w-12 h-12 rounded-xl bg-white/10 text-white mx-auto flex items-center justify-center mb-3">
                    <Camera className="w-6 h-6" />
                  </div>
                  <p className="text-sm font-medium text-white">Camera Ready</p>
                  <p className="text-xs text-white/70 mt-1 max-w-xs mx-auto">
                    Start live camera scanning for printed QR tags, or use the quick-tap simulator pad below.
                  </p>
                  <button
                    onClick={() => void startCamera()}
                    className="mt-4 inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] text-sm font-semibold bg-accent text-white rounded-lg hover:bg-accent-hover transition-colors"
                  >
                    <Camera className="w-4 h-4" />
                    Start Camera
                  </button>
                </div>
              )}

              {cameraActive && (
                <div className="absolute bottom-3 inset-x-3 flex items-center justify-between gap-2">
                  <button
                    onClick={stopCamera}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-medium bg-ink/80 text-white rounded-lg backdrop-blur-sm hover:bg-ink"
                  >
                    <CameraOff className="w-3.5 h-3.5" />
                    Stop Camera
                  </button>
                  {torchSupported && (
                    <button
                      onClick={() => void toggleTorch()}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-medium rounded-lg backdrop-blur-sm ${
                        torchOn ? 'bg-caution text-white' : 'bg-ink/80 text-white'
                      }`}
                    >
                      <Flashlight className="w-3.5 h-3.5" />
                      Torch
                    </button>
                  )}
                </div>
              )}
            </div>

            {cameraError && (
              <div className="px-4 py-3 bg-caution/10 border-t border-caution/20 text-xs text-caution">
                {cameraError}
              </div>
            )}

            {/* Manual Code Entry */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!manualInput.trim()) return;
                handleDecodedCode(manualInput);
                setManualInput('');
              }}
              className="p-4 border-t border-line flex items-center gap-2"
            >
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  placeholder="Enter tag, serial, MAC, GPON SN, or PPPoE ID"
                  className="w-full min-h-[44px] pl-9 pr-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg text-ink placeholder:text-ink-subtle placeholder:font-sans focus:outline-none focus:ring-2 focus:ring-accent/30 focus:border-accent"
                />
              </div>
              <button
                type="submit"
                className="min-h-[44px] px-4 text-sm font-medium bg-ink text-white rounded-lg hover:bg-ink/90 transition-colors whitespace-nowrap shrink-0"
              >
                Lookup
              </button>
            </form>

            {/* Hardware USB Wedge & Mobile Laser Capture Strip */}
            <div className="px-4 py-2.5 bg-surface-subtle/60 border-t border-line flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <ScanBarcode
                  className={`w-4 h-4 shrink-0 transition-colors ${
                    wedgePulse
                      ? 'text-nominal'
                      : wedgeEnabled && !modalOpen
                      ? 'text-accent'
                      : 'text-ink-subtle'
                  }`}
                />
                <div className="min-w-0">
                  <p className="font-medium text-ink truncate">
                    {!wedgeEnabled
                      ? 'Hardware scanner paused'
                      : modalOpen
                      ? 'Wedge paused while editing modal'
                      : laserLock
                      ? 'Laser focus locked (soft keyboard off)'
                      : 'USB wedge & laser ready'}
                  </p>
                  {lastHardwareScan && (
                    <p className="text-[11px] font-mono text-ink-subtle truncate tabular-nums">
                      Last {lastHardwareScan.source === 'wedge' ? 'USB' : 'Laser'}: {lastHardwareScan.code} ({lastHardwareScan.length} chars)
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                disabled={!wedgeEnabled}
                onClick={() => {
                  const next = !laserLock;
                  setLaserLock(next);
                  if (next) {
                    setLaserBuffer('');
                    window.setTimeout(() => laserInputRef.current?.focus(), 20);
                  }
                }}
                aria-pressed={laserLock}
                title="Keep focus on a keyboard-free input for Zebra DataWedge, Honeywell, Sunmi, or Bluetooth laser guns"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] text-[11px] font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 ${
                  laserLock
                    ? 'bg-accent text-white border-accent'
                    : 'bg-surface border-line text-ink hover:bg-surface-subtle'
                }`}
              >
                {laserLock ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                <span>{laserLock ? 'Laser Locked' : 'Laser Focus'}</span>
              </button>
            </div>

            {laserLock && wedgeEnabled && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!laserBuffer.trim()) return;
                  submitHardwareScan(laserBuffer, 'laser');
                  setLaserBuffer('');
                }}
                className="px-4 py-2.5 bg-accent/5 border-t border-accent/20 flex items-center gap-2"
              >
                <input
                  ref={laserInputRef}
                  type="text"
                  inputMode="none"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  value={laserBuffer}
                  onChange={(e) => setLaserBuffer(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Tab' && laserBuffer.trim()) {
                      e.preventDefault();
                      submitHardwareScan(laserBuffer, 'laser');
                      setLaserBuffer('');
                    }
                  }}
                  onPaste={(e) => {
                    const pasted = e.clipboardData.getData('text');
                    if (pasted.trim()) {
                      e.preventDefault();
                      submitHardwareScan(pasted, 'laser');
                      setLaserBuffer('');
                    }
                  }}
                  placeholder="Pull hardware laser trigger now…"
                  className="flex-1 min-h-[36px] px-3 text-xs font-mono bg-surface border border-accent/40 rounded-md text-ink placeholder:text-accent/70 focus:outline-none focus:ring-2 focus:ring-accent/30"
                />
                <button
                  type="submit"
                  className="min-h-[36px] px-3 text-xs font-semibold bg-accent text-white rounded-md hover:bg-accent-hover whitespace-nowrap shrink-0"
                >
                  Capture
                </button>
              </form>
            )}
          </div>

          {/* Quick-Tap QR Simulator */}
          <div className="bg-surface border border-line rounded-xl p-4">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div>
                <h2 className="text-sm font-semibold text-ink">Quick-Tap QR Simulator</h2>
                <p className="text-xs text-ink-muted">Tap any tag to simulate a live barcode scan</p>
              </div>
              <button
                onClick={() => handleDecodedCode(`IT-NEW-${Math.floor(1000 + Math.random() * 8999)}`, 'simulator')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-medium text-accent border border-accent/30 bg-accent/5 hover:bg-accent/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Unknown QR
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {simulatorChips.map((chip) => (
                <button
                  key={chip.tag}
                  onClick={() => handleDecodedCode(chip.tag, 'simulator')}
                  className="text-left p-2.5 min-h-[56px] rounded-lg border border-line bg-surface-subtle/50 hover:bg-surface-subtle hover:border-line-strong transition-colors"
                >
                  <p className="font-mono text-xs font-semibold text-ink truncate">{chip.tag}</p>
                  <p className="text-xs text-ink-muted truncate mt-0.5">{chip.label}</p>
                  <p className="text-[11px] text-ink-subtle capitalize mt-0.5">{chip.sub}</p>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Active Asset Card OR Batch Tray */}
        <div className="lg:col-span-6 space-y-4">
          {scanMode === 'single' ? (
            activeAsset ? (
              <div className="bg-surface border border-line rounded-xl overflow-hidden">
                <div className="p-5 border-b border-line flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted mb-1">
                      <span className="font-mono font-semibold text-ink">{activeAsset.assetTag}</span>
                      <span aria-hidden="true">·</span>
                      <span>{CATEGORY_LABELS[activeAsset.category]}</span>
                      <span aria-hidden="true">·</span>
                      <StatusLabel status={activeAsset.status} compact />
                    </div>
                    <h2 className="text-lg font-bold text-ink leading-snug">{activeAsset.name}</h2>
                    <p className="text-xs text-ink-muted mt-0.5">
                      {[activeAsset.manufacturer, activeAsset.model].filter(Boolean).join(' ') || 'Standard Equipment'}
                    </p>
                  </div>
                  <button
                    onClick={() => onOpenLabelForAsset(activeAsset.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium border border-line rounded-lg text-ink hover:bg-surface-subtle transition-colors shrink-0"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Label
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 px-5 py-4 bg-surface-subtle/40 border-b border-line text-xs">
                  <div>
                    <span className="text-ink-subtle block">Location</span>
                    <span className="font-medium text-ink">{activeAsset.locationName}</span>
                  </div>
                  <div>
                    <span className="text-ink-subtle block">Serial / Lot</span>
                    <span className="font-mono font-medium text-ink truncate block">
                      {activeAsset.serialNumber || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-ink-subtle block">Quantity</span>
                    <span className={`font-mono font-semibold tabular-nums ${isLowStock(activeAsset) ? 'text-caution' : 'text-ink'}`}>
                      {activeAsset.isSerialized ? `${activeAsset.quantity} unit` : formatQtyWithUnit(activeAsset.quantity, activeAsset.unitType || 'pcs')}
                    </span>
                    {isLowStock(activeAsset) && (
                      <span className="block text-[11px] font-medium text-caution">
                        Low stock (min {activeAsset.minStock})
                      </span>
                    )}
                  </div>
                  <div>
                    <span className="text-ink-subtle block">Warranty</span>
                    <span
                      className={`font-medium ${
                        getWarrantyState(activeAsset.warrantyEnd).tone === 'alert'
                          ? 'text-alert'
                          : getWarrantyState(activeAsset.warrantyEnd).tone === 'caution'
                          ? 'text-caution'
                          : 'text-ink'
                      }`}
                    >
                      {getWarrantyState(activeAsset.warrantyEnd).label}
                    </span>
                  </div>
                </div>

                {(activeAsset.macAddress || activeAsset.gponSn || activeAsset.secondarySerial || activeAsset.ponPort || activeAsset.subscriberId || activeAsset.cpeStage || activeAsset.manufactureDate) && (
                  <div className="px-5 py-3 bg-surface border-b border-line flex flex-wrap gap-x-5 gap-y-2 text-xs">
                    {activeAsset.macAddress && (
                      <div>
                        <span className="text-ink-subtle">MAC: </span>
                        <span className="font-mono font-medium text-ink">{activeAsset.macAddress}</span>
                      </div>
                    )}
                    {activeAsset.gponSn && (
                      <div>
                        <span className="text-ink-subtle">GPON: </span>
                        <span className="font-mono font-medium text-ink">{activeAsset.gponSn}</span>
                      </div>
                    )}
                    {activeAsset.secondarySerial && (
                      <div>
                        <span className="text-ink-subtle">IMEI/SN2: </span>
                        <span className="font-mono font-medium text-ink">{activeAsset.secondarySerial}</span>
                      </div>
                    )}
                    {activeAsset.ponPort && (
                      <div>
                        <span className="text-ink-subtle">PON: </span>
                        <span className="font-mono font-medium text-ink">{activeAsset.ponPort}</span>
                      </div>
                    )}
                    {activeAsset.subscriberId && (
                      <div>
                        <span className="text-ink-subtle">PPPoE: </span>
                        <span className="font-mono font-semibold text-accent">{activeAsset.subscriberId}</span>
                      </div>
                    )}
                    {activeAsset.cpeStage && (
                      <div>
                        <span className="text-ink-subtle">Stage: </span>
                        <span className={`font-semibold ${CPE_STAGE_META[activeAsset.cpeStage].colorClass}`}>
                          {CPE_STAGE_META[activeAsset.cpeStage].label}
                        </span>
                      </div>
                    )}
                    {activeAsset.manufactureDate && (
                      <div>
                        <span className="text-ink-subtle">Battery Age: </span>
                        <span className={`font-mono font-medium ${getBatteryAgeLabel(activeAsset.manufactureDate).tone === 'alert' ? 'text-alert' : getBatteryAgeLabel(activeAsset.manufactureDate).tone === 'caution' ? 'text-caution' : 'text-ink'}`}>
                          {getBatteryAgeLabel(activeAsset.manufactureDate).label}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {activeAsset.unitType === 'meters' && activeAsset.quantity > 0 && (
                  <div className="px-5 py-3 bg-accent/5 border-b border-accent/20 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-accent">Quick Fiber Cut</span>
                    <div className="flex flex-wrap gap-1.5">
                      {[50, 100, 150].map((m) => (
                        <button
                          key={m}
                          disabled={submitting || activeAsset.quantity < m}
                          onClick={async () => {
                            setSubmitting(true);
                            try {
                              const refNo = generateReferenceNo('issue');
                              const slip = await onExecuteMovement(
                                {
                                  assetId: activeAsset.id,
                                  assetTag: activeAsset.assetTag,
                                  assetName: activeAsset.name,
                                  serialNumber: activeAsset.serialNumber,
                                  type: 'issue',
                                  quantityDelta: -m,
                                  newStatus: activeAsset.status,
                                  fromLocationId: activeAsset.locationId,
                                  fromLocationName: activeAsset.locationName,
                                  toLocationId: activeAsset.locationId,
                                  toLocationName: activeAsset.locationName,
                                  custodianName: 'Field Fiber Cut',
                                  notes: `Quick scanner fiber cut: ${m}m`,
                                  referenceNo: refNo,
                                },
                                activeAsset
                              );
                              if (slip) onOpenSlip(slip);
                            } finally {
                              setSubmitting(false);
                            }
                          }}
                          className="px-2.5 py-1 text-xs font-mono font-semibold bg-surface border border-accent/30 text-accent hover:bg-accent hover:text-white rounded-md disabled:opacity-40 transition-colors"
                        >
                          −{m}m
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {activeAsset.status === 'in_transit' && (
                  <div className="px-5 py-3.5 bg-accent/5 border-b border-accent/20 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-accent">Incoming Transfer Shipment</p>
                      <p className="text-xs text-ink-muted">Destination: {activeAsset.locationName}</p>
                    </div>
                    <button
                      disabled={submitting}
                      onClick={() => void handleConfirmTransferReceipt(activeAsset)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold bg-accent text-white rounded-lg hover:bg-accent-hover disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Confirm Receipt
                    </button>
                  </div>
                )}

                {activeAsset.assignedTo && (
                  <div className="px-5 py-3 border-b border-line text-xs flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-ink-subtle">Assigned Custodian: </span>
                      <span className="font-medium text-ink">{activeAsset.assignedTo}</span>
                    </div>
                    {getDueState(activeAsset.expectedReturnDate, activeAsset.status).label && (
                      <span
                        className={`font-mono font-semibold ${
                          getDueState(activeAsset.expectedReturnDate, activeAsset.status).tone === 'alert'
                            ? 'text-alert'
                            : getDueState(activeAsset.expectedReturnDate, activeAsset.status).tone === 'caution'
                            ? 'text-caution'
                            : 'text-nominal'
                        }`}
                      >
                        {getDueState(activeAsset.expectedReturnDate, activeAsset.status).label}
                      </span>
                    )}
                  </div>
                )}

                {/* Action Grid */}
                <div className="p-5">
                  {activeAsset.quarantined && (
                    <div className="mb-3 px-3 py-2 bg-alert/10 border border-alert/40 rounded-lg text-xs text-alert font-medium">
                      Quarantine Hold Active — issuing blocked{activeAsset.quarantineReason ? `: ${activeAsset.quarantineReason}` : '.'}
                    </div>
                  )}
                  <p className="text-xs font-medium text-ink-muted mb-3">Log Asset Movement</p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {[
                      {id: 'grn' as QuickActionType, label: 'Receive', icon: PackagePlus, disabled: activeAsset.status === 'retired'},
                      {id: 'issue' as QuickActionType, label: 'Issue', icon: Send, disabled: activeAsset.status === 'retired' || Boolean(activeAsset.quarantined)},
                      {id: 'return' as QuickActionType, label: 'Return', icon: RotateCcw, disabled: activeAsset.status === 'retired'},
                      {id: 'transfer' as QuickActionType, label: 'Transfer', icon: ArrowLeftRight, disabled: activeAsset.status === 'retired'},
                      {id: 'maintenance' as QuickActionType, label: 'Repair', icon: Wrench, disabled: activeAsset.status === 'retired'},
                      {id: 'audit' as QuickActionType, label: 'Audit OK', icon: ClipboardCheck, disabled: false},
                    ].map((btn) => {
                      const Icon = btn.icon;
                      const isActive = activeAction === btn.id;
                      return (
                        <button
                          key={btn.id}
                          disabled={btn.disabled}
                          onClick={() => openActionPanel(btn.id)}
                          className={`flex items-center justify-center gap-2 min-h-[44px] px-3 py-2 text-xs font-medium rounded-lg border transition-colors disabled:opacity-40 ${
                            isActive
                              ? 'bg-accent text-white border-accent'
                              : 'bg-surface text-ink border-line hover:bg-surface-subtle'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          {btn.label}
                        </button>
                      );
                    })}
                  </div>

                  {!activeAction && (
                    <button
                      onClick={() => openActionPanel('request_adjustment')}
                      className="mt-3 w-full inline-flex items-center justify-center gap-1.5 min-h-[40px] text-xs font-medium text-ink-muted hover:text-caution border border-dashed border-line-strong rounded-lg transition-colors"
                    >
                      <FileWarning className="w-3.5 h-3.5" />
                      Report Discrepancy / Request Adjustment
                    </button>
                  )}

                  {activeAction && (
                    <form onSubmit={(e) => void handleSubmitAction(e)} className="mt-4 pt-4 border-t border-line space-y-3">
                      {activeAction === 'request_adjustment' ? (
                        <>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-xs font-medium text-ink-muted mb-1">Request Type</label>
                              <select
                                value={adjType}
                                onChange={(e) => setAdjType(e.target.value as typeof adjType)}
                                className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg text-ink"
                              >
                                <option value="discrepancy">Discrepancy / Missing</option>
                                <option value="quantity_adjustment">Quantity Override</option>
                                <option value="retire_asset">Retire / Dispose Asset</option>
                              </select>
                            </div>
                            {adjType === 'quantity_adjustment' ? (
                              <div>
                                <label className="block text-xs font-medium text-ink-muted mb-1">Qty Delta (+/-)</label>
                                <input
                                  type="number"
                                  value={adjDelta}
                                  onChange={(e) => setAdjDelta(Number(e.target.value))}
                                  className="w-full min-h-[40px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg text-ink"
                                />
                              </div>
                            ) : adjType !== 'retire_asset' ? (
                              <div>
                                <label className="block text-xs font-medium text-ink-muted mb-1">Proposed Status</label>
                                <select
                                  value={adjStatus}
                                  onChange={(e) => setAdjStatus(e.target.value as typeof adjStatus)}
                                  className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg text-ink"
                                >
                                  <option value="missing">Missing</option>
                                  <option value="maintenance">Maintenance</option>
                                  <option value="available">Available</option>
                                  <option value="unchanged">Keep Current</option>
                                </select>
                              </div>
                            ) : null}
                          </div>
                        </>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {(activeAction === 'grn' || activeAction === 'return' || activeAction === 'transfer' || activeAction === 'audit') && (
                            <div>
                              <label className="block text-xs font-medium text-ink-muted mb-1">
                                {activeAction === 'transfer' ? 'Destination Location' : 'Location'}
                              </label>
                              <select
                                value={actionLocId}
                                onChange={(e) => setActionLocId(e.target.value)}
                                className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg text-ink"
                              >
                                {locations.map((loc) => (
                                  <option key={loc.id} value={loc.id}>
                                    {loc.name} ({loc.code})
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}

                          {activeAction === 'issue' && (
                            <>
                              <div>
                                <label className="block text-xs font-medium text-ink-muted mb-1">Custodian / Dept</label>
                                <input
                                  type="text"
                                  required
                                  value={actionCustodian}
                                  onChange={(e) => setActionCustodian(e.target.value)}
                                  placeholder="e.g. Jordan Lee · Design"
                                  className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg text-ink"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-medium text-ink-muted mb-1">
                                  Expected Return (Loaner)
                                </label>
                                <input
                                  type="date"
                                  value={actionDueDate}
                                  onChange={(e) => setActionDueDate(e.target.value)}
                                  className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg text-ink"
                                />
                                <div className="flex flex-wrap gap-1.5 mt-1.5">
                                  {[3, 7, 14, 30].map((d) => (
                                    <button
                                      key={d}
                                      type="button"
                                      onClick={() => setActionDueDate(addDaysIso(d))}
                                      className="px-2 py-0.5 text-[11px] font-mono border border-line rounded bg-surface hover:bg-surface-subtle text-ink-muted hover:text-ink"
                                    >
                                      +{d}d
                                    </button>
                                  ))}
                                  {actionDueDate && (
                                    <button
                                      type="button"
                                      onClick={() => setActionDueDate('')}
                                      className="px-2 py-0.5 text-[11px] text-ink-subtle hover:text-alert"
                                    >
                                      Clear
                                    </button>
                                  )}
                                </div>
                              </div>
                              <div>
                                <label className="block text-xs font-medium text-ink-muted mb-1">Subscriber PPPoE ID</label>
                                <input
                                  type="text"
                                  value={actionSubId}
                                  onChange={(e) => setActionSubId(e.target.value)}
                                  placeholder="Optional e.g. ppp-ktm-102"
                                  className="w-full min-h-[40px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg text-ink"
                                />
                              </div>
                              <div className="grid grid-cols-2 gap-2">
                                <div>
                                  <label className="block text-xs font-medium text-ink-muted mb-1">Phone</label>
                                  <input
                                    type="text"
                                    value={actionSubPhone}
                                    onChange={(e) => setActionSubPhone(e.target.value)}
                                    placeholder="98xxxxxxxx"
                                    className="w-full min-h-[40px] px-2.5 text-xs font-mono bg-surface-subtle border border-line rounded-lg text-ink"
                                  />
                                </div>
                                <div>
                                  <label className="block text-xs font-medium text-ink-muted mb-1">OLT / PON Port</label>
                                  <input
                                    type="text"
                                    value={actionPonPort}
                                    onChange={(e) => setActionPonPort(e.target.value)}
                                    placeholder="0/1/4"
                                    className="w-full min-h-[40px] px-2.5 text-xs font-mono bg-surface-subtle border border-line rounded-lg text-ink"
                                  />
                                </div>
                              </div>
                            </>
                          )}

                          {!activeAsset.isSerialized && (activeAction === 'grn' || activeAction === 'issue' || activeAction === 'return') && (
                            <div>
                              <label className="block text-xs font-medium text-ink-muted mb-1">Quantity</label>
                              <input
                                type="number"
                                min={1}
                                max={10000}
                                value={actionQty}
                                onChange={(e) => setActionQty(Math.max(1, Number(e.target.value) || 1))}
                                className="w-full min-h-[40px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg text-ink"
                              />
                            </div>
                          )}

                          <div>
                            <label className="block text-xs font-medium text-ink-muted mb-1">Condition</label>
                            <select
                              value={actionCondition}
                              onChange={(e) => setActionCondition(e.target.value as AssetCondition)}
                              className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg text-ink"
                            >
                              {Object.entries(CONDITION_LABELS).map(([k, v]) => (
                                <option key={k} value={k}>
                                  {v}
                                </option>
                              ))}
                            </select>
                          </div>

                          {activeAction === 'return' && (
                            <div className="sm:col-span-2 pt-1">
                              <label className="block text-xs font-medium text-ink-muted mb-1.5">
                                Accessory Check-In Checklist
                              </label>
                              <div className="flex flex-wrap gap-2">
                                {CHECK_IN_ACCESSORIES.map((acc) => {
                                  const checked = actionAccessories.includes(acc);
                                  return (
                                    <label
                                      key={acc}
                                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[36px] text-xs rounded-lg border cursor-pointer transition-colors ${
                                        checked
                                          ? 'bg-nominal/10 border-nominal/40 text-nominal font-medium'
                                          : 'bg-surface-subtle border-line text-ink-muted'
                                      }`}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() =>
                                          setActionAccessories((prev) =>
                                            checked ? prev.filter((item) => item !== acc) : [...prev, acc]
                                          )
                                        }
                                        className="rounded border-line"
                                      />
                                      {acc}
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-medium text-ink-muted mb-1">
                          {activeAction === 'request_adjustment' ? 'Reason for Admin Review (required)' : 'Notes / Reference'}
                        </label>
                        <input
                          type="text"
                          required={activeAction === 'request_adjustment'}
                          value={actionNotes}
                          onChange={(e) => setActionNotes(e.target.value)}
                          placeholder={activeAction === 'request_adjustment' ? 'Explain what you found during inspection…' : 'Optional ticket #, PO, or handover note'}
                          className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg text-ink"
                        />
                      </div>

                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="submit"
                          disabled={submitting}
                          className="flex-1 min-h-[44px] px-4 py-2 text-sm font-semibold bg-accent text-white rounded-lg hover:bg-accent-hover disabled:opacity-50 transition-colors"
                        >
                          {submitting
                            ? 'Saving…'
                            : activeAction === 'request_adjustment'
                            ? isOnline
                              ? 'Submit for Approval'
                              : 'Queue Request Offline'
                            : isOnline
                            ? 'Confirm & Generate Slip'
                            : 'Queue Movement Offline'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveAction(null)}
                          className="min-h-[44px] px-4 text-sm font-medium border border-line rounded-lg text-ink-muted hover:text-ink"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </div>
            ) : (
              <div className="bg-surface border border-dashed border-line-strong rounded-xl p-8 text-center">
                <CheckCircle2 className="w-8 h-8 text-ink-subtle mx-auto mb-2.5" />
                <h2 className="text-base font-semibold text-ink">Ready to Scan</h2>
                <p className="text-sm text-ink-muted mt-1 max-w-sm mx-auto">
                  Scan an asset QR code with your camera, type a tag, or tap any preset on the simulator to inspect specs and log movements.
                </p>
              </div>
            )
          ) : (
            /* BATCH TRAY (GRN / AUDIT) */
            <div className="bg-surface border border-line rounded-xl overflow-hidden">
              <div className="p-4 border-b border-line flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-ink">
                    {scanMode === 'batch_grn' ? 'Batch Receiving Tray (GRN)' : 'Batch Physical Audit Tray'}
                  </h2>
                  <p className="text-xs text-ink-muted tabular-nums">
                    {batchItems.length} {batchItems.length === 1 ? 'asset' : 'assets'} queued in this scan batch
                  </p>
                </div>
                {batchItems.length > 0 && (
                  <button
                    onClick={() => setBatchItems([])}
                    className="text-xs font-medium text-ink-muted hover:text-alert"
                  >
                    Clear Tray
                  </button>
                )}
              </div>

              <div className="p-4 border-b border-line grid grid-cols-1 sm:grid-cols-2 gap-3 bg-surface-subtle/40">
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">
                    {scanMode === 'batch_grn' ? 'Receiving Location' : 'Audited Location'}
                  </label>
                  <select
                    value={batchLocationId}
                    onChange={(e) => setBatchLocationId(e.target.value)}
                    className="w-full min-h-[40px] px-3 text-sm bg-surface border border-line rounded-lg text-ink"
                  >
                    {locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name} ({loc.code})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">Batch Note / Ref</label>
                  <input
                    type="text"
                    value={batchNote}
                    onChange={(e) => setBatchNote(e.target.value)}
                    placeholder={scanMode === 'batch_grn' ? 'e.g. Pallet #12 PO-442' : 'e.g. Q4 Closet Sweep'}
                    className="w-full min-h-[40px] px-3 text-sm bg-surface border border-line rounded-lg text-ink"
                  />
                </div>
              </div>

              {scanMode === 'batch_audit' && batchLocationId && (
                <div className="px-4 py-3 border-b border-line bg-surface space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-ink">
                      Expected vs. Scanned
                    </span>
                    <span className="font-mono text-ink-muted tabular-nums">
                      {expectedAtLocation.length - unscannedAtLocation.length} / {expectedAtLocation.length} verified
                      {unexpectedScannedCount > 0 ? ` · ${unexpectedScannedCount} unexpected` : ''}
                    </span>
                  </div>
                  <div className="h-2 bg-surface-subtle rounded-full overflow-hidden">
                    <div
                      className="h-full bg-nominal rounded-full transition-all duration-200"
                      style={{
                        width: `${
                          expectedAtLocation.length > 0
                            ? ((expectedAtLocation.length - unscannedAtLocation.length) / expectedAtLocation.length) * 100
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>
              )}

              <div className="max-h-[260px] overflow-y-auto divide-y divide-line">
                {batchItems.length === 0 ? (
                  <div className="p-6 text-center text-sm text-ink-muted">
                    Scan multiple QR codes in sequence to populate this batch tray.
                  </div>
                ) : (
                  batchItems.map((entry) => (
                    <div key={entry.asset.id} className="px-4 py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="font-mono text-xs font-semibold text-ink">{entry.asset.assetTag}</p>
                        <p className="text-sm text-ink truncate">{entry.asset.name}</p>
                        {scanMode === 'batch_audit' && entry.asset.locationId !== batchLocationId && (
                          <p className="text-xs text-caution mt-0.5">
                            Expected at {entry.asset.locationName} (location mismatch)
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {scanMode === 'batch_grn' && !entry.asset.isSerialized && (
                          <input
                            type="number"
                            min={1}
                            value={entry.qty}
                            onChange={(e) =>
                              setBatchItems((prev) =>
                                prev.map((p) =>
                                  p.asset.id === entry.asset.id
                                    ? {...p, qty: Math.max(1, Number(e.target.value) || 1)}
                                    : p
                                )
                              )
                            }
                            className="w-16 min-h-[36px] px-2 text-xs font-mono text-right border border-line rounded-md bg-surface-subtle"
                          />
                        )}
                        <button
                          onClick={() => setBatchItems((prev) => prev.filter((p) => p.asset.id !== entry.asset.id))}
                          aria-label="Remove from batch"
                          className="p-1.5 text-ink-subtle hover:text-alert"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {scanMode === 'batch_audit' && unscannedAtLocation.length > 0 && (
                <div className="border-t border-line bg-surface-subtle/30">
                  <div className="px-4 py-2 border-b border-line flex items-center justify-between text-xs">
                    <span className="font-semibold text-ink-muted">
                      Unscanned at Site ({unscannedAtLocation.length})
                    </span>
                  </div>
                  <ul className="max-h-44 overflow-y-auto divide-y divide-line">
                    {unscannedAtLocation.map((asset) => (
                      <li key={asset.id} className="px-4 py-2 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <span className="font-mono font-semibold text-ink">{asset.assetTag}</span>
                          <span className="text-ink-muted ml-2 truncate">{asset.name}</span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleDecodedCode(asset.assetTag)}
                            className="px-2 py-1 text-[11px] font-medium border border-line bg-surface rounded text-nominal hover:bg-nominal/5"
                          >
                            Present
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void onSubmitAdjustment({
                                assetId: asset.id,
                                assetTag: asset.assetTag,
                                requestType: 'discrepancy',
                                reason: `Unscanned during cycle audit at ${locations.find((l) => l.id === batchLocationId)?.name || 'site'}`,
                                proposedQtyDelta: 0,
                                proposedStatus: 'missing',
                              })
                            }
                            className="px-2 py-1 text-[11px] font-medium border border-alert/30 bg-surface rounded text-alert hover:bg-alert/5"
                          >
                            Flag Missing
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="p-4 border-t border-line bg-surface-subtle space-y-2.5">
                {scanMode === 'batch_audit' && unscannedAtLocation.length > 0 && (
                  <label className="flex items-center gap-2 text-xs text-ink-muted cursor-pointer">
                    <input
                      type="checkbox"
                      checked={flagUnscannedMissing}
                      onChange={(e) => setFlagUnscannedMissing(e.target.checked)}
                      className="w-4 h-4 accent-alert rounded"
                    />
                    Submit discrepancy tickets for {unscannedAtLocation.length} unscanned{' '}
                    {unscannedAtLocation.length === 1 ? 'item' : 'items'}
                  </label>
                )}
                <button
                  disabled={batchItems.length === 0 || submitting || locations.length === 0}
                  onClick={() => void handleCommitBatch()}
                  className="w-full min-h-[44px] px-4 py-2 text-sm font-semibold bg-accent text-white rounded-lg hover:bg-accent-hover disabled:opacity-45 transition-colors"
                >
                  {submitting
                    ? 'Committing Batch…'
                    : isOnline
                    ? scanMode === 'batch_grn'
                      ? `Commit Batch GRN (${batchItems.length})`
                      : `Complete Audit Sweep (${batchItems.length})`
                    : `Queue Batch Offline (${batchItems.length})`}
                </button>
              </div>
            </div>
          )}

          {/* Session Scan History */}
          {sessionHistory.length > 0 && (
            <div className="bg-surface border border-line rounded-xl p-4">
              <h3 className="text-xs font-semibold text-ink-muted mb-2.5">Recent Session Scans</h3>
              <ul className="divide-y divide-line">
                {sessionHistory.map((item, idx) => (
                  <li key={`${item.tag}-${idx}`} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 flex items-center gap-2">
                      <span className={`font-mono font-semibold ${item.found ? 'text-ink' : 'text-caution'}`}>
                        {item.tag}
                      </span>
                      <span className="text-ink-muted truncate">{item.label}</span>
                      {item.source && (
                        <span className="text-[10px] font-mono text-ink-subtle shrink-0">[{item.source}]</span>
                      )}
                    </div>
                    <span className="font-mono text-ink-subtle shrink-0 tabular-nums">{item.at}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      {/* Unknown QR Registration Modal */}
      {unknownCode && (
        <ModalShell
          title="Unregistered QR Tag Detected"
          subtitle={`Code: ${unknownCode} — register this item on the spot`}
          onClose={() => setUnknownCode(null)}
          wide
        >
          {locations.length === 0 ? (
            isAdmin && onCreateLocation ? (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newLocName.trim() || !newLocCode.trim() || creatingLoc) return;
                  setCreatingLoc(true);
                  setLocError('');
                  try {
                    const id = await onCreateLocation(
                      newLocName.trim(),
                      normalizeLocationCode(newLocCode.trim())
                    );
                    if (id) {
                      setRegLocId(id);
                    }
                  } catch (err) {
                    setLocError(err instanceof Error ? err.message : 'Could not create location.');
                  } finally {
                    setCreatingLoc(false);
                  }
                }}
                className="space-y-3"
              >
                <p className="text-sm text-ink-muted">
                  No storage locations exist yet. Create your first one to start receiving stock:
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    value={newLocName}
                    onChange={(e) => setNewLocName(e.target.value)}
                    placeholder="Location name (e.g. HQ Store)"
                    maxLength={80}
                    className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg text-ink"
                  />
                  <input
                    value={newLocCode}
                    onChange={(e) => setNewLocCode(e.target.value)}
                    placeholder="Code (e.g. HQ-STORE)"
                    maxLength={16}
                    className="w-full min-h-[40px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg text-ink"
                  />
                </div>
                <button
                  type="submit"
                  disabled={creatingLoc || !newLocName.trim() || !newLocCode.trim()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-medium bg-accent text-white rounded-lg hover:bg-accent-hover disabled:opacity-50 transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  {creatingLoc ? 'Creating…' : 'Create location & continue'}
                </button>
                {locError && <p className="text-xs text-alert">{locError}</p>}
              </form>
            ) : (
              <p className="text-sm text-ink-muted">
                No storage locations exist yet. Ask an admin to create a location (or load sample inventory) first.
              </p>
            )
          ) : (
            <form onSubmit={(e) => void handleRegisterSubmit(e)} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">Asset Tag</label>
                  <input
                    type="text"
                    required
                    value={unknownCode}
                    onChange={(e) => setUnknownCode(normalizeAssetTag(e.target.value))}
                    className="w-full min-h-[40px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg text-ink"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">Item Name *</label>
                  <input
                    type="text"
                    required
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="e.g. Dell Latitude 7450"
                    className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg text-ink"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">Category</label>
                  <select
                    value={regCategory}
                    onChange={(e) => setRegCategory(e.target.value as AssetCategory)}
                    className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg text-ink"
                  >
                    {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">Receiving Location *</label>
                  <select
                    value={regLocId}
                    onChange={(e) => setRegLocId(e.target.value)}
                    className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg text-ink"
                  >
                    {locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name} ({loc.code})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">Manufacturer</label>
                  <input
                    type="text"
                    value={regMfg}
                    onChange={(e) => setRegMfg(e.target.value)}
                    placeholder="Apple, Lenovo, Dell…"
                    className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg text-ink"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">Model</label>
                  <input
                    type="text"
                    value={regModel}
                    onChange={(e) => setRegModel(e.target.value)}
                    className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg text-ink"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">Serial / Lot Number</label>
                  <input
                    type="text"
                    value={regSerial}
                    onChange={(e) => setRegSerial(e.target.value)}
                    className="w-full min-h-[40px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg text-ink"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">Condition</label>
                  <select
                    value={regCond}
                    onChange={(e) => setRegCond(e.target.value as AssetCondition)}
                    className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg text-ink"
                  >
                    {Object.entries(CONDITION_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">MAC Address</label>
                  <input
                    type="text"
                    value={regMac}
                    onChange={(e) => setRegMac(e.target.value)}
                    placeholder="AA:BB:CC:11:22:33"
                    className="w-full min-h-[40px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg text-ink"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">GPON SN / Secondary IMEI</label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={regGpon}
                      onChange={(e) => setRegGpon(e.target.value)}
                      placeholder="GPON SN"
                      className="w-full min-h-[40px] px-2.5 text-xs font-mono bg-surface-subtle border border-line rounded-lg text-ink"
                    />
                    <input
                      type="text"
                      value={regSecondarySerial}
                      onChange={(e) => setRegSecondarySerial(e.target.value)}
                      placeholder="IMEI / SN2"
                      className="w-full min-h-[40px] px-2.5 text-xs font-mono bg-surface-subtle border border-line rounded-lg text-ink"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">Unit Type</label>
                  <select
                    value={regUnitType}
                    onChange={(e) => setRegUnitType(e.target.value as AssetUnitType)}
                    className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg text-ink"
                  >
                    <option value="pcs">Pieces (pcs)</option>
                    <option value="meters">Meters (m — Fiber)</option>
                    <option value="roll">Roll</option>
                    <option value="box">Box</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">Mfg Date (Battery/UPS)</label>
                  <input
                    type="date"
                    value={regMfgDate}
                    onChange={(e) => setRegMfgDate(e.target.value)}
                    className="w-full min-h-[40px] px-3 text-xs bg-surface-subtle border border-line rounded-lg text-ink"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-ink">
                  <input
                    type="checkbox"
                    checked={regSerialized}
                    onChange={(e) => setRegSerialized(e.target.checked)}
                    className="w-4 h-4 accent-accent rounded"
                  />
                  Individually serialized unit
                </label>
                {!regSerialized && (
                  <>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-ink-muted">Initial Qty:</span>
                      <input
                        type="number"
                        min={1}
                        max={10000}
                        value={regQty}
                        onChange={(e) => setRegQty(Math.max(1, Number(e.target.value) || 1))}
                        className="w-20 min-h-[36px] px-2.5 text-sm font-mono bg-surface-subtle border border-line rounded-lg"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-ink-muted">Min Stock:</span>
                      <input
                        type="number"
                        min={0}
                        max={10000}
                        value={regMinStock}
                        onChange={(e) => setRegMinStock(e.target.value)}
                        placeholder="Alert"
                        className="w-20 min-h-[36px] px-2.5 text-sm font-mono bg-surface-subtle border border-line rounded-lg"
                      />
                    </div>
                  </>
                )}
                <div className="flex items-center gap-2 ml-auto">
                  <span className="text-xs text-ink-muted">Warranty End:</span>
                  <input
                    type="date"
                    value={regWarranty}
                    onChange={(e) => setRegWarranty(e.target.value)}
                    className="min-h-[36px] px-2.5 text-xs bg-surface-subtle border border-line rounded-lg"
                  />
                </div>
              </div>

              {isAdmin && (
                <div className="pt-3 border-t border-line grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-ink-muted mb-1">Unit Cost (Admin)</label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={regCost}
                      onChange={(e) => setRegCost(e.target.value)}
                      placeholder="0.00"
                      className="w-full min-h-[38px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink-muted mb-1">Currency</label>
                    <select
                      value={regCurrency}
                      onChange={(e) => setRegCurrency(e.target.value as CurrencyCode)}
                      className="w-full min-h-[38px] px-2 text-sm bg-surface-subtle border border-line rounded-lg"
                    >
                      <option value="NPR">NPR</option>
                      <option value="USD">USD</option>
                      <option value="INR">INR</option>
                      <option value="EUR">EUR</option>
                      <option value="GBP">GBP</option>
                      <option value="SGD">SGD</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink-muted mb-1">Vendor</label>
                    <input
                      type="text"
                      value={regVendor}
                      onChange={(e) => setRegVendor(e.target.value)}
                      className="w-full min-h-[38px] px-3 text-sm bg-surface-subtle border border-line rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink-muted mb-1">PO Number</label>
                    <input
                      type="text"
                      value={regPo}
                      onChange={(e) => setRegPo(e.target.value)}
                      className="w-full min-h-[38px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Notes</label>
                <input
                  type="text"
                  value={regNotes}
                  onChange={(e) => setRegNotes(e.target.value)}
                  placeholder="Condition details, included accessories…"
                  className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg text-ink"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setUnknownCode(null)}
                  className="min-h-[42px] px-4 text-sm font-medium border border-line rounded-lg text-ink-muted hover:text-ink"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[42px] px-5 text-sm font-semibold bg-accent text-white rounded-lg hover:bg-accent-hover disabled:opacity-50"
                >
                  {submitting ? 'Registering…' : isOnline ? 'Register & Receive (GRN)' : 'Queue Registration Offline'}
                </button>
              </div>
            </form>
          )}
        </ModalShell>
      )}
    </div>
  );
};
