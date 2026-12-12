import React, { useState, useMemo, useEffect } from 'react';
import {
  CanvasSheet,
  PortDefinition,
  CableConnection,
} from '../types/cad';
import { checkPortCompatibility } from '../utils/validation';
import { getDeviceAllPorts, isTargetPortCandidate } from '../utils/portUtils';
import { generateSmartCableTag } from '../utils/cableLabeling';
import {
  Link2,
  ArrowRight,
  ExternalLink,
  CheckCircle2,
} from 'lucide-react';
import {
  Alert,
  Button,
  Card,
  Chip,
  Input,
  Label,
  Separator,
} from '@heroui/react';
import { AppModal, AppSelect } from './ui/HeroHelpers';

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
  const currentSheet = useMemo(
    () => sheets.find((s) => s.id === currentSheetId) || sheets[0],
    [sheets, currentSheetId]
  );

  const sourceDevice = useMemo(
    () => currentSheet.devices.find((d) => d.id === sourceDeviceId),
    [currentSheet, sourceDeviceId]
  );

  const availableTargetSheets = useMemo(
    () => sheets.filter((s) => s.id !== currentSheetId),
    [sheets, currentSheetId]
  );

  const [selectedTargetSheetId, setSelectedTargetSheetId] = useState<string>(
    () => availableTargetSheets[0]?.id || ''
  );

  useEffect(() => {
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

  const targetDevices = useMemo(() => targetSheet?.devices || [], [targetSheet]);
  const [selectedTargetDeviceId, setSelectedTargetDeviceId] = useState<string>('');

  useEffect(() => {
    if (targetDevices.length > 0) {
      const compatibleDev = targetDevices.find((dev) =>
        getDeviceAllPorts(dev).some(({ port }) => isTargetPortCandidate(sourcePort, port))
      );
      setSelectedTargetDeviceId(compatibleDev?.id || targetDevices[0].id);
    } else {
      setSelectedTargetDeviceId('');
    }
  }, [targetDevices, isOutput, sourcePort]);

  const selectedTargetDevice = useMemo(
    () => targetDevices.find((d) => d.id === selectedTargetDeviceId),
    [targetDevices, selectedTargetDeviceId]
  );

  const candidateTargetPorts = useMemo(() => {
    if (!selectedTargetDevice) return [];
    const allPorts = getDeviceAllPorts(selectedTargetDevice).map((e) => e.port);
    if (
      sourcePort.direction === 'bidirectional' ||
      allPorts.some((p) => p.direction === 'bidirectional')
    ) {
      return allPorts;
    }
    return isOutput ? selectedTargetDevice.inputs : selectedTargetDevice.outputs;
  }, [selectedTargetDevice, isOutput, sourcePort.direction]);

  const [selectedTargetPortId, setSelectedTargetPortId] = useState<string>('');

  useEffect(() => {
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

  const isCompatible = useMemo(() => {
    if (!selectedTargetPort) return false;
    return checkPortCompatibility(sourcePort, selectedTargetPort);
  }, [sourcePort, selectedTargetPort]);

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

  useEffect(() => {
    setCableTag(defaultTag);
    setCableType(`${sourcePort.connectorType} Cable`);
  }, [defaultTag, sourcePort.connectorType]);

  const handleSubmit = () => {
    if (!selectedTargetSheetId || !selectedTargetDeviceId || !selectedTargetPortId) return;
    onConnect(
      selectedTargetSheetId,
      selectedTargetDeviceId,
      selectedTargetPortId,
      cableTag.trim() || defaultTag,
      cableType.trim() || `${sourcePort.connectorType} Cable`
    );
    onClose();
  };

  const deviceOptions = targetDevices.map((d) => ({
    value: d.id,
    label: `${d.customName || d.productName || d.model} (${d.manufacturer})`,
  }));

  const portOptions = candidateTargetPorts.map((p) => {
    const match = checkPortCompatibility(sourcePort, p);
    return {
      value: p.id,
      label: `${p.name} [${p.connectorType}] ${match ? '✓' : '(mismatch)'}`,
    };
  });

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title={
        <span className="inline-flex items-center gap-2">
          <span>Cross-Sheet Cable Link</span>
          <Chip size="sm" color="accent" variant="soft" className="text-[10px] font-mono h-5 px-2">
            Off-Page Connector
          </Chip>
        </span>
      }
      subtitle="Connect a signal from this drawing sheet to a destination on another sheet"
      icon={<Link2 className="w-4 h-4" />}
      maxWidthClass="max-w-xl"
      footer={
        <>
          <div className="text-[11px] text-muted flex items-center gap-1.5">
            <ExternalLink className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>Creates interactive Off-Page Reference Flags on both sheets</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button size="sm" variant="ghost" onPress={onClose}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              isDisabled={
                availableTargetSheets.length === 0 ||
                !selectedTargetDeviceId ||
                !selectedTargetPortId
              }
              onPress={handleSubmit}
              className="gap-1.5"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>Create Link</span>
            </Button>
          </div>
        </>
      }
    >
      <div className="space-y-4 text-xs">
        {/* Origin & Destination Summary Card */}
        <Card
          variant="secondary"
          className="p-3.5 bg-background/80 rounded-xl border border-border flex-row items-center justify-between gap-3 shadow-none"
        >
          <div className="flex-1 min-w-0">
            <span className="text-[9.5px] font-mono uppercase text-muted font-semibold block mb-0.5">
              ORIGIN ({currentSheet.sheetNumber})
            </span>
            <p className="font-semibold text-foreground truncate text-xs">
              {sourceDevice?.customName ||
                sourceDevice?.productName ||
                sourceDevice?.model ||
                'Source Device'}
            </p>
            <div className="flex items-center gap-1.5 mt-1 text-[10.5px]">
              <span className="text-sky-400 font-mono font-medium">{sourcePort.name}</span>
              <span className="text-muted">•</span>
              <span className="text-muted font-mono text-[10px]">{sourcePort.connectorType}</span>
            </div>
          </div>

          <div className="shrink-0 p-2 bg-surface border border-border rounded-full">
            <ArrowRight className="w-4 h-4 text-sky-400" />
          </div>

          <div className="flex-1 min-w-0 text-right">
            <span className="text-[9.5px] font-mono uppercase text-muted font-semibold block mb-0.5">
              DESTINATION ({targetSheet?.sheetNumber || 'Select'})
            </span>
            <p className="font-semibold text-foreground truncate text-xs">
              {selectedTargetDevice?.customName ||
                selectedTargetDevice?.productName ||
                selectedTargetDevice?.model ||
                'Pick Device'}
            </p>
            <div className="flex items-center justify-end gap-1.5 mt-1 text-[10.5px]">
              <span className="text-emerald-400 font-mono font-medium">
                {selectedTargetPort?.name || 'Pick Port'}
              </span>
              {selectedTargetPort && (
                <>
                  <span className="text-muted">•</span>
                  <span className="text-muted font-mono text-[10px]">
                    {selectedTargetPort.connectorType}
                  </span>
                </>
              )}
            </div>
          </div>
        </Card>

        {availableTargetSheets.length === 0 ? (
          <Alert status="warning" className="text-xs">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title className="text-xs font-semibold">
                No Other Drawing Sheets Available
              </Alert.Title>
              <Alert.Description className="text-[11px]">
                Click the "+" button in the header sheet bar to add a second drawing sheet, then
                return here to link cables across sheets.
              </Alert.Description>
            </Alert.Content>
          </Alert>
        ) : (
          <>
            {/* 1. Target Sheet Selector */}
            <div className="space-y-1.5">
              <Label className="text-[10px] font-mono uppercase text-muted">
                1. Select Target Drawing Sheet
              </Label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {availableTargetSheets.map((s) => {
                  const isSelected = s.id === selectedTargetSheetId;
                  return (
                    <Card
                      key={s.id}
                      variant="secondary"
                      onClick={() => setSelectedTargetSheetId(s.id)}
                      className={`p-2.5 rounded-lg border text-left cursor-pointer transition-all flex-row items-center justify-between shadow-none ${
                        isSelected
                          ? 'bg-accent/15 border-accent text-sky-200'
                          : 'bg-background/70 border-border hover:border-muted/50'
                      }`}
                    >
                      <div className="min-w-0 pr-1">
                        <span className="font-mono text-[10px] font-bold text-sky-400 block">
                          {s.sheetNumber}
                        </span>
                        <span className="font-semibold text-xs truncate block text-foreground">
                          {s.name}
                        </span>
                        <span className="text-[10px] text-muted block truncate">
                          {s.devices.length} devices available
                        </span>
                      </div>
                      {isSelected && <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0" />}
                    </Card>
                  );
                })}
              </div>
            </div>

            {/* 2. Target Device and Port Selectors */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-[10px] font-mono uppercase text-muted">
                  2. Target Device
                </Label>
                {targetDevices.length === 0 ? (
                  <div className="p-2 bg-background border border-border rounded-lg text-muted text-[11px]">
                    No devices on {targetSheet?.sheetNumber}.
                  </div>
                ) : (
                  <AppSelect
                    ariaLabel="Target Device"
                    value={selectedTargetDeviceId}
                    onChange={setSelectedTargetDeviceId}
                    options={deviceOptions}
                    size="sm"
                  />
                )}
              </div>

              <div className="space-y-1">
                <Label className="text-[10px] font-mono uppercase text-muted">
                  3. Target Port ({isOutput ? 'Input' : 'Output'})
                </Label>
                {candidateTargetPorts.length === 0 ? (
                  <div className="p-2 bg-background border border-border rounded-lg text-muted text-[11px]">
                    No {isOutput ? 'input' : 'output'} ports on this device.
                  </div>
                ) : (
                  <AppSelect
                    ariaLabel="Target Port"
                    value={selectedTargetPortId}
                    onChange={setSelectedTargetPortId}
                    options={portOptions}
                    size="sm"
                  />
                )}
              </div>
            </div>

            {/* Compatibility Status Banner */}
            {selectedTargetPort && (
              <Alert status={isCompatible ? 'success' : 'warning'} className="p-2.5 text-[11px]">
                <Alert.Indicator />
                <Alert.Content>
                  <Alert.Description className="text-[11px]">
                    {isCompatible
                      ? `Compatible: ${sourcePort.signalCategory} (${sourcePort.connectorType}) connects to ${selectedTargetPort.connectorType}`
                      : `Port Warning: ${sourcePort.connectorType} into ${selectedTargetPort.connectorType} (${selectedTargetPort.signalCategory})`}
                  </Alert.Description>
                </Alert.Content>
              </Alert>
            )}

            <Separator />

            {/* 3. Cable Tag & Specification */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-[10px] font-mono uppercase text-muted">
                  Cable ID Tag (AV CAD Scheme)
                </Label>
                <Input
                  type="text"
                  fullWidth
                  value={cableTag}
                  onChange={(e) => setCableTag(e.target.value)}
                  placeholder="e.g. V1001"
                  className="h-8 px-2.5 text-xs font-mono font-semibold"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-[10px] font-mono uppercase text-muted">
                  Specification Type
                </Label>
                <Input
                  type="text"
                  fullWidth
                  value={cableType}
                  onChange={(e) => setCableType(e.target.value)}
                  placeholder="e.g. High-Speed HDMI 2.0"
                  className="h-8 px-2.5 text-xs"
                />
              </div>
            </div>
          </>
        )}
      </div>
    </AppModal>
  );
};
