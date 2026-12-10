import React, { useState, useMemo } from 'react';
import {
  CanvasSheet,
  PlacedDevice,
  PortDefinition,
  CableConnection,
} from '../types/cad';
import { checkPortCompatibility } from '../utils/validation';
import { generateSmartCableTag } from '../utils/cableLabeling';
import {
  X,
  Link2,
  ArrowRight,
  ExternalLink,
  Layers,
  Cpu,
  Zap,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';

interface CrossSheetLinkModalProps {
  isOpen: boolean;
  onClose: () => void;
  sheets: CanvasSheet[];
  currentSheetId: string;
  sourceDeviceId: string;
  sourcePort: PortDefinition;
  isOutput: boolean;
  existingCables: CableConnection[];
  onConnect: (
    targetSheetId: string,
    targetDeviceId: string,
    targetPortId: string,
    cableTag: string,
    cableType: string
  ) => void;
}

export const CrossSheetLinkModal: React.FC<CrossSheetLinkModalProps> = ({
  isOpen,
  onClose,
  sheets,
  currentSheetId,
  sourceDeviceId,
  sourcePort,
  isOutput,
  existingCables,
  onConnect,
}) => {
  // Find current sheet and source device
  const currentSheet = useMemo(
    () => sheets.find((s) => s.id === currentSheetId) || sheets[0],
    [sheets, currentSheetId]
  );

  const sourceDevice = useMemo(
    () => currentSheet.devices.find((d) => d.id === sourceDeviceId),
    [currentSheet, sourceDeviceId]
  );

  // Available target sheets (all other sheets)
  const availableTargetSheets = useMemo(
    () => sheets.filter((s) => s.id !== currentSheetId),
    [sheets, currentSheetId]
  );

  // Selected Target Sheet state
  const [selectedTargetSheetId, setSelectedTargetSheetId] = useState<string>(
    () => (availableTargetSheets[0]?.id || '')
  );

  // Update selected sheet when availableTargetSheets changes
  React.useEffect(() => {
    if (!availableTargetSheets.some((s) => s.id === selectedTargetSheetId)) {
      if (availableTargetSheets.length > 0) {
        setSelectedTargetSheetId(availableTargetSheets[0].id);
      }
    }
  }, [availableTargetSheets, selectedTargetSheetId]);

  const targetSheet = useMemo(
    () => sheets.find((s) => s.id === selectedTargetSheetId),
    [sheets, selectedTargetSheetId]
  );

  // Target devices on the selected sheet
  const targetDevices = useMemo(
    () => targetSheet?.devices || [],
    [targetSheet]
  );

  // Selected Target Device state
  const [selectedTargetDeviceId, setSelectedTargetDeviceId] = useState<string>('');

  React.useEffect(() => {
    if (targetDevices.length > 0) {
      // Pick first device with a compatible port, or first device
      const compatibleDev = targetDevices.find((dev) => {
        const candidatePorts = isOutput ? dev.inputs : dev.outputs;
        return candidatePorts.some((p) => checkPortCompatibility(sourcePort, p));
      });
      setSelectedTargetDeviceId(compatibleDev?.id || targetDevices[0].id);
    } else {
      setSelectedTargetDeviceId('');
    }
  }, [targetDevices, isOutput, sourcePort]);

  const selectedTargetDevice = useMemo(
    () => targetDevices.find((d) => d.id === selectedTargetDeviceId),
    [targetDevices, selectedTargetDeviceId]
  );

  // Target ports on selected device
  const candidateTargetPorts = useMemo(() => {
    if (!selectedTargetDevice) return [];
    return isOutput ? selectedTargetDevice.inputs : selectedTargetDevice.outputs;
  }, [selectedTargetDevice, isOutput]);

  // Selected Target Port state
  const [selectedTargetPortId, setSelectedTargetPortId] = useState<string>('');

  React.useEffect(() => {
    if (candidateTargetPorts.length > 0) {
      const compatiblePort = candidateTargetPorts.find((p) =>
        checkPortCompatibility(sourcePort, p)
      );
      setSelectedTargetPortId(compatiblePort?.id || candidateTargetPorts[0].id);
    } else {
      setSelectedTargetPortId('');
    }
  }, [candidateTargetPorts, sourcePort]);

  const selectedTargetPort = useMemo(
    () => candidateTargetPorts.find((p) => p.id === selectedTargetPortId),
    [candidateTargetPorts, selectedTargetPortId]
  );

  // Compatibility check
  const isCompatible = useMemo(() => {
    if (!selectedTargetPort) return false;
    return checkPortCompatibility(sourcePort, selectedTargetPort);
  }, [sourcePort, selectedTargetPort]);

  // Auto-generated Cable Tag based on user's standard
  const defaultTag = useMemo(() => {
    const fromDev = isOutput ? sourceDevice : selectedTargetDevice;
    const toDev = isOutput ? selectedTargetDevice : sourceDevice;
    return generateSmartCableTag(
      sourcePort.signalCategory,
      fromDev || null,
      toDev || null,
      existingCables
    );
  }, [sourcePort, sourceDevice, selectedTargetDevice, isOutput, existingCables]);

  const [cableTag, setCableTag] = useState<string>('');
  const [cableType, setCableType] = useState<string>('');

  // Keep tag in sync with default
  React.useEffect(() => {
    setCableTag(defaultTag);
    setCableType(`${sourcePort.connectorType} Cable`);
  }, [defaultTag, sourcePort.connectorType]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTargetSheetId || !selectedTargetDeviceId || !selectedTargetPortId) {
      return;
    }

    onConnect(
      selectedTargetSheetId,
      selectedTargetDeviceId,
      selectedTargetPortId,
      cableTag.trim() || defaultTag,
      cableType.trim() || `${sourcePort.connectorType} Cable`
    );
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center z-50 p-4 select-none animate-in fade-in duration-150">
      <div className="bg-slate-900 border border-slate-700/80 rounded-xl max-w-xl w-full flex flex-col shadow-2xl text-slate-200 overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between bg-slate-950/80 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 bg-sky-500/10 border border-sky-500/30 rounded-lg text-sky-400">
              <Link2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                Cross-Sheet Cable Link
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300 border border-sky-500/30 font-normal">
                  Off-Page Connector
                </span>
              </h3>
              <p className="text-[11px] text-slate-400">
                Connect a signal from this drawing sheet to a destination on another sheet
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-200 hover:bg-slate-800 rounded transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          {/* Signal Origin & Destination Comparison Card */}
          <div className="p-3 bg-slate-950 rounded-lg border border-slate-800 flex items-center justify-between gap-3">
            {/* Source Info */}
            <div className="flex-1 min-w-0">
              <span className="text-[9.5px] font-mono uppercase text-slate-400 font-semibold block mb-0.5">
                ORIGIN ({currentSheet.sheetNumber})
              </span>
              <p className="font-semibold text-slate-100 truncate text-xs">
                {sourceDevice?.customName || sourceDevice?.productName || sourceDevice?.model || 'Source Device'}
              </p>
              <div className="flex items-center gap-1.5 mt-1 text-[10.5px]">
                <span className="text-sky-400 font-mono font-medium">{sourcePort.name}</span>
                <span className="text-slate-500">•</span>
                <span className="text-slate-400 font-mono text-[10px]">{sourcePort.connectorType}</span>
              </div>
            </div>

            <div className="shrink-0 p-2 bg-slate-900 border border-slate-700/80 rounded-full text-slate-400">
              <ArrowRight className="w-4 h-4 text-sky-400" />
            </div>

            {/* Target Info */}
            <div className="flex-1 min-w-0 text-right">
              <span className="text-[9.5px] font-mono uppercase text-slate-400 font-semibold block mb-0.5">
                DESTINATION ({targetSheet?.sheetNumber || 'Select'})
              </span>
              <p className="font-semibold text-slate-100 truncate text-xs">
                {selectedTargetDevice?.customName || selectedTargetDevice?.productName || selectedTargetDevice?.model || 'Pick Device'}
              </p>
              <div className="flex items-center justify-end gap-1.5 mt-1 text-[10.5px]">
                <span className="text-emerald-400 font-mono font-medium">
                  {selectedTargetPort?.name || 'Pick Port'}
                </span>
                {selectedTargetPort && (
                  <>
                    <span className="text-slate-500">•</span>
                    <span className="text-slate-400 font-mono text-[10px]">{selectedTargetPort.connectorType}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {availableTargetSheets.length === 0 ? (
            <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-lg text-amber-300 space-y-1">
              <div className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="w-4 h-4 text-amber-400" />
                No Other Drawing Sheets Available
              </div>
              <p className="text-[11px] text-amber-200/80">
                Your project currently has only one drawing sheet. Click the "+" button in the header toolbar to add a second drawing sheet, then return here to link cables across sheets.
              </p>
            </div>
          ) : (
            <>
              {/* 1. Target Sheet Selector */}
              <div>
                <label className="text-[10px] font-mono uppercase text-slate-400 block mb-1">
                  1. SELECT TARGET DRAWING SHEET
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {availableTargetSheets.map((s) => {
                    const isSelected = s.id === selectedTargetSheetId;
                    return (
                      <button
                        type="button"
                        key={s.id}
                        onClick={() => setSelectedTargetSheetId(s.id)}
                        className={`p-2.5 rounded-lg border text-left transition-all flex items-center justify-between ${
                          isSelected
                            ? 'bg-sky-500/15 border-sky-400 text-sky-200 shadow-sm'
                            : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <div className="min-w-0 pr-1">
                          <span className="font-mono text-[10px] font-bold text-sky-400 block">
                            {s.sheetNumber}
                          </span>
                          <span className="font-semibold text-xs truncate block text-slate-100">
                            {s.name}
                          </span>
                          <span className="text-[9.5px] text-slate-400 block truncate">
                            {s.devices.length} devices available
                          </span>
                        </div>
                        {isSelected && <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. Target Device and Port Selectors */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-mono uppercase text-slate-400 block mb-1">
                    2. TARGET DEVICE
                  </label>
                  {targetDevices.length === 0 ? (
                    <div className="p-2.5 bg-slate-950 border border-slate-800 rounded text-slate-500 text-[11px]">
                      No devices on {targetSheet?.sheetNumber}.
                    </div>
                  ) : (
                    <select
                      value={selectedTargetDeviceId}
                      onChange={(e) => setSelectedTargetDeviceId(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-700 text-slate-200 rounded p-2 text-xs focus:outline-hidden focus:border-sky-500 font-medium"
                    >
                      {targetDevices.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.customName || d.productName || d.model} ({d.manufacturer})
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div>
                  <label className="text-[10px] font-mono uppercase text-slate-400 block mb-1">
                    3. TARGET PORT ({isOutput ? 'INPUT' : 'OUTPUT'})
                  </label>
                  {candidateTargetPorts.length === 0 ? (
                    <div className="p-2.5 bg-slate-950 border border-slate-800 rounded text-slate-500 text-[11px]">
                      No {isOutput ? 'input' : 'output'} ports on this device.
                    </div>
                  ) : (
                    <select
                      value={selectedTargetPortId}
                      onChange={(e) => setSelectedTargetPortId(e.target.value)}
                      className={`w-full bg-slate-950 border rounded p-2 text-xs focus:outline-hidden font-mono ${
                        isCompatible
                          ? 'border-slate-700 text-slate-200 focus:border-sky-500'
                          : 'border-amber-500/70 text-amber-300'
                      }`}
                    >
                      {candidateTargetPorts.map((p) => {
                        const match = checkPortCompatibility(sourcePort, p);
                        return (
                          <option key={p.id} value={p.id}>
                            {p.name} [{p.connectorType}] {match ? '✓' : '(mismatch)'}
                          </option>
                        );
                      })}
                    </select>
                  )}
                </div>
              </div>

              {/* Compatibility Status Banner */}
              {selectedTargetPort && (
                <div
                  className={`p-2 rounded border flex items-center justify-between text-[11px] ${
                    isCompatible
                      ? 'bg-emerald-950/30 border-emerald-500/30 text-emerald-300'
                      : 'bg-amber-950/30 border-amber-500/30 text-amber-300'
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    {isCompatible ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    )}
                    <span>
                      {isCompatible
                        ? `Compatible: ${sourcePort.signalCategory} (${sourcePort.connectorType}) connects to ${selectedTargetPort.connectorType}`
                        : `Port Warning: ${sourcePort.connectorType} into ${selectedTargetPort.connectorType} (${selectedTargetPort.signalCategory})`}
                    </span>
                  </div>
                </div>
              )}

              {/* 3. Cable Tag & Specification */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-slate-800">
                <div>
                  <label className="text-[10px] font-mono uppercase text-slate-400 block mb-1">
                    CABLE ID TAG (AV CAD SCHEME)
                  </label>
                  <input
                    type="text"
                    value={cableTag}
                    onChange={(e) => setCableTag(e.target.value)}
                    placeholder="e.g. V1001"
                    className="w-full bg-slate-950 border border-slate-700 text-slate-100 rounded px-2.5 py-1.5 text-xs font-mono font-semibold focus:outline-hidden focus:border-sky-500"
                  />
                  <span className="text-[9.5px] text-slate-500 block mt-0.5">
                    Adheres to your V100X/V200X/A100X CAD format
                  </span>
                </div>

                <div>
                  <label className="text-[10px] font-mono uppercase text-slate-400 block mb-1">
                    SPECIFICATION TYPE
                  </label>
                  <input
                    type="text"
                    value={cableType}
                    onChange={(e) => setCableType(e.target.value)}
                    placeholder="e.g. High-Speed HDMI 2.0"
                    className="w-full bg-slate-950 border border-slate-700 text-slate-100 rounded px-2.5 py-1.5 text-xs focus:outline-hidden focus:border-sky-500"
                  />
                </div>
              </div>
            </>
          )}

          {/* Footer Controls */}
          <div className="pt-3 border-t border-slate-800 flex items-center justify-between">
            <div className="text-[10.5px] text-slate-400 flex items-center gap-1.5">
              <ExternalLink className="w-3.5 h-3.5 text-sky-400" />
              <span>Creates interactive Off-Page Reference Flags on both sheets</span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 text-xs text-slate-400 hover:text-slate-200 rounded"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  availableTargetSheets.length === 0 ||
                  !selectedTargetDeviceId ||
                  !selectedTargetPortId
                }
                className="px-4 py-1.5 bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white font-medium rounded-lg text-xs transition-colors shadow-sm flex items-center gap-1.5"
              >
                <Link2 className="w-3.5 h-3.5" />
                Create Cross-Sheet Link
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
