import React, { useState } from 'react';
import {
  DeviceTemplate,
  EquipmentCategory,
  PortDefinition,
  SignalCategory,
  ConnectorType,
} from '../types/cad';
import { X, Plus, Trash2, Cpu, Check, Layers, Network, Globe, MapPin, Zap, ArrowUp, ArrowDown } from 'lucide-react';
import { getSignalColor } from './DeviceNode';
import { getDeviceLayout } from '../utils/cadLayout';

interface CustomDeviceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveTemplate: (template: DeviceTemplate) => void;
  editingTemplate: DeviceTemplate | null;
}

const CONNECTOR_TYPES: ConnectorType[] = [
  'HDMI',
  'SDI',
  'DisplayPort',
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
];

const SIGNAL_CATEGORIES: { id: SignalCategory; label: string }[] = [
  { id: 'video', label: 'Video (HDMI/SDI)' },
  { id: 'dante', label: 'Dante / AES67' },
  { id: 'audio-line', label: 'Analog Line Audio' },
  { id: 'audio-mic', label: 'Microphone Level' },
  { id: 'audio-speaker', label: 'Speaker High-Level' },
  { id: 'network', label: 'Network / PoE' },
  { id: 'control', label: 'Control (RS232/Relay)' },
  { id: 'usb', label: 'USB Data' },
  { id: 'power', label: 'AC/DC Power' },
];

/**
 * Automatically calculates the next port name by incrementing trailing numbers.
 * e.g. "HDMI IN 1" -> "HDMI IN 2", "MIC 4" -> "MIC 5", "CH 08" -> "CH 09"
 */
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

export const CustomDeviceModal: React.FC<CustomDeviceModalProps> = ({
  isOpen,
  onClose,
  onSaveTemplate,
  editingTemplate,
}) => {
  if (!isOpen) return null;

  const [productName, setProductName] = useState('');
  const [modelNumber, setModelNumber] = useState('');
  const [manufacturer, setManufacturer] = useState('');
  const [category, setCategory] = useState<EquipmentCategory>('video-switch');
  const [rackUnits, setRackUnits] = useState<number>(1);
  const [powerWatts, setPowerWatts] = useState<number>(45);
  const [hostname, setHostname] = useState('');
  const [ipAddress, setIpAddress] = useState('');
  const [location, setLocation] = useState('');
  const [notes, setNotes] = useState('');

  const [inputs, setInputs] = useState<PortDefinition[]>([]);
  const [outputs, setOutputs] = useState<PortDefinition[]>([]);

  // Effect to populate form when editing, or set defaults when creating
  React.useEffect(() => {
    if (isOpen) {
      if (editingTemplate) {
        setProductName(editingTemplate.productName || '');
        setModelNumber(editingTemplate.model || editingTemplate.modelNumber || '');
        setManufacturer(editingTemplate.manufacturer || '');
        setCategory(editingTemplate.category || 'video-switch');
        setRackUnits(editingTemplate.rackUnits || 0);
        setPowerWatts(editingTemplate.powerConsumptionWatts || 0);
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
        setPowerWatts(45);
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

  const [inputBatchCount, setInputBatchCount] = useState<number>(1);
  const [outputBatchCount, setOutputBatchCount] = useState<number>(1);

  // Move ports up/down to support re-arranging
  const movePort = (direction: 'input' | 'output', idx: number, delta: number) => {
    const list = direction === 'input' ? [...inputs] : [...outputs];
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= list.length) return;

    // Swap elements
    const temp = list[idx];
    list[idx] = list[targetIdx];
    list[targetIdx] = temp;

    if (direction === 'input') {
      setInputs(list);
    } else {
      setOutputs(list);
    }
  };

  // Auto-increment single port
  const handleAddInput = () => {
    const newPort = getNextAutoIncrementPort(inputs, 'input');
    setInputs([...inputs, newPort]);
  };

  const handleAddOutput = () => {
    const newPort = getNextAutoIncrementPort(outputs, 'output');
    setOutputs([...outputs, newPort]);
  };

  // Batch generator helper
  const handleBatchAdd = (direction: 'input' | 'output', count: number) => {
    const currentList = direction === 'input' ? [...inputs] : [...outputs];
    let workingList = [...currentList];

    for (let i = 0; i < count; i++) {
      const nextPort = getNextAutoIncrementPort(workingList, direction);
      workingList.push(nextPort);
    }

    if (direction === 'input') {
      setInputs(workingList);
    } else {
      setOutputs(workingList);
    }
  };

  const handleSave = () => {
    const primaryName = productName.trim() || modelNumber.trim();
    if (!primaryName || !manufacturer.trim()) return;

    const displayModel = modelNumber.trim() || productName.trim();
    const layout = getDeviceLayout({ inputs, outputs, width: 260 });
    const totalHeight = layout.totalHeight;

    const newTemplate: DeviceTemplate = {
      id: editingTemplate ? editingTemplate.id : `custom-${Date.now()}`,
      model: displayModel,
      productName: productName.trim() || displayModel,
      modelNumber: modelNumber.trim() || displayModel,
      manufacturer: manufacturer.trim(),
      category,
      rackUnits,
      width: 260,
      height: totalHeight,
      powerConsumptionWatts: powerWatts,
      hostname: hostname.trim() || undefined,
      ipAddress: ipAddress.trim() || undefined,
      location: location.trim() || undefined,
      rackWidth: editingTemplate ? editingTemplate.rackWidth : undefined,
      rackHorizontalPosition: editingTemplate ? editingTemplate.rackHorizontalPosition : undefined,
      notes: notes.trim(),
      inputs,
      outputs,
    };

    onSaveTemplate(newTemplate);
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center z-50 p-4 select-none">
      <div className="bg-slate-900 border border-slate-800 rounded-lg max-w-4xl w-full max-h-[92vh] flex flex-col shadow-2xl text-slate-200">
        {/* Header */}
        <div className="px-5 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Custom Equipment Builder
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-200 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Left Column: Product Identification & Hardware Specs */}
          <div className="space-y-3.5">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Product Identification &amp; Network
            </h4>

            {/* Product Name & Model Number */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[10.5px] text-slate-400 block mb-1">
                  PRODUCT NAME *
                </label>
                <input
                  type="text"
                  placeholder="e.g. Microflex Ceiling Array"
                  value={productName}
                  onChange={(e) => setProductName(e.target.value)}
                  className="w-full bg-slate-950 text-slate-200 text-xs px-3 py-1.5 rounded border border-slate-800 focus:border-sky-500"
                />
              </div>

              <div>
                <label className="text-[10.5px] text-slate-400 block mb-1">
                  MODEL / PART NUMBER *
                </label>
                <input
                  type="text"
                  placeholder="e.g. MXA920-S, CORE-110F"
                  value={modelNumber}
                  onChange={(e) => setModelNumber(e.target.value)}
                  className="w-full bg-slate-950 text-slate-200 text-xs px-3 py-1.5 rounded border border-slate-800 focus:border-sky-500 font-mono"
                />
              </div>
            </div>

            {/* Manufacturer & Category */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[10.5px] text-slate-400 block mb-1">
                  MANUFACTURER / BRAND *
                </label>
                <input
                  type="text"
                  placeholder="e.g. Shure, Extron, Q-SYS, Sony"
                  value={manufacturer}
                  onChange={(e) => setManufacturer(e.target.value)}
                  className="w-full bg-slate-950 text-slate-200 text-xs px-3 py-1.5 rounded border border-slate-800 focus:border-sky-500"
                />
              </div>

              <div>
                <label className="text-[10.5px] text-slate-400 block mb-1">
                  EQUIPMENT CATEGORY
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as EquipmentCategory)}
                  className="w-full bg-slate-950 text-slate-200 text-xs px-2.5 py-1.5 rounded border border-slate-800"
                >
                  <option value="video-switch">Video Switcher / Matrix</option>
                  <option value="video-source">Video Source / Camera</option>
                  <option value="dsp">Audio DSP / Mixer</option>
                  <option value="audio-source">Microphone / Audio Source</option>
                  <option value="amplifier">Power Amplifier</option>
                  <option value="speaker">Loudspeaker</option>
                  <option value="display">Display / Projector</option>
                  <option value="network">Network Switch / IT</option>
                  <option value="control">Control Automation</option>
                  <option value="power">Power Distribution</option>
                  <option value="conferencing">Conferencing Codec</option>
                </select>
              </div>
            </div>

            {/* Hostname & IP Address */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-950/60 p-2.5 rounded border border-slate-850">
              <div>
                <label className="text-[10px] text-slate-400 flex items-center gap-1 mb-1">
                  <Globe className="w-3 h-3 text-sky-400" />
                  <span>HOSTNAME (OPTIONAL)</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. dsp-core-01.av.local"
                  value={hostname}
                  onChange={(e) => setHostname(e.target.value)}
                  className="w-full bg-slate-900 text-slate-200 text-xs px-2.5 py-1.5 rounded border border-slate-800 font-mono text-[11px]"
                />
              </div>

              <div>
                <label className="text-[10px] text-slate-400 flex items-center gap-1 mb-1">
                  <Network className="w-3 h-3 text-emerald-400" />
                  <span>IP ADDRESS (OPTIONAL)</span>
                </label>
                <input
                  type="text"
                  placeholder="e.g. 192.168.10.50"
                  value={ipAddress}
                  onChange={(e) => setIpAddress(e.target.value)}
                  className="w-full bg-slate-900 text-slate-200 text-xs px-2.5 py-1.5 rounded border border-slate-800 font-mono text-[11px]"
                />
              </div>
            </div>

            {/* Device Location / Mounting Position */}
            <div>
              <label className="text-[10px] text-slate-400 flex items-center gap-1 mb-1">
                <MapPin className="w-3 h-3 text-amber-400" />
                <span>DEVICE LOCATION / MOUNTING POSITION</span>
              </label>
              <input
                type="text"
                placeholder="e.g. AV Rack 01 / U14, Table Box, Ceiling Grid, Wall Plate"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full bg-slate-950 text-slate-200 text-xs px-2.5 py-1.5 rounded border border-slate-800 font-mono text-[11px]"
              />
            </div>

            {/* Form Factor & Power */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[10.5px] text-slate-400 block mb-1">
                  FORM FACTOR (RU)
                </label>
                <select
                  value={rackUnits}
                  onChange={(e) => setRackUnits(Number(e.target.value))}
                  className="w-full bg-slate-950 text-slate-200 text-xs px-2.5 py-1.5 rounded border border-slate-800"
                >
                  <option value={0}>Surface / Wall Mounted (0 RU)</option>
                  <option value={1}>1 RU (1.75")</option>
                  <option value={2}>2 RU (3.5")</option>
                  <option value={3}>3 RU (5.25")</option>
                  <option value={4}>4 RU (7.0")</option>
                </select>
              </div>

              <div>
                <label className="text-[10.5px] text-slate-400 block mb-1">
                  POWER DISSIPATION (WATTS)
                </label>
                <input
                  type="number"
                  value={powerWatts}
                  onChange={(e) => setPowerWatts(Number(e.target.value))}
                  className="w-full bg-slate-950 text-slate-200 text-xs px-3 py-1.5 rounded border border-slate-800"
                />
              </div>
            </div>

            <div>
              <label className="text-[10.5px] text-slate-400 block mb-1">
                DESCRIPTION &amp; NOTES
              </label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Key capabilities, format compatibility, baud rates..."
                rows={2}
                className="w-full bg-slate-950 text-slate-200 text-xs p-2 rounded border border-slate-800"
              />
            </div>
          </div>

          {/* Right Column: Auto-Incrementing Port Configuration */}
          <div className="space-y-4">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center justify-between">
              <span>Port Matrix Configuration</span>
              <span className="text-[11px] font-mono text-slate-500">
                {inputs.length} In / {outputs.length} Out
              </span>
            </h4>

            {/* Inputs List with Auto-Increment Controls */}
            <div className="bg-slate-950/70 p-3 rounded border border-slate-800/80 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-300">Input Ports</span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min="1"
                    max="32"
                    value={inputBatchCount}
                    onChange={(e) => setInputBatchCount(Math.max(1, Math.min(32, Number(e.target.value) || 1)))}
                    className="w-11 bg-slate-900 text-slate-200 text-xs px-1.5 py-0.5 rounded border border-slate-800 text-center font-mono font-bold"
                  />
                  <button
                    type="button"
                    onClick={() => handleBatchAdd('input', inputBatchCount)}
                    className="px-2 py-0.5 bg-sky-600 hover:bg-sky-500 text-white text-[10.5px] rounded flex items-center gap-1 font-medium shadow-xs"
                    title={`Add ${inputBatchCount} Auto-Incremented Input Ports`}
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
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
                    className="px-1.5 py-0.5 bg-amber-950/80 hover:bg-amber-900 text-amber-300 border border-amber-800/60 text-[10px] rounded flex items-center gap-0.5 font-mono"
                    title="Add Lower-Left Corner AC Power Inlet"
                  >
                    <Zap className="w-2.5 h-2.5 text-amber-400" />
                    <span>+AC Pwr</span>
                  </button>
                </div>
              </div>

              <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                {inputs.map((port, idx) => (
                  <div
                    key={port.id}
                    className="flex items-center gap-1.5 p-1.5 bg-slate-900 rounded border border-slate-800 text-[11px]"
                  >
                    <input
                      type="text"
                      value={port.name}
                      onChange={(e) => {
                        const updated = [...inputs];
                        updated[idx].name = e.target.value;
                        setInputs(updated);
                      }}
                      className="w-24 bg-slate-950 text-slate-200 px-1.5 py-0.5 rounded border border-slate-800 font-mono text-[10.5px]"
                    />

                    <select
                      value={port.connectorType}
                      onChange={(e) => {
                        const updated = [...inputs];
                        updated[idx].connectorType = e.target.value as ConnectorType;
                        setInputs(updated);
                      }}
                      className="bg-slate-950 text-slate-300 px-1.5 py-0.5 rounded border border-slate-800 text-[10.5px]"
                    >
                      {CONNECTOR_TYPES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>

                    <select
                      value={port.signalCategory}
                      onChange={(e) => {
                        const updated = [...inputs];
                        updated[idx].signalCategory = e.target.value as SignalCategory;
                        setInputs(updated);
                      }}
                      className="bg-slate-950 text-slate-300 px-1.5 py-0.5 rounded border border-slate-800 flex-1 text-[10.5px]"
                    >
                      {SIGNAL_CATEGORIES.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => movePort('input', idx, -1)}
                        disabled={idx === 0}
                        className="p-0.5 text-slate-500 hover:text-sky-400 disabled:opacity-20 transition-opacity"
                        title="Move Up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => movePort('input', idx, 1)}
                        disabled={idx === inputs.length - 1}
                        className="p-0.5 text-slate-500 hover:text-sky-400 disabled:opacity-20 transition-opacity"
                        title="Move Down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setInputs(inputs.filter((_, i) => i !== idx))}
                        className="text-slate-500 hover:text-rose-400 p-0.5"
                        title="Remove Port"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Outputs List with Auto-Increment Controls */}
            <div className="bg-slate-950/70 p-3 rounded border border-slate-800/80 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-300">Output Ports</span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min="1"
                    max="32"
                    value={outputBatchCount}
                    onChange={(e) => setOutputBatchCount(Math.max(1, Math.min(32, Number(e.target.value) || 1)))}
                    className="w-11 bg-slate-900 text-slate-200 text-xs px-1.5 py-0.5 rounded border border-slate-800 text-center font-mono font-bold"
                  />
                  <button
                    type="button"
                    onClick={() => handleBatchAdd('output', outputBatchCount)}
                    className="px-2 py-0.5 bg-sky-600 hover:bg-sky-500 text-white text-[10.5px] rounded flex items-center gap-1 font-medium shadow-xs"
                    title={`Add ${outputBatchCount} Auto-Incremented Output Ports`}
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add</span>
                  </button>
                </div>
              </div>

              <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                {outputs.map((port, idx) => (
                  <div
                    key={port.id}
                    className="flex items-center gap-1.5 p-1.5 bg-slate-900 rounded border border-slate-800 text-[11px]"
                  >
                    <input
                      type="text"
                      value={port.name}
                      onChange={(e) => {
                        const updated = [...outputs];
                        updated[idx].name = e.target.value;
                        setOutputs(updated);
                      }}
                      className="w-24 bg-slate-950 text-slate-200 px-1.5 py-0.5 rounded border border-slate-800 font-mono text-[10.5px]"
                    />

                    <select
                      value={port.connectorType}
                      onChange={(e) => {
                        const updated = [...outputs];
                        updated[idx].connectorType = e.target.value as ConnectorType;
                        setOutputs(updated);
                      }}
                      className="bg-slate-950 text-slate-300 px-1.5 py-0.5 rounded border border-slate-800 text-[10.5px]"
                    >
                      {CONNECTOR_TYPES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>

                    <select
                      value={port.signalCategory}
                      onChange={(e) => {
                        const updated = [...outputs];
                        updated[idx].signalCategory = e.target.value as SignalCategory;
                        setOutputs(updated);
                      }}
                      className="bg-slate-950 text-slate-300 px-1.5 py-0.5 rounded border border-slate-800 flex-1 text-[10.5px]"
                    >
                      {SIGNAL_CATEGORIES.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => movePort('output', idx, -1)}
                        disabled={idx === 0}
                        className="p-0.5 text-slate-500 hover:text-sky-400 disabled:opacity-20 transition-opacity"
                        title="Move Up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => movePort('output', idx, 1)}
                        disabled={idx === outputs.length - 1}
                        className="p-0.5 text-slate-500 hover:text-sky-400 disabled:opacity-20 transition-opacity"
                        title="Move Down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setOutputs(outputs.filter((_, i) => i !== idx))}
                        className="text-slate-500 hover:text-rose-400 p-0.5"
                        title="Remove Port"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-800 flex items-center justify-end gap-3 bg-slate-950/60">
          <button
            onClick={onClose}
            className="px-4 py-1.5 text-xs text-slate-400 hover:text-slate-200"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            disabled={(!productName.trim() && !modelNumber.trim()) || !manufacturer.trim()}
            className="px-4 py-1.5 bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white rounded text-xs font-medium flex items-center gap-1.5"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Save to Library</span>
          </button>
        </div>
      </div>
    </div>
  );
};
