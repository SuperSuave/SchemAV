import React, { useState, useEffect, useMemo } from 'react';
import {
  DeviceTemplate,
  EquipmentCategory,
  PortDefinition,
  SignalCategory,
  ConnectorType,
  RackWidthFraction,
} from '../types/cad';
import {
  Plus,
  Trash2,
  Cpu,
  Check,
  Network,
  Globe,
  MapPin,
  Zap,
  ArrowUp,
  ArrowDown,
  ArrowLeftRight,
  SlidersHorizontal,
  AlertTriangle,
} from 'lucide-react';
import {
  Button,
  Card,
  Chip,
  Input,
  Label,
  Surface,
  TextArea,
} from '@heroui/react';
import { getDeviceLayout } from '../utils/cadLayout';
import { getShortConnectorTag, isEuroblockPort } from '../utils/euroblock';
import { isNaturallyBidirectionalConnector } from '../utils/portUtils';
import { findTemplateDuplicates } from '../utils/deviceLibrary';
import { EuroblockPinoutEditor } from './EuroblockPinoutEditor';
import { AppModal, AppSelect } from './ui/HeroHelpers';

interface CustomDeviceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveTemplate: (template: DeviceTemplate) => void;
  editingTemplate: DeviceTemplate | null;
  standardTemplates?: DeviceTemplate[];
  customTemplates?: DeviceTemplate[];
}

const CONNECTOR_OPTIONS = [
  'HDMI',
  'SDI',
  'DisplayPort',
  'HD15',
  'HDBaseT',
  'XLR',
  'Euroblock',
  'Speakon',
  'RCA',
  '3.5mm',
  'RJ45',
  'Fiber',
  'USB-C',
  'USB-A',
  'USB-B',
  'RS-232',
  'Relay',
  'IEC-AC',
  'DC-Barrel',
].map((c) => ({ value: c, label: c }));

const SIGNAL_CATEGORY_OPTIONS: { value: SignalCategory; label: string }[] = [
  { value: 'video', label: 'Video (HDMI/SDI)' },
  { value: 'dante', label: 'Dante / AES67' },
  { value: 'audio-line', label: 'Analog Line Audio' },
  { value: 'audio-mic', label: 'Microphone Level' },
  { value: 'audio-speaker', label: 'Speaker High-Level' },
  { value: 'network', label: 'Network / PoE' },
  { value: 'control', label: 'Control (RS232/Relay)' },
  { value: 'usb', label: 'USB Data' },
  { value: 'power', label: 'AC/DC Power' },
];

const EQUIPMENT_CATEGORY_OPTIONS: { value: EquipmentCategory; label: string }[] = [
  { value: 'video-switch', label: 'Video Switcher / Matrix' },
  { value: 'video-source', label: 'Video Source / Camera' },
  { value: 'dsp', label: 'Audio DSP / Mixer' },
  { value: 'audio-source', label: 'Microphone / Audio Source' },
  { value: 'amplifier', label: 'Power Amplifier' },
  { value: 'speaker', label: 'Loudspeaker' },
  { value: 'display', label: 'Display / Projector' },
  { value: 'network', label: 'Network Switch / IT' },
  { value: 'control', label: 'Control Automation' },
  { value: 'power', label: 'Power Distribution' },
  { value: 'conferencing', label: 'Conferencing Codec' },
];

const RU_OPTIONS = [
  { value: '0', label: 'Surface / Wall Mounted (0 RU)' },
  { value: '1', label: '1 RU (1.75")' },
  { value: '2', label: '2 RU (3.5")' },
  { value: '3', label: '3 RU (5.25")' },
  { value: '4', label: '4 RU (7.0")' },
];

const RACK_WIDTH_OPTIONS: { value: RackWidthFraction; label: string }[] = [
  { value: 'full', label: 'Full Width (19")' },
  { value: 'half', label: '1/2 Rack (4/8 RSU)' },
  { value: 'quarter', label: '1/4 Rack (2/8 RSU)' },
  { value: 'eighth', label: '1/8 Rack (1/8 RSU)' },
];

const RACK_DEPTH_OPTIONS = [
  { value: '3', label: '3" (RSU 123/126/129)' },
  { value: '6', label: '6" (RSU 126/129)' },
  { value: '9', label: '9" (RSU 129)' },
  { value: '12', label: '12"+ (Standard Rack)' },
];

const RACK_SCREW_OPTIONS = [
  { value: 'auto', label: 'Auto (EIA)' },
  { value: '4', label: '4× #10-32' },
  { value: '2', label: '2× #10-32' },
  { value: '6', label: '6× #10-32' },
  { value: '8', label: '8× #10-32' },
  { value: '0', label: '0 (RSU / Shelf)' },
];

function getNextAutoIncrementPort(
  existingPorts: PortDefinition[],
  direction: 'input' | 'output'
): PortDefinition {
  const isOutput = direction === 'output';
  const defaultPrefix = isOutput ? 'OUT' : 'IN';

  if (existingPorts.length === 0) {
    return {
      id: `${direction}-${Date.now()}-1`,
      name: `${defaultPrefix} 1`,
      direction,
      signalCategory: 'video',
      connectorType: 'HDMI',
    };
  }

  const lastPort = existingPorts[existingPorts.length - 1];
  const match = lastPort.name.match(/^(.*?)(\d+)$/);

  let nextName: string;
  if (match) {
    const prefix = match[1];
    const num = parseInt(match[2], 10);
    const numDigits = match[2].length;
    const nextNum = (num + 1).toString().padStart(numDigits, '0');
    nextName = `${prefix}${nextNum}`;
  } else {
    nextName = `${lastPort.name} ${existingPorts.length + 1}`;
  }

  return {
    id: `${direction}-${Date.now()}-${existingPorts.length + 1}`,
    name: nextName,
    direction,
    signalCategory: lastPort.signalCategory,
    connectorType: lastPort.connectorType,
    voltageOrLevel: lastPort.voltageOrLevel,
    maxBandwidthOrFormat: lastPort.maxBandwidthOrFormat,
  };
}

const VIDEO_FORMAT_CONNECTORS: ConnectorType[] = [
  'HDMI',
  'SDI',
  'DisplayPort',
  'HDBaseT',
  'Fiber',
];

interface PortPreflightFieldsProps {
  port: PortDefinition;
  onPatch: (patch: Partial<PortDefinition>) => void;
}

/** Per-port fields that feed the preflight video and PoE checks. */
const PortPreflightFields: React.FC<PortPreflightFieldsProps> = ({ port, onPatch }) => {
  const showPoe = port.connectorType === 'RJ45' && port.signalCategory !== 'power';
  const showFormat =
    port.signalCategory === 'video' || VIDEO_FORMAT_CONNECTORS.includes(port.connectorType);
  if (!showPoe && !showFormat) return null;
  const isPoe = port.voltageOrLevel === 'poe';

  return (
    <div className="flex items-center gap-2">
      {showPoe && (
        <button
          type="button"
          aria-label={`Toggle PoE on ${port.name}`}
          aria-pressed={isPoe}
          title="Mark this port as PoE-capable for the PoE budget check"
          onClick={() => onPatch({ voltageOrLevel: isPoe ? undefined : 'poe' })}
          className={`h-6 px-2 rounded border font-mono text-[9px] font-semibold shrink-0 transition-colors cursor-pointer ${
            isPoe
              ? 'bg-amber-500/20 border-amber-400 text-amber-300'
              : 'bg-background border-border text-muted hover:text-amber-300 hover:border-amber-400/60'
          }`}
        >
          {isPoe ? 'PoE ✓' : 'PoE'}
        </button>
      )}
      {showFormat && (
        <Input
          type="text"
          aria-label={`${port.name} video format`}
          value={port.maxBandwidthOrFormat || ''}
          onChange={(e) => onPatch({ maxBandwidthOrFormat: e.target.value || undefined })}
          placeholder="Max format, e.g. 4K60 4:4:4 / 1080p60"
          className="flex-1 h-6 px-2 text-[10px] font-mono"
        />
      )}
    </div>
  );
};

export const CustomDeviceModal: React.FC<CustomDeviceModalProps> = ({
  isOpen,
  onClose,
  onSaveTemplate,
  editingTemplate,
  standardTemplates = [],
  customTemplates = [],
}) => {
  const [productName, setProductName] = useState('');
  const [modelNumber, setModelNumber] = useState('');
  const [manufacturer, setManufacturer] = useState('');
  const [category, setCategory] = useState<EquipmentCategory>('video-switch');
  const [rackUnits, setRackUnits] = useState<number>(1);
  const [rackWidth, setRackWidth] = useState<RackWidthFraction>('full');
  const [rackDepthInches, setRackDepthInches] = useState<number>(6);
  const [rackScrewCount, setRackScrewCount] = useState<number | undefined>(undefined);
  const [powerWatts, setPowerWatts] = useState<number>(45);
  const [poeBudgetInput, setPoeBudgetInput] = useState('');
  const [hostname, setHostname] = useState('');
  const [ipAddress, setIpAddress] = useState('');
  const [location, setLocation] = useState('');
  const [notes, setNotes] = useState('');
  const [inputs, setInputs] = useState<PortDefinition[]>([]);
  const [outputs, setOutputs] = useState<PortDefinition[]>([]);
  const [inputBatchCount, setInputBatchCount] = useState<number>(1);
  const [outputBatchCount, setOutputBatchCount] = useState<number>(1);
  const [expandedPinoutKey, setExpandedPinoutKey] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setExpandedPinoutKey(null);
      if (editingTemplate) {
        setProductName(editingTemplate.productName || '');
        setModelNumber(editingTemplate.model || editingTemplate.modelNumber || '');
        setManufacturer(editingTemplate.manufacturer || '');
        setCategory(editingTemplate.category || 'video-switch');
        setRackUnits(editingTemplate.rackUnits || 0);
        setRackWidth(editingTemplate.rackWidth || 'full');
        setRackDepthInches(editingTemplate.rackDepthInches || 6);
        setRackScrewCount(editingTemplate.rackScrewCount);
        setPowerWatts(editingTemplate.powerConsumptionWatts || 0);
        setPoeBudgetInput(
          editingTemplate.poeBudgetWatts ? String(editingTemplate.poeBudgetWatts) : ''
        );
        setHostname(editingTemplate.hostname || '');
        setIpAddress(editingTemplate.ipAddress || '');
        setLocation(editingTemplate.location || '');
        setNotes(editingTemplate.notes || '');
        setInputs(editingTemplate.inputs.map((p) => ({ ...p })));
        setOutputs(editingTemplate.outputs.map((p) => ({ ...p })));
      } else {
        setProductName('');
        setModelNumber('');
        setManufacturer('');
        setCategory('video-switch');
        setRackUnits(1);
        setRackWidth('full');
        setRackDepthInches(6);
        setRackScrewCount(undefined);
        setPowerWatts(45);
        setPoeBudgetInput('');
        setHostname('');
        setIpAddress('');
        setLocation('');
        setNotes('');
        setInputs([
          {
            id: 'in-1',
            name: 'HDMI IN 1',
            direction: 'input',
            signalCategory: 'video',
            connectorType: 'HDMI',
          },
        ]);
        setOutputs([
          {
            id: 'out-1',
            name: 'HDMI OUT 1',
            direction: 'output',
            signalCategory: 'video',
            connectorType: 'HDMI',
          },
        ]);
      }
    }
  }, [isOpen, editingTemplate]);

  const movePort = (direction: 'input' | 'output', idx: number, delta: number) => {
    const list = direction === 'input' ? [...inputs] : [...outputs];
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    const temp = list[idx];
    list[idx] = list[targetIdx];
    list[targetIdx] = temp;
    if (direction === 'input') setInputs(list);
    else setOutputs(list);
  };

  const handleBatchAdd = (direction: 'input' | 'output', count: number) => {
    const workingList = direction === 'input' ? [...inputs] : [...outputs];
    for (let i = 0; i < count; i++) {
      workingList.push(getNextAutoIncrementPort(workingList, direction));
    }
    if (direction === 'input') setInputs(workingList);
    else setOutputs(workingList);
  };

  const flipPortSide = (fromSide: 'left' | 'right', idx: number) => {
    if (fromSide === 'left') {
      const target = inputs[idx];
      if (!target) return;
      setInputs(inputs.filter((_, i) => i !== idx));
      setOutputs([...outputs, target]);
    } else {
      const target = outputs[idx];
      if (!target) return;
      setOutputs(outputs.filter((_, i) => i !== idx));
      setInputs([...inputs, target]);
    }
  };

  const handleSave = () => {
    const primaryName = productName.trim() || modelNumber.trim();
    if (!primaryName || !manufacturer.trim()) return;

    const displayModel = modelNumber.trim() || productName.trim();
    const layout = getDeviceLayout({ inputs, outputs, width: 260 });
    const parsedPoeBudget = Number(poeBudgetInput);

    const newTemplate: DeviceTemplate = {
      id: editingTemplate ? editingTemplate.id : `custom-${Date.now()}`,
      model: displayModel,
      productName: productName.trim() || displayModel,
      modelNumber: modelNumber.trim() || displayModel,
      manufacturer: manufacturer.trim(),
      category,
      rackUnits,
      width: 260,
      height: layout.totalHeight,
      powerConsumptionWatts: powerWatts,
      poeBudgetWatts:
        category === 'network' && Number.isFinite(parsedPoeBudget) && parsedPoeBudget > 0
          ? parsedPoeBudget
          : undefined,
      hostname: hostname.trim() || undefined,
      ipAddress: ipAddress.trim() || undefined,
      location: location.trim() || undefined,
      rackWidth: rackUnits > 0 ? rackWidth : undefined,
      rackDepthInches: rackUnits > 0 ? rackDepthInches : undefined,
      rackScrewCount: rackUnits > 0 ? rackScrewCount : undefined,
      rackHorizontalPosition: editingTemplate ? editingTemplate.rackHorizontalPosition : 0,
      notes: notes.trim(),
      inputs,
      outputs,
    };

    onSaveTemplate(newTemplate);
    onClose();
  };

  const canSave = Boolean((productName.trim() || modelNumber.trim()) && manufacturer.trim());

  const duplicateMatches = useMemo(() => {
    const make = manufacturer.trim();
    const product = productName.trim();
    const part = modelNumber.trim();
    if (!make || (!product && !part)) return [];
    const preview: DeviceTemplate = {
      id: editingTemplate?.id || 'draft-preview',
      model: part || product,
      productName: product || undefined,
      modelNumber: part || undefined,
      manufacturer: make,
      category,
      width: 260,
      height: 100,
      inputs: [],
      outputs: [],
    };
    return findTemplateDuplicates(preview, standardTemplates, customTemplates, {
      excludeId: editingTemplate?.id,
    });
  }, [
    manufacturer,
    productName,
    modelNumber,
    category,
    editingTemplate?.id,
    standardTemplates,
    customTemplates,
  ]);

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title={
        editingTemplate
          ? `Edit Equipment Specification (v${editingTemplate.templateVersion || 1})`
          : 'Custom Equipment Builder'
      }
      subtitle="Define hardware specifications, network defaults, and auto-incrementing I/O port matrices"
      icon={<Cpu className="w-4 h-4" />}
      maxWidthClass="max-w-4xl"
      footer={
        <>
          <span className="text-xs text-muted font-mono tabular-nums">
            {inputs.length} Inputs · {outputs.length} Outputs
          </span>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" onPress={onClose}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              isDisabled={!canSave}
              onPress={handleSave}
              className="gap-1.5"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Save to Library</span>
            </Button>
          </div>
        </>
      }
    >
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Left Column: Product Identification & Hardware Specs */}
        <div className="space-y-3.5">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-muted">
            Product Identification &amp; Network
          </h4>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wider text-muted">
                Product Name *
              </Label>
              <Input
                type="text"
                fullWidth
                placeholder="e.g. Microflex Ceiling Array"
                value={productName}
                onChange={(e) => setProductName(e.target.value)}
                className="h-8 px-2.5 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wider text-muted">
                Model / Part Number *
              </Label>
              <Input
                type="text"
                fullWidth
                placeholder="e.g. MXA920-S, CORE-110F"
                value={modelNumber}
                onChange={(e) => setModelNumber(e.target.value)}
                className="h-8 px-2.5 text-xs font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wider text-muted">
                Manufacturer / Brand *
              </Label>
              <Input
                type="text"
                fullWidth
                placeholder="e.g. Shure, Extron, Q-SYS, Sony"
                value={manufacturer}
                onChange={(e) => setManufacturer(e.target.value)}
                className="h-8 px-2.5 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wider text-muted">
                Equipment Category
              </Label>
              <AppSelect
                ariaLabel="Equipment Category"
                value={category}
                onChange={(val) => setCategory(val as EquipmentCategory)}
                options={EQUIPMENT_CATEGORY_OPTIONS}
                size="sm"
              />
            </div>
          </div>

          {duplicateMatches.length > 0 && (
            <div className="flex items-start gap-2 text-[11px] text-amber-300 px-3 py-2 rounded-lg border border-amber-500/25 bg-amber-500/10">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>
                Possible duplicate of{' '}
                <strong className="font-semibold">
                  {duplicateMatches[0].template.productName ||
                    duplicateMatches[0].template.model}
                </strong>{' '}
                in the{' '}
                {duplicateMatches[0].source === 'custom' ? 'custom' : 'gear'} library
                {duplicateMatches[0].reason === 'part-number'
                  ? ' (same part number)'
                  : duplicateMatches[0].reason === 'model-name'
                  ? ' (same model name)'
                  : ' (same product name)'}
                . You can still save; use Shared device library to resolve duplicates.
              </span>
            </div>
          )}

          <Surface
            variant="secondary"
            className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-background/70 p-3 rounded-lg border border-border"
          >
            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wider text-muted flex items-center gap-1">
                <Globe className="w-3 h-3 text-sky-400" />
                <span>Hostname</span>
              </Label>
              <Input
                type="text"
                fullWidth
                placeholder="e.g. dsp-core-01.av.local"
                value={hostname}
                onChange={(e) => setHostname(e.target.value)}
                className="h-8 px-2.5 text-[11px] font-mono"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wider text-muted flex items-center gap-1">
                <Network className="w-3 h-3 text-emerald-400" />
                <span>IP Address</span>
              </Label>
              <Input
                type="text"
                fullWidth
                placeholder="e.g. 192.168.10.50"
                value={ipAddress}
                onChange={(e) => setIpAddress(e.target.value)}
                className="h-8 px-2.5 text-[11px] font-mono"
              />
            </div>
          </Surface>

          <div className="space-y-1">
            <Label className="text-[10px] uppercase tracking-wider text-muted flex items-center gap-1">
              <MapPin className="w-3 h-3 text-amber-400" />
              <span>Device Location / Mounting Position</span>
            </Label>
            <Input
              type="text"
              fullWidth
              placeholder="e.g. AV Rack 01 / U14, Table Box, Ceiling Grid"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className="h-8 px-2.5 text-[11px] font-mono"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wider text-muted">
                Form Factor (RU)
              </Label>
              <AppSelect
                ariaLabel="Form Factor RU"
                value={String(rackUnits)}
                onChange={(val) => setRackUnits(Number(val))}
                options={RU_OPTIONS}
                size="sm"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wider text-muted">
                Power Dissipation (W)
              </Label>
              <Input
                type="number"
                fullWidth
                value={String(powerWatts)}
                onChange={(e) => setPowerWatts(Number(e.target.value))}
                className="h-8 px-2.5 text-xs font-mono"
              />
            </div>
          </div>

          {category === 'network' && (
            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wider text-muted flex items-center gap-1">
                <Zap className="w-3 h-3 text-amber-400" />
                <span>PoE Budget (W)</span>
              </Label>
              <Input
                type="number"
                min={0}
                fullWidth
                aria-label="PoE Budget Watts"
                placeholder="e.g. 370 (leave blank if not a PoE source)"
                value={poeBudgetInput}
                onChange={(e) => setPoeBudgetInput(e.target.value)}
                className="h-8 px-2.5 text-xs font-mono"
              />
              <p className="text-[10px] text-muted">
                Total PoE power available to powered devices. Used by the PoE budget preflight check.
              </p>
            </div>
          )}

          {rackUnits > 0 && (
            <div className="grid grid-cols-3 gap-2.5">
              <div className="space-y-1">
                <Label className="text-[10px] uppercase tracking-wider text-muted">
                  Rack Width
                </Label>
                <AppSelect
                  ariaLabel="Rack Width Fraction"
                  value={rackWidth}
                  onChange={(val) => setRackWidth(val as RackWidthFraction)}
                  options={RACK_WIDTH_OPTIONS}
                  size="sm"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-[10px] uppercase tracking-wider text-muted">
                  Chassis Depth
                </Label>
                <AppSelect
                  ariaLabel="Chassis Depth Inches"
                  value={String(rackDepthInches)}
                  onChange={(val) => setRackDepthInches(Number(val))}
                  options={RACK_DEPTH_OPTIONS}
                  size="sm"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-[10px] uppercase tracking-wider text-muted">
                  #10-32 Screws
                </Label>
                <AppSelect
                  ariaLabel="Rack Mounting Screws 10-32"
                  value={rackScrewCount === undefined ? 'auto' : String(rackScrewCount)}
                  onChange={(val) =>
                    setRackScrewCount(val === 'auto' ? undefined : parseInt(val, 10))
                  }
                  options={RACK_SCREW_OPTIONS}
                  size="sm"
                />
              </div>
            </div>
          )}

          <div className="space-y-1">
            <Label className="text-[10px] uppercase tracking-wider text-muted">
              Description &amp; Notes
            </Label>
            <TextArea
              fullWidth
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Key capabilities, format compatibility, baud rates..."
              rows={2}
              className="p-2.5 text-xs"
            />
          </div>
        </div>

        {/* Right Column: Auto-Incrementing Port Configuration */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-muted">
              Port Matrix Configuration
            </h4>
            <Chip size="sm" variant="soft" className="text-[10px] font-mono h-5 px-2 tabular-nums">
              {inputs.length} In / {outputs.length} Out
            </Chip>
          </div>

          {/* Input Ports Card */}
          <Card variant="secondary" className="bg-background/70 p-3 rounded-xl border border-border space-y-2.5 shadow-none">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">Left Edge Ports (Inputs / I/O)</span>
              <div className="flex items-center gap-1.5">
                <Input
                  type="number"
                  min={1}
                  max={32}
                  value={String(inputBatchCount)}
                  onChange={(e) =>
                    setInputBatchCount(Math.max(1, Math.min(32, Number(e.target.value) || 1)))
                  }
                  className="w-12 h-7 px-1.5 text-xs text-center font-mono font-bold"
                />
                <Button
                  size="sm"
                  variant="primary"
                  onPress={() => handleBatchAdd('input', inputBatchCount)}
                  className="h-7 px-2 text-[11px] gap-1"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add</span>
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => {
                    const hasPower = inputs.some((p) => p.signalCategory === 'power');
                    if (!hasPower) {
                      setInputs([
                        ...inputs,
                        {
                          id: `in-pwr-${Date.now()}`,
                          name: 'AC PWR IN',
                          direction: 'input',
                          signalCategory: 'power',
                          connectorType: 'IEC-AC',
                          voltageOrLevel: 'line-ac',
                        },
                      ]);
                    }
                  }}
                  className="h-7 px-2 text-[10px] font-mono text-amber-300 bg-amber-950/50 border border-amber-700/50 gap-0.5"
                >
                  <Zap className="w-2.5 h-2.5 text-amber-400" />
                  <span>+AC</span>
                </Button>
              </div>
            </div>

            <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
              {inputs.map((port, idx) => {
                const pinKey = `in:${port.id}`;
                const isEuro = isEuroblockPort(port);
                const isPinOpen = expandedPinoutKey === pinKey;
                return (
                  <div
                    key={port.id}
                    className="p-1.5 bg-surface rounded-lg border border-border text-[11px] space-y-2"
                  >
                    <PortPreflightFields
                      port={port}
                      onPatch={(patch) => {
                        const updated = [...inputs];
                        updated[idx] = { ...updated[idx], ...patch };
                        setInputs(updated);
                      }}
                    />
                    <div className="flex items-center gap-1.5">
                      <Input
                        type="text"
                        value={port.name}
                        onChange={(e) => {
                          const updated = [...inputs];
                          updated[idx] = { ...updated[idx], name: e.target.value };
                          setInputs(updated);
                        }}
                        className="w-24 h-7 px-2 font-mono text-[10.5px]"
                      />

                      <div className="w-24 shrink-0">
                        <AppSelect
                          ariaLabel={`Input ${idx + 1} connector`}
                          value={port.connectorType}
                          onChange={(val) => {
                            const nextConn = val as ConnectorType;
                            const updated = [...inputs];
                            const nextCat: SignalCategory =
                              nextConn === 'USB-C' && port.signalCategory !== 'power' && port.signalCategory !== 'video'
                                ? 'usb'
                                : port.signalCategory;
                            const nextDir = isNaturallyBidirectionalConnector(nextConn, nextCat)
                              ? 'bidirectional'
                              : port.direction;
                            updated[idx] = {
                              ...updated[idx],
                              connectorType: nextConn,
                              signalCategory: nextCat,
                              direction: nextDir,
                            };
                            setInputs(updated);
                          }}
                          options={CONNECTOR_OPTIONS}
                          size="xs"
                        />
                      </div>

                      <div className="flex-1 min-w-0">
                        <AppSelect
                          ariaLabel={`Input ${idx + 1} signal category`}
                          value={port.signalCategory}
                          onChange={(val) => {
                            const nextCat = val as SignalCategory;
                            const updated = [...inputs];
                            updated[idx] = {
                              ...updated[idx],
                              signalCategory: nextCat,
                              direction:
                                nextCat === 'power'
                                  ? 'input'
                                  : isNaturallyBidirectionalConnector(port.connectorType, nextCat)
                                  ? 'bidirectional'
                                  : port.direction,
                            };
                            setInputs(updated);
                          }}
                          options={SIGNAL_CATEGORY_OPTIONS}
                          size="xs"
                        />
                      </div>

                      {isEuro && (
                        <button
                          type="button"
                          aria-label={`Configure ${port.name} pinout`}
                          onClick={() => setExpandedPinoutKey(isPinOpen ? null : pinKey)}
                          className={`h-7 px-1.5 rounded border font-mono text-[10px] font-semibold flex items-center gap-1 shrink-0 transition-colors cursor-pointer ${
                            isPinOpen
                              ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                              : 'bg-background border-border text-muted hover:text-sky-300 hover:border-sky-400/60'
                          }`}
                          title="Customize CS-X pin labels & wire colors"
                        >
                          <SlidersHorizontal className="w-2.5 h-2.5" />
                          <span>{getShortConnectorTag(port)}</span>
                        </button>
                      )}

                      <div className="flex items-center gap-0.5 shrink-0">
                        <Button
                          isIconOnly
                          size="sm"
                          variant="ghost"
                          isDisabled={idx === 0}
                          onPress={() => movePort('input', idx, -1)}
                          aria-label="Move input port up"
                          className="h-6 w-6 min-w-6 text-muted hover:text-sky-400"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </Button>
                        <Button
                          isIconOnly
                          size="sm"
                          variant="ghost"
                          isDisabled={idx === inputs.length - 1}
                          onPress={() => movePort('input', idx, 1)}
                          aria-label="Move input port down"
                          className="h-6 w-6 min-w-6 text-muted hover:text-sky-400"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </Button>
                        <Button
                          isIconOnly
                          size="sm"
                          variant="ghost"
                          onPress={() => setInputs(inputs.filter((_, i) => i !== idx))}
                          aria-label="Remove input port"
                          className="h-6 w-6 min-w-6 text-muted hover:text-rose-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </Button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/50">
                      <div
                        className="inline-flex rounded border border-border bg-background overflow-hidden"
                        role="group"
                        aria-label={`${port.name} direction`}
                      >
                        {(
                          [
                            { value: 'input', label: 'IN' },
                            { value: 'bidirectional', label: 'BI ↔' },
                            { value: 'output', label: 'OUT' },
                          ] as const
                        ).map((opt) => {
                          const active = port.direction === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              aria-label={`Set ${port.name} direction to ${opt.value}`}
                              aria-pressed={active}
                              onClick={() => {
                                const updated = [...inputs];
                                updated[idx] = { ...updated[idx], direction: opt.value };
                                setInputs(updated);
                              }}
                              className={`px-1.5 py-0.5 font-mono text-[9px] font-semibold transition-colors cursor-pointer ${
                                active
                                  ? opt.value === 'bidirectional'
                                    ? 'bg-cyan-500/25 text-cyan-300'
                                    : 'bg-sky-500/25 text-sky-300'
                                  : 'text-muted hover:text-foreground hover:bg-surface'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        disabled={port.signalCategory === 'power' && port.direction === 'input'}
                        aria-label={`Move ${port.name} to right edge`}
                        onClick={() => flipPortSide('left', idx)}
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border font-mono text-[9px] transition-colors ${
                          port.signalCategory === 'power' && port.direction === 'input'
                            ? 'border-border/40 text-muted/40 cursor-not-allowed'
                            : 'border-border bg-background text-muted hover:text-cyan-300 hover:border-cyan-400/60 cursor-pointer'
                        }`}
                      >
                        <ArrowLeftRight className="w-2.5 h-2.5" />
                        <span>Move Right</span>
                      </button>
                    </div>

                    {isEuro && isPinOpen && (
                      <EuroblockPinoutEditor
                        compact
                        port={port}
                        onChange={(updatedPort) => {
                          const updated = [...inputs];
                          updated[idx] = updatedPort;
                          setInputs(updated);
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </Card>

          {/* Output Ports Card */}
          <Card variant="secondary" className="bg-background/70 p-3 rounded-xl border border-border space-y-2.5 shadow-none">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">Right Edge Ports (Outputs / I/O)</span>
              <div className="flex items-center gap-1.5">
                <Input
                  type="number"
                  min={1}
                  max={32}
                  value={String(outputBatchCount)}
                  onChange={(e) =>
                    setOutputBatchCount(Math.max(1, Math.min(32, Number(e.target.value) || 1)))
                  }
                  className="w-12 h-7 px-1.5 text-xs text-center font-mono font-bold"
                />
                <Button
                  size="sm"
                  variant="primary"
                  onPress={() => handleBatchAdd('output', outputBatchCount)}
                  className="h-7 px-2 text-[11px] gap-1"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add</span>
                </Button>
              </div>
            </div>

            <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
              {outputs.map((port, idx) => {
                const pinKey = `out:${port.id}`;
                const isEuro = isEuroblockPort(port);
                const isPinOpen = expandedPinoutKey === pinKey;
                return (
                  <div
                    key={port.id}
                    className="p-1.5 bg-surface rounded-lg border border-border text-[11px] space-y-2"
                  >
                    <PortPreflightFields
                      port={port}
                      onPatch={(patch) => {
                        const updated = [...outputs];
                        updated[idx] = { ...updated[idx], ...patch };
                        setOutputs(updated);
                      }}
                    />
                    <div className="flex items-center gap-1.5">
                      <Input
                        type="text"
                        value={port.name}
                        onChange={(e) => {
                          const updated = [...outputs];
                          updated[idx] = { ...updated[idx], name: e.target.value };
                          setOutputs(updated);
                        }}
                        className="w-24 h-7 px-2 font-mono text-[10.5px]"
                      />

                      <div className="w-24 shrink-0">
                        <AppSelect
                          ariaLabel={`Output ${idx + 1} connector`}
                          value={port.connectorType}
                          onChange={(val) => {
                            const nextConn = val as ConnectorType;
                            const updated = [...outputs];
                            const nextCat: SignalCategory =
                              nextConn === 'USB-C' && port.signalCategory !== 'power' && port.signalCategory !== 'video'
                                ? 'usb'
                                : port.signalCategory;
                            const nextDir = isNaturallyBidirectionalConnector(nextConn, nextCat)
                              ? 'bidirectional'
                              : port.direction;
                            updated[idx] = {
                              ...updated[idx],
                              connectorType: nextConn,
                              signalCategory: nextCat,
                              direction: nextDir,
                            };
                            setOutputs(updated);
                          }}
                          options={CONNECTOR_OPTIONS}
                          size="xs"
                        />
                      </div>

                      <div className="flex-1 min-w-0">
                        <AppSelect
                          ariaLabel={`Output ${idx + 1} signal category`}
                          value={port.signalCategory}
                          onChange={(val) => {
                            const nextCat = val as SignalCategory;
                            const updated = [...outputs];
                            updated[idx] = {
                              ...updated[idx],
                              signalCategory: nextCat,
                              direction:
                                nextCat === 'power'
                                  ? 'output'
                                  : isNaturallyBidirectionalConnector(port.connectorType, nextCat)
                                  ? 'bidirectional'
                                  : port.direction,
                            };
                            setOutputs(updated);
                          }}
                          options={SIGNAL_CATEGORY_OPTIONS}
                          size="xs"
                        />
                      </div>

                      {isEuro && (
                        <button
                          type="button"
                          aria-label={`Configure ${port.name} pinout`}
                          onClick={() => setExpandedPinoutKey(isPinOpen ? null : pinKey)}
                          className={`h-7 px-1.5 rounded border font-mono text-[10px] font-semibold flex items-center gap-1 shrink-0 transition-colors cursor-pointer ${
                            isPinOpen
                              ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                              : 'bg-background border-border text-muted hover:text-sky-300 hover:border-sky-400/60'
                          }`}
                          title="Customize CS-X pin labels & wire colors"
                        >
                          <SlidersHorizontal className="w-2.5 h-2.5" />
                          <span>{getShortConnectorTag(port)}</span>
                        </button>
                      )}

                      <div className="flex items-center gap-0.5 shrink-0">
                        <Button
                          isIconOnly
                          size="sm"
                          variant="ghost"
                          isDisabled={idx === 0}
                          onPress={() => movePort('output', idx, -1)}
                          aria-label="Move output port up"
                          className="h-6 w-6 min-w-6 text-muted hover:text-sky-400"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </Button>
                        <Button
                          isIconOnly
                          size="sm"
                          variant="ghost"
                          isDisabled={idx === outputs.length - 1}
                          onPress={() => movePort('output', idx, 1)}
                          aria-label="Move output port down"
                          className="h-6 w-6 min-w-6 text-muted hover:text-sky-400"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </Button>
                        <Button
                          isIconOnly
                          size="sm"
                          variant="ghost"
                          onPress={() => setOutputs(outputs.filter((_, i) => i !== idx))}
                          aria-label="Remove output port"
                          className="h-6 w-6 min-w-6 text-muted hover:text-rose-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </Button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/50">
                      <div
                        className="inline-flex rounded border border-border bg-background overflow-hidden"
                        role="group"
                        aria-label={`${port.name} direction`}
                      >
                        {(
                          [
                            { value: 'input', label: 'IN' },
                            { value: 'bidirectional', label: 'BI ↔' },
                            { value: 'output', label: 'OUT' },
                          ] as const
                        ).map((opt) => {
                          const active = port.direction === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              aria-label={`Set ${port.name} direction to ${opt.value}`}
                              aria-pressed={active}
                              onClick={() => {
                                const updated = [...outputs];
                                updated[idx] = { ...updated[idx], direction: opt.value };
                                setOutputs(updated);
                              }}
                              className={`px-1.5 py-0.5 font-mono text-[9px] font-semibold transition-colors cursor-pointer ${
                                active
                                  ? opt.value === 'bidirectional'
                                    ? 'bg-cyan-500/25 text-cyan-300'
                                    : 'bg-sky-500/25 text-sky-300'
                                  : 'text-muted hover:text-foreground hover:bg-surface'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        aria-label={`Move ${port.name} to left edge`}
                        onClick={() => flipPortSide('right', idx)}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-border bg-background font-mono text-[9px] text-muted hover:text-cyan-300 hover:border-cyan-400/60 transition-colors cursor-pointer"
                      >
                        <ArrowLeftRight className="w-2.5 h-2.5" />
                        <span>Move Left</span>
                      </button>
                    </div>

                    {isEuro && isPinOpen && (
                      <EuroblockPinoutEditor
                        compact
                        port={port}
                        onChange={(updatedPort) => {
                          const updated = [...outputs];
                          updated[idx] = updatedPort;
                          setOutputs(updated);
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      </div>
    </AppModal>
  );
};
