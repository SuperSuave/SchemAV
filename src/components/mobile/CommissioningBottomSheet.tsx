import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  X,
  Tag,
} from 'lucide-react';
import {
  CableCommissioningRecord,
  CableCommissioningStatus,
  CableConnection,
  CommissioningEvidence,
  ContinuityTestResult,
  DeviceCommissioningRecord,
  DeviceCommissioningStatus,
} from '../../types/cad';
import { CommissioningEvidenceSection } from '../CommissioningEvidenceSection';
import {
  CABLE_STATUS_META,
  CABLE_STATUS_ORDER,
  DEVICE_STATUS_META,
  DEVICE_STATUS_ORDER,
  getCableCommissioningStatus,
  getDeviceCommissioningStatus,
} from '../../utils/commissioning';
import {
  FieldDeviceRecord,
  SIGNAL_CATEGORY_LABELS,
} from '../../utils/mobileField';
import { ESCAPE_PRIORITY, useEscapeDismiss } from '../../hooks/useEscapeDismiss';
import { fromMeters, toMeters, useMeasurementSystem } from '../../utils/measurementUnits';

interface CommissioningBottomSheetProps {
  cable: CableConnection | null;
  deviceRecord: FieldDeviceRecord | null;
  allDevicesById: Map<string, FieldDeviceRecord>;
  onClose: () => void;
  onUpdateCableCommissioning: (cableId: string, commissioning: CableCommissioningRecord) => void;
  onUpdateDeviceCommissioning: (deviceId: string, commissioning: DeviceCommissioningRecord) => void;
  onJumpToDevice: (deviceId: string) => void;
  onOpenWireLabelStudio?: (cableId?: string) => void;
}

export const CommissioningBottomSheet: React.FC<CommissioningBottomSheetProps> = ({
  cable,
  deviceRecord,
  allDevicesById,
  onClose,
  onUpdateCableCommissioning,
  onUpdateDeviceCommissioning,
  onJumpToDevice,
  onOpenWireLabelStudio,
}) => {
  const isOpen = Boolean(cable || deviceRecord);
  const [measurementSystem] = useMeasurementSystem();
  const usesFeet = measurementSystem === 'imperial';

  // Cable form state
  const [cableStatus, setCableStatus] = useState<CableCommissioningStatus>('unpulled');
  const [continuity, setContinuity] = useState<ContinuityTestResult>('not-tested');
  const [measuredLenInput, setMeasuredLenInput] = useState('');
  const [cableTestedBy, setCableTestedBy] = useState('');
  const [signalNote, setSignalNote] = useState('');
  const [faultNote, setFaultNote] = useState('');
  const [cableEvidence, setCableEvidence] = useState<CommissioningEvidence[]>([]);

  // Device form state
  const [deviceStatus, setDeviceStatus] = useState<DeviceCommissioningStatus>('pending');
  const [serialNumber, setSerialNumber] = useState('');
  const [macAddress, setMacAddress] = useState('');
  const [firmwareVersion, setFirmwareVersion] = useState('');
  const [verifiedIp, setVerifiedIp] = useState('');
  const [installedLocation, setInstalledLocation] = useState('');
  const [deviceVerifiedBy, setDeviceVerifiedBy] = useState('');
  const [deviceNotes, setDeviceNotes] = useState('');
  const [deviceEvidence, setDeviceEvidence] = useState<CommissioningEvidence[]>([]);

  const [savedFeedback, setSavedFeedback] = useState(false);

  useEffect(() => {
    setSavedFeedback(false);
    if (cable) {
      const c = cable.commissioning;
      setCableStatus(getCableCommissioningStatus(cable));
      setContinuity(c?.continuityResult ?? 'not-tested');
      if (typeof c?.measuredLengthMeters === 'number') {
        const displayVal = fromMeters(c.measuredLengthMeters, measurementSystem);
        setMeasuredLenInput(String(displayVal));
      } else {
        setMeasuredLenInput('');
      }
      setCableTestedBy(c?.testedBy ?? '');
      setCableEvidence(c?.evidence ?? []);
      setSignalNote(c?.signalTestNote ?? '');
      setFaultNote(c?.faultNote ?? '');
    } else if (deviceRecord) {
      const dev = deviceRecord.device;
      const dc = dev.commissioning;
      setDeviceStatus(getDeviceCommissioningStatus(dev));
      setSerialNumber(dc?.serialNumber ?? '');
      setMacAddress(dc?.macAddress ?? '');
      setFirmwareVersion(dc?.firmwareVersion ?? '');
      setVerifiedIp(dc?.verifiedIp ?? dev.ipAddress ?? '');
      setInstalledLocation(dc?.installedLocation ?? dev.location ?? '');
      setDeviceVerifiedBy(dc?.verifiedBy ?? '');
      setDeviceEvidence(dc?.evidence ?? []);
      setDeviceNotes(dc?.notes ?? '');
    }
  }, [cable, deviceRecord, measurementSystem, usesFeet]);

  useEscapeDismiss(isOpen, onClose, ESCAPE_PRIORITY.MODAL);

  if (!isOpen) return null;

  const persistCable = (
    overrides?: Partial<{
      status: CableCommissioningStatus;
      continuityResult: ContinuityTestResult;
    }>
  ) => {
    if (!cable) return;
    const nextStatus = overrides?.status ?? cableStatus;
    const nextContinuity = overrides?.continuityResult ?? continuity;
    const parsedNum = parseFloat(measuredLenInput);
    const measuredLengthMeters = Number.isFinite(parsedNum) && parsedNum > 0
      ? toMeters(parsedNum, measurementSystem)
      : undefined;

    onUpdateCableCommissioning(cable.id, {
      status: nextStatus,
      continuityResult: nextContinuity,
      measuredLengthMeters,
      testedBy: cableTestedBy.trim() || undefined,
      signalTestNote: signalNote.trim() || undefined,
      faultNote: faultNote.trim() || undefined,
      evidence: cableEvidence,
      updatedAt: new Date().toISOString(),
    });
    setSavedFeedback(true);
    window.setTimeout(() => setSavedFeedback(false), 1400);
  };

  const persistDevice = (overrides?: Partial<{ status: DeviceCommissioningStatus }>) => {
    if (!deviceRecord) return;
    const nextStatus = overrides?.status ?? deviceStatus;
    onUpdateDeviceCommissioning(deviceRecord.device.id, {
      status: nextStatus,
      serialNumber: serialNumber.trim() || undefined,
      macAddress: macAddress.trim() || undefined,
      firmwareVersion: firmwareVersion.trim() || undefined,
      verifiedIp: verifiedIp.trim() || undefined,
      installedLocation: installedLocation.trim() || undefined,
      verifiedBy: deviceVerifiedBy.trim() || undefined,
      notes: deviceNotes.trim() || undefined,
      evidence: deviceEvidence,
      updatedAt: new Date().toISOString(),
    });
    setSavedFeedback(true);
    window.setTimeout(() => setSavedFeedback(false), 1400);
  };

  const fromRec = cable ? allDevicesById.get(cable.fromDeviceId) : undefined;
  const toRec = cable ? allDevicesById.get(cable.toDeviceId) : undefined;
  const fromPortName = fromRec
    ? [...fromRec.device.outputs, ...fromRec.device.inputs].find((p) => p.id === cable?.fromPortId)
        ?.name || cable?.fromPortId
    : cable?.fromPortId;
  const toPortName = toRec
    ? [...toRec.device.inputs, ...toRec.device.outputs].find((p) => p.id === cable?.toPortId)
        ?.name || cable?.toPortId
    : cable?.toPortId;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={cable ? `Commission cable ${cable.cableIdTag}` : `Commission device ${deviceRecord?.primaryTag}`}
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/65 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full md:max-w-lg max-h-[88dvh] bg-surface border-t md:border border-border rounded-t-3xl md:rounded-2xl shadow-2xl flex flex-col overflow-hidden text-foreground">
        {/* Mobile grab handle */}
        <div className="md:hidden pt-2.5 pb-1 flex justify-center shrink-0">
          <div className="w-10 h-1 rounded-full bg-slate-700" />
        </div>

        {/* Sheet Header */}
        <div className="px-4 py-3 border-b border-border flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            {cable ? (
              <>
                <div className="flex items-center gap-2">
                  <span
                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: cable.color }}
                    aria-hidden="true"
                  />
                  <h2 className="font-mono text-base font-bold tracking-tight text-foreground truncate tabular-nums">
                    {cable.cableIdTag}
                  </h2>
                </div>
                <p className="text-xs text-muted mt-0.5 truncate">
                  {SIGNAL_CATEGORY_LABELS[cable.signalCategory]} · {cable.cableModelName || cable.cableType}
                </p>
              </>
            ) : (
              <>
                <h2 className="font-mono text-base font-bold tracking-tight text-foreground truncate">
                  {deviceRecord?.primaryTag}
                </h2>
                <p className="text-xs text-muted mt-0.5 truncate">
                  {deviceRecord?.device.manufacturer} {deviceRecord?.device.model}
                </p>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close commissioning panel"
            className="min-h-[44px] min-w-[44px] -mr-2 -mt-1 flex items-center justify-center rounded-xl text-muted hover:text-foreground hover:bg-default/60 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
          {cable ? (
            <>
              {/* Route Endpoint Quick-Jump */}
              <div className="p-3 rounded-xl bg-background border border-border space-y-2">
                <div className="text-[11px] font-medium text-muted">Signal Route</div>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    disabled={!fromRec}
                    onClick={() => {
                      if (fromRec) {
                        onClose();
                        onJumpToDevice(fromRec.device.id);
                      }
                    }}
                    className="flex-1 min-h-[44px] px-2.5 py-1.5 rounded-lg bg-surface-secondary border border-border text-left hover:border-sky-500/60 transition-colors cursor-pointer disabled:opacity-50 min-w-0"
                  >
                    <div className="font-mono font-semibold text-foreground truncate">
                      {fromRec?.primaryTag || 'Unknown'}
                    </div>
                    <div className="text-[11px] text-muted truncate">{fromPortName}</div>
                  </button>

                  <ArrowRight className="w-4 h-4 text-muted shrink-0" />

                  <button
                    type="button"
                    disabled={!toRec}
                    onClick={() => {
                      if (toRec) {
                        onClose();
                        onJumpToDevice(toRec.device.id);
                      }
                    }}
                    className="flex-1 min-h-[44px] px-2.5 py-1.5 rounded-lg bg-surface-secondary border border-border text-left hover:border-sky-500/60 transition-colors cursor-pointer disabled:opacity-50 min-w-0"
                  >
                    <div className="font-mono font-semibold text-foreground truncate">
                      {toRec?.primaryTag || 'Unknown'}
                    </div>
                    <div className="text-[11px] text-muted truncate">{toPortName}</div>
                  </button>
                </div>
              </div>

              {/* Cable Status Grid */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-muted">Cable Pull &amp; Verification Status</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {CABLE_STATUS_ORDER.map((statusKey) => {
                    const meta = CABLE_STATUS_META[statusKey];
                    const isActive = cableStatus === statusKey;
                    return (
                      <button
                        key={statusKey}
                        type="button"
                        onClick={() => {
                          setCableStatus(statusKey);
                          persistCable({ status: statusKey });
                        }}
                        className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                          isActive
                            ? `${meta.bgClass} ${meta.borderClass} ${meta.textClass} ring-1 ring-inset ring-current/40`
                            : 'bg-background border-border text-muted hover:text-foreground hover:bg-surface-secondary'
                        }`}
                      >
                        {statusKey === 'verified' && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                        {statusKey === 'fault' && <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
                        <span>{meta.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Continuity Result */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-muted">Continuity / Polarity Test</div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'not-tested', label: 'Not Tested' },
                      { id: 'pass', label: 'Pass' },
                      { id: 'fail', label: 'Fail' },
                    ] as { id: ContinuityTestResult; label: string }[]
                  ).map((opt) => {
                    const active = continuity === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setContinuity(opt.id);
                          persistCable({ continuityResult: opt.id });
                        }}
                        className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? opt.id === 'pass'
                              ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                              : opt.id === 'fail'
                              ? 'bg-rose-500/20 border-rose-500/50 text-rose-300'
                              : 'bg-sky-500/20 border-sky-500/50 text-sky-300'
                            : 'bg-background border-border text-muted hover:text-foreground'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Measured Length & Technician */}
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1 block">
                  <span className="text-xs text-muted">
                    Measured Length ({usesFeet ? 'ft' : 'm'})
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.5"
                    min="0"
                    value={measuredLenInput}
                    onChange={(e) => setMeasuredLenInput(e.target.value)}
                    placeholder={usesFeet ? 'e.g. 45' : 'e.g. 14'}
                    className="w-full h-11 px-3 rounded-xl bg-field-background border border-field-border text-sm font-mono tabular-nums text-foreground placeholder:text-field-placeholder focus:outline-none focus:border-focus"
                  />
                </label>

                <label className="space-y-1 block">
                  <span className="text-xs text-muted">Tech Initials</span>
                  <input
                    type="text"
                    value={cableTestedBy}
                    onChange={(e) => setCableTestedBy(e.target.value)}
                    placeholder="e.g. AM"
                    className="w-full h-11 px-3 rounded-xl bg-field-background border border-field-border text-sm text-foreground placeholder:text-field-placeholder focus:outline-none focus:border-focus"
                  />
                </label>
              </div>

              {/* Notes */}
              <label className="space-y-1 block">
                <span className="text-xs text-muted">
                  {cableStatus === 'fault' ? 'Fault / Re-Termination Note' : 'Field Test Note'}
                </span>
                <textarea
                  rows={2}
                  value={cableStatus === 'fault' ? faultNote : signalNote}
                  onChange={(e) =>
                    cableStatus === 'fault'
                      ? setFaultNote(e.target.value)
                      : setSignalNote(e.target.value)
                  }
                  placeholder={
                    cableStatus === 'fault'
                      ? 'Describe pin mismatch, open pair, or re-pull needed...'
                      : 'Tone verified, EDID locked, shield grounded at rack...'
                  }
                  className="w-full px-3 py-2.5 rounded-xl bg-field-background border border-field-border text-sm text-foreground placeholder:text-field-placeholder focus:outline-none focus:border-focus resize-none"
                />
              </label>

              <CommissioningEvidenceSection
                evidence={cableEvidence}
                status={cableStatus}
                capturedBy={cableTestedBy}
                onChange={setCableEvidence}
                compact
              />

              {onOpenWireLabelStudio && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenWireLabelStudio(cable.id);
                  }}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-border bg-background hover:bg-surface-secondary text-xs font-medium text-foreground flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  <Tag className="w-4 h-4 text-sky-400" />
                  <span>Open Wire Label for {cable.cableIdTag}</span>
                </button>
              )}
            </>
          ) : deviceRecord ? (
            <>
              {/* Device Commissioning Status Grid */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-muted">Device Commissioning Status</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {DEVICE_STATUS_ORDER.map((statusKey) => {
                    const meta = DEVICE_STATUS_META[statusKey];
                    const isActive = deviceStatus === statusKey;
                    return (
                      <button
                        key={statusKey}
                        type="button"
                        onClick={() => {
                          setDeviceStatus(statusKey);
                          persistDevice({ status: statusKey });
                        }}
                        className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                          isActive
                            ? `${meta.bgClass} ${meta.borderClass} ${meta.textClass} ring-1 ring-inset ring-current/40`
                            : 'bg-background border-border text-muted hover:text-foreground hover:bg-surface-secondary'
                        }`}
                      >
                        {statusKey === 'verified' && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                        {statusKey === 'fault' && <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
                        <span>{meta.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Field Asset Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1 block">
                  <span className="text-xs text-muted">Serial Number</span>
                  <input
                    type="text"
                    value={serialNumber}
                    onChange={(e) => setSerialNumber(e.target.value)}
                    placeholder="e.g. A1234567"
                    className="w-full h-11 px-3 rounded-xl bg-field-background border border-field-border text-sm font-mono text-foreground placeholder:text-field-placeholder focus:outline-none focus:border-focus"
                  />
                </label>

                <label className="space-y-1 block">
                  <span className="text-xs text-muted">MAC Address</span>
                  <input
                    type="text"
                    value={macAddress}
                    onChange={(e) => setMacAddress(e.target.value)}
                    placeholder="00:05:A6:..."
                    className="w-full h-11 px-3 rounded-xl bg-field-background border border-field-border text-sm font-mono text-foreground placeholder:text-field-placeholder focus:outline-none focus:border-focus"
                  />
                </label>

                <label className="space-y-1 block">
                  <span className="text-xs text-muted">Verified IP Address</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={verifiedIp}
                    onChange={(e) => setVerifiedIp(e.target.value)}
                    placeholder="192.168.10.x"
                    className="w-full h-11 px-3 rounded-xl bg-field-background border border-field-border text-sm font-mono tabular-nums text-foreground placeholder:text-field-placeholder focus:outline-none focus:border-focus"
                  />
                </label>

                <label className="space-y-1 block">
                  <span className="text-xs text-muted">Firmware Version</span>
                  <input
                    type="text"
                    value={firmwareVersion}
                    onChange={(e) => setFirmwareVersion(e.target.value)}
                    placeholder="e.g. v3.12.0"
                    className="w-full h-11 px-3 rounded-xl bg-field-background border border-field-border text-sm font-mono text-foreground placeholder:text-field-placeholder focus:outline-none focus:border-focus"
                  />
                </label>

                <label className="space-y-1 block">
                  <span className="text-xs text-muted">Installed Location</span>
                  <input
                    type="text"
                    value={installedLocation}
                    onChange={(e) => setInstalledLocation(e.target.value)}
                    placeholder="Rack 01 / U14"
                    className="w-full h-11 px-3 rounded-xl bg-field-background border border-field-border text-sm text-foreground placeholder:text-field-placeholder focus:outline-none focus:border-focus"
                  />
                </label>

                <label className="space-y-1 block">
                  <span className="text-xs text-muted">Verified By</span>
                  <input
                    type="text"
                    value={deviceVerifiedBy}
                    onChange={(e) => setDeviceVerifiedBy(e.target.value)}
                    placeholder="Tech initials"
                    className="w-full h-11 px-3 rounded-xl bg-field-background border border-field-border text-sm text-foreground placeholder:text-field-placeholder focus:outline-none focus:border-focus"
                  />
                </label>
              </div>

              <label className="space-y-1 block">
                <span className="text-xs text-muted">Field Notes</span>
                <textarea
                  rows={2}
                  value={deviceNotes}
                  onChange={(e) => setDeviceNotes(e.target.value)}
                  placeholder="DIP switches, gain structure, VLAN, mounting notes..."
                  className="w-full px-3 py-2.5 rounded-xl bg-field-background border border-field-border text-sm text-foreground placeholder:text-field-placeholder focus:outline-none focus:border-focus resize-none"
                />
              </label>

              <CommissioningEvidenceSection
                evidence={deviceEvidence}
                status={deviceStatus}
                capturedBy={deviceVerifiedBy}
                onChange={setDeviceEvidence}
                compact
              />
            </>
          ) : null}
        </div>

        {/* Sticky Footer CTA */}
        <div className="px-4 py-3 border-t border-border bg-surface/95 flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (cable) persistCable();
              else persistDevice();
              onClose();
            }}
            className="flex-1 min-h-[46px] rounded-xl bg-accent hover:bg-sky-500 text-accent-foreground font-semibold text-sm flex items-center justify-center gap-2 transition-colors active:scale-[0.99] cursor-pointer"
          >
            {savedFeedback ? (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>Saved</span>
              </>
            ) : (
              <span>Save Field Record</span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
