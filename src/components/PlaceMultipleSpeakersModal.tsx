import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  GitBranch,
  Layers,
  Minus,
  Plus,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { Button } from '@heroui/react';
import {
  CableConnection,
  DeviceTemplate,
  EuroblockDisplayMode,
  LocationGroup,
  PlacedDevice,
  SignalCategory,
} from '../types/cad';
import { AppCheckbox, AppModal, AppSelect, SelectOption } from './ui/HeroHelpers';
import {
  buildSpeakerBatchPlacement,
  computeBalancedGrid,
  computeChannelLoadPreview,
  formatSpeakerTag,
  getCompatibleAmplifiers,
  getTemplateAvailableTaps,
  resolveSpeakerPorts,
  SPEAKER_BATCH_MAX_COUNT,
  SPEAKER_BATCH_MIN_COUNT,
  SpeakerAmpFeedMode,
  SpeakerBatchConfig,
  SpeakerBatchLayoutMode,
  suggestStartingSpeakerNumber,
} from '../utils/speakerBatchPlacement';

export interface PlaceMultipleSpeakersModalProps {
  isOpen: boolean;
  template: DeviceTemplate | null;
  onClose: () => void;
  existingDevices: PlacedDevice[];
  existingCables: CableConnection[];
  locationGroups?: LocationGroup[];
  showLocationZones?: boolean;
  viewportAnchor: { x: number; y: number };
  activeColorStandard: Record<SignalCategory, string>;
  routingStyle: 'orthogonal' | 'curved' | 'direct';
  euroblockMode?: EuroblockDisplayMode;
  onConfirmPlacement: (config: SpeakerBatchConfig) => void;
}

const QUICK_COUNTS = [2, 4, 6, 8, 12, 16];
const MAX_PER_COL_OPTIONS = [2, 3, 4, 5, 6];

export const PlaceMultipleSpeakersModal: React.FC<PlaceMultipleSpeakersModalProps> = ({
  isOpen,
  template,
  onClose,
  existingDevices,
  existingCables,
  locationGroups = [],
  showLocationZones = false,
  viewportAnchor,
  activeColorStandard,
  routingStyle,
  euroblockMode = 'wired',
  onConfirmPlacement,
}) => {
  const compatibleAmps = useMemo(
    () => getCompatibleAmplifiers(existingDevices, existingCables),
    [existingDevices, existingCables]
  );

  const speakerPorts = useMemo(
    () => (template ? resolveSpeakerPorts(template) : { inputPort: null, loopOutPort: null, supportsDaisyChain: false }),
    [template]
  );

  const [count, setCount] = useState<number>(4);
  const [layoutMode, setLayoutMode] = useState<SpeakerBatchLayoutMode>('balanced-columns');
  const [maxPerColumn, setMaxPerColumn] = useState<number>(4);
  const [labelPrefix, setLabelPrefix] = useState<string>('SPK');
  const [startNumber, setStartNumber] = useState<number>(1);
  const [locationOverride, setLocationOverride] = useState<string>('');
  const [daisyChain, setDaisyChain] = useState<boolean>(true);
  const [wireToAmp, setWireToAmp] = useState<boolean>(false);
  const [ampDeviceId, setAmpDeviceId] = useState<string>('');
  const [ampPortId, setAmpPortId] = useState<string>('');
  const [ampFeedMode, setAmpFeedMode] = useState<SpeakerAmpFeedMode>('amp-direct');
  const [speakerTapWatts, setSpeakerTapWatts] = useState<number>(7.5);

  // Reset smart defaults whenever modal opens with a speaker template
  useEffect(() => {
    if (!isOpen || !template) return;

    const ports = resolveSpeakerPorts(template);
    const defaultPrefix = template.deviceTag
      ? template.deviceTag.replace(/[-_\s]?\d+$/, '') || 'SPK'
      : 'SPK';
    const nextStart = suggestStartingSpeakerNumber(existingDevices, defaultPrefix);

    setCount(4);
    setLayoutMode('balanced-columns');
    setMaxPerColumn(4);
    setLabelPrefix(defaultPrefix);
    setStartNumber(nextStart);
    setLocationOverride('');
    setDaisyChain(ports.supportsDaisyChain);

    if (compatibleAmps.length > 0 && ports.inputPort) {
      // Prefer an amplifier channel with no speakers yet, otherwise first channel
      let preferredAmp = compatibleAmps[0];
      let preferredChannel = compatibleAmps[0].channels[0];

      outer: for (const amp of compatibleAmps) {
        for (const ch of amp.channels) {
          if (ch.existingSpeakerCount === 0) {
            preferredAmp = amp;
            preferredChannel = ch;
            break outer;
          }
        }
      }

      setWireToAmp(true);
      setAmpDeviceId(preferredAmp.device.id);
      setAmpPortId(preferredChannel.port.id);
      setAmpFeedMode(preferredChannel.tailSpeaker ? 'tail-of-chain' : 'amp-direct');

      const taps = getTemplateAvailableTaps(template, preferredChannel.voltageMode);
      const defaultTap =
        template.speakerTapWatts && taps.includes(template.speakerTapWatts)
          ? template.speakerTapWatts
          : taps[taps.length - 1] || 7.5;
      setSpeakerTapWatts(defaultTap);
    } else {
      setWireToAmp(false);
      setAmpDeviceId('');
      setAmpPortId('');
      setAmpFeedMode('amp-direct');
      const taps = getTemplateAvailableTaps(template, template.speakerVoltageMode || '70v');
      const defaultTap =
        template.speakerTapWatts && taps.includes(template.speakerTapWatts)
          ? template.speakerTapWatts
          : taps[taps.length - 1] || 7.5;
      setSpeakerTapWatts(defaultTap);
    }
  }, [isOpen, template, compatibleAmps, existingDevices]);

  const selectedAmp = useMemo(
    () => compatibleAmps.find((a) => a.device.id === ampDeviceId) || compatibleAmps[0] || null,
    [compatibleAmps, ampDeviceId]
  );

  const selectedChannel = useMemo(() => {
    if (!selectedAmp) return null;
    return selectedAmp.channels.find((c) => c.port.id === ampPortId) || selectedAmp.channels[0] || null;
  }, [selectedAmp, ampPortId]);

  const activeVoltageMode: '70v' | '100v' =
    (wireToAmp && selectedChannel?.voltageMode) || template?.speakerVoltageMode || '70v';

  const availableTaps = useMemo(
    () => (template ? getTemplateAvailableTaps(template, activeVoltageMode) : [7.5]),
    [template, activeVoltageMode]
  );

  // Keep selected tap clamped to valid options if voltage mode switches
  useEffect(() => {
    if (availableTaps.length === 0) return;
    if (!availableTaps.some((t) => Math.abs(t - speakerTapWatts) < 0.05)) {
      const clamped =
        availableTaps.filter((t) => t <= speakerTapWatts).pop() ?? availableTaps[availableTaps.length - 1];
      setSpeakerTapWatts(clamped);
    }
  }, [availableTaps, speakerTapWatts]);

  const effectiveDaisyChain = daisyChain && speakerPorts.supportsDaisyChain;
  const effectiveWireToAmp = Boolean(wireToAmp && selectedChannel && speakerPorts.inputPort);

  const currentConfig: SpeakerBatchConfig = useMemo(
    () => ({
      count,
      layoutMode,
      maxPerColumn,
      labelPrefix,
      startNumber,
      locationOverride,
      daisyChain: effectiveDaisyChain,
      wireToAmp: effectiveWireToAmp,
      ampDeviceId: selectedAmp?.device.id || '',
      ampPortId: selectedChannel?.port.id || '',
      ampFeedMode,
      speakerTapWatts,
    }),
    [
      count,
      layoutMode,
      maxPerColumn,
      labelPrefix,
      startNumber,
      locationOverride,
      effectiveDaisyChain,
      effectiveWireToAmp,
      selectedAmp,
      selectedChannel,
      ampFeedMode,
      speakerTapWatts,
    ]
  );

  const grid = useMemo(
    () => computeBalancedGrid(count, layoutMode, maxPerColumn),
    [count, layoutMode, maxPerColumn]
  );

  const batchPreview = useMemo(() => {
    if (!template) return null;
    return buildSpeakerBatchPlacement({
      template,
      config: currentConfig,
      existingDevices,
      existingCables,
      locationGroups,
      showLocationZones,
      viewportAnchor,
      activeColorStandard,
      routingStyle,
      euroblockMode,
      idSeed: 0,
    });
  }, [
    template,
    currentConfig,
    existingDevices,
    existingCables,
    locationGroups,
    showLocationZones,
    viewportAnchor,
    activeColorStandard,
    routingStyle,
    euroblockMode,
  ]);

  const loadPreview = useMemo(() => {
    if (!effectiveWireToAmp || !selectedChannel) return null;
    return computeChannelLoadPreview(selectedChannel, count, speakerTapWatts, availableTaps);
  }, [effectiveWireToAmp, selectedChannel, count, speakerTapWatts, availableTaps]);

  const ampSelectOptions: SelectOption[] = useMemo(
    () =>
      compatibleAmps.map((a) => ({
        value: a.device.id,
        label: a.displayName,
        description: `${a.device.model} · ${a.channels.length} speaker output${a.channels.length > 1 ? 's' : ''}`,
      })),
    [compatibleAmps]
  );

  const channelSelectOptions: SelectOption[] = useMemo(() => {
    if (!selectedAmp) return [];
    return selectedAmp.channels.map((ch) => ({
      value: ch.port.id,
      label: `${ch.port.name} (${ch.ratedWatts}W)`,
      description:
        ch.existingSpeakerCount > 0
          ? `${ch.existingSpeakerCount} speaker${ch.existingSpeakerCount > 1 ? 's' : ''} connected (${ch.existingLoadWatts}W used)`
          : 'Unused channel · 0W used',
    }));
  }, [selectedAmp]);

  const tapSelectOptions: SelectOption[] = useMemo(
    () =>
      availableTaps.map((t) => ({
        value: String(t),
        label: `${t}W tap`,
        description: `${Math.round(t * count * 10) / 10}W for ${count} speakers`,
      })),
    [availableTaps, count]
  );

  if (!template) return null;

  const speakerColor = activeColorStandard['audio-speaker'] || '#F97316';
  const cableCount = batchPreview?.cables.length || 0;
  const firstTag = batchPreview?.cableTags[0];
  const lastTag = batchPreview?.cableTags[batchPreview.cableTags.length - 1];
  const firstSpeakerLabel = formatSpeakerTag(labelPrefix, startNumber) || 'Speaker 1';
  const lastSpeakerLabel =
    formatSpeakerTag(labelPrefix, startNumber + count - 1) || `Speaker ${count}`;

  const handleAmpChange = (newAmpId: string) => {
    setAmpDeviceId(newAmpId);
    const amp = compatibleAmps.find((a) => a.device.id === newAmpId);
    if (amp && amp.channels.length > 0) {
      const preferred = amp.channels.find((c) => c.existingSpeakerCount === 0) || amp.channels[0];
      setAmpPortId(preferred.port.id);
      setAmpFeedMode(preferred.tailSpeaker ? 'tail-of-chain' : 'amp-direct');
    }
  };

  const handleChannelChange = (newPortId: string) => {
    setAmpPortId(newPortId);
    const ch = selectedAmp?.channels.find((c) => c.port.id === newPortId);
    setAmpFeedMode(ch?.tailSpeaker ? 'tail-of-chain' : 'amp-direct');
  };

  const handlePrefixChange = (nextPrefix: string) => {
    setLabelPrefix(nextPrefix);
    setStartNumber(suggestStartingSpeakerNumber(existingDevices, nextPrefix));
  };

  const columnBreakdownText =
    grid.columns === 1
      ? `1 vertical column of ${count}`
      : `${grid.columns} columns (${grid.columnSizes.join(' + ')})`;

  const handleSubmit = () => {
    onConfirmPlacement(currentConfig);
    onClose();
  };

  // --- Miniature SVG Schematic Preview Geometry ---
  const showAmpNode = effectiveWireToAmp && Boolean(selectedChannel);
  const nodeW = 54;
  const nodeH = 22;
  const gapX = 22;
  const gapY = 14;
  const ampNodeW = 58;
  const ampGapX = 28;
  const padX = 16;
  const padY = 16;
  const speakersOriginX = padX + (showAmpNode ? ampNodeW + ampGapX : 0);
  const svgWidth = Math.max(
    260,
    speakersOriginX + grid.columns * nodeW + Math.max(0, grid.columns - 1) * gapX + padX
  );
  const svgHeight = Math.max(
    136,
    padY * 2 + grid.maxRows * nodeH + Math.max(0, grid.maxRows - 1) * gapY
  );
  const ampCenterY = padY + nodeH / 2;

  const cellCoords = grid.cells.map((cell) => ({
    ...cell,
    x: speakersOriginX + cell.col * (nodeW + gapX),
    y: padY + cell.row * (nodeH + gapY),
    label: formatSpeakerTag(labelPrefix, startNumber + cell.index) || `S${cell.index + 1}`,
  }));

  const loadBarFillPct = loadPreview ? Math.min(100, Math.max(2, loadPreview.loadPercentage)) : 0;
  const loadStatusMeta = loadPreview
    ? loadPreview.status === 'clip'
      ? {
          label: 'Exceeds Amp Rating',
          textClass: 'text-rose-400',
          barClass: 'bg-rose-500',
          icon: <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />,
        }
      : loadPreview.status === 'overload'
      ? {
          label: 'Over 80% Safe Limit',
          textClass: 'text-amber-400',
          barClass: 'bg-amber-500',
          icon: <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />,
        }
      : loadPreview.status === 'near-limit'
      ? {
          label: 'Near 80% Limit',
          textClass: 'text-amber-300',
          barClass: 'bg-amber-400',
          icon: <CheckCircle2 className="w-3.5 h-3.5 text-amber-300 shrink-0" />,
        }
      : {
          label: 'Safe Headroom',
          textClass: 'text-emerald-400',
          barClass: 'bg-emerald-500',
          icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />,
        }
    : null;

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title="Place Multiple Speakers"
      subtitle={`${template.productName || template.model} · ${template.manufacturer}`}
      icon={<Volume2 className="w-4 h-4 text-orange-400" />}
      maxWidthClass="max-w-4xl"
      bodyClassName="p-0"
      footer={
        <>
          <div className="text-[11px] text-muted flex items-center gap-2 min-w-0 truncate font-mono tabular-nums">
            <span>{columnBreakdownText}</span>
            <span aria-hidden="true">·</span>
            <span>
              {cableCount > 0
                ? `${cableCount} cable${cableCount > 1 ? 's' : ''} auto-wired`
                : 'No cables wired'}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              size="sm"
              variant="secondary"
              onPress={onClose}
              className="h-8 px-3.5 text-xs rounded-lg whitespace-nowrap"
            >
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              onPress={handleSubmit}
              className="h-8 px-4 text-xs font-semibold rounded-lg gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>
                {cableCount > 0 ? `Place & Wire ${count} Speakers` : `Place ${count} Speakers`}
              </span>
            </Button>
          </div>
        </>
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] divide-y lg:divide-y-0 lg:divide-x divide-separator">
        {/* Left Column: Placement & Wiring Controls */}
        <div className="p-5 space-y-5">
          {/* Section 1: Quantity & Tagging */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-foreground">Quantity & Labels</h3>
              <span className="text-[11px] text-muted font-mono tabular-nums">
                {firstSpeakerLabel} → {lastSpeakerLabel}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center bg-field-background border border-field-border rounded-lg overflow-hidden h-8">
                <button
                  type="button"
                  onClick={() => setCount((c) => Math.max(SPEAKER_BATCH_MIN_COUNT, c - 1))}
                  disabled={count <= SPEAKER_BATCH_MIN_COUNT}
                  aria-label="Decrease speaker count"
                  className="h-full w-8 flex items-center justify-center text-muted hover:text-foreground hover:bg-surface-secondary disabled:opacity-35 transition-colors cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <input
                  type="number"
                  min={SPEAKER_BATCH_MIN_COUNT}
                  max={SPEAKER_BATCH_MAX_COUNT}
                  value={count}
                  onChange={(e) => {
                    const parsed = parseInt(e.target.value, 10);
                    if (!Number.isNaN(parsed)) {
                      setCount(
                        Math.max(SPEAKER_BATCH_MIN_COUNT, Math.min(SPEAKER_BATCH_MAX_COUNT, parsed))
                      );
                    }
                  }}
                  aria-label="Number of speakers"
                  className="w-11 h-full bg-transparent text-center text-xs font-semibold font-mono tabular-nums text-foreground focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
                <button
                  type="button"
                  onClick={() => setCount((c) => Math.min(SPEAKER_BATCH_MAX_COUNT, c + 1))}
                  disabled={count >= SPEAKER_BATCH_MAX_COUNT}
                  aria-label="Increase speaker count"
                  className="h-full w-8 flex items-center justify-center text-muted hover:text-foreground hover:bg-surface-secondary disabled:opacity-35 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-1 p-0.5 bg-background border border-border rounded-lg">
                {QUICK_COUNTS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setCount(preset)}
                    className={`h-7 px-2.5 text-[11px] font-mono tabular-nums rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      count === preset
                        ? 'bg-accent/20 text-sky-300 font-semibold'
                        : 'text-muted hover:text-foreground'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-[1fr_76px_1.35fr] gap-2">
              <label className="space-y-1">
                <span className="text-[11px] text-muted block">Tag Prefix</span>
                <input
                  type="text"
                  value={labelPrefix}
                  onChange={(e) => handlePrefixChange(e.target.value)}
                  placeholder="SPK"
                  className="w-full h-8 px-2.5 text-xs font-mono bg-field-background border border-field-border rounded-lg text-foreground placeholder:text-field-placeholder focus:outline-none focus:border-accent"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-muted block">Start #</span>
                <input
                  type="number"
                  min={1}
                  max={999}
                  value={startNumber}
                  onChange={(e) => {
                    const parsed = parseInt(e.target.value, 10);
                    if (!Number.isNaN(parsed) && parsed >= 1) setStartNumber(parsed);
                  }}
                  className="w-full h-8 px-2 text-xs font-mono tabular-nums bg-field-background border border-field-border rounded-lg text-foreground focus:outline-none focus:border-accent"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-muted block">Location (Optional)</span>
                <input
                  type="text"
                  value={locationOverride}
                  onChange={(e) => setLocationOverride(e.target.value)}
                  placeholder={template.location || 'e.g. Lobby Ceiling'}
                  className="w-full h-8 px-2.5 text-xs bg-field-background border border-field-border rounded-lg text-foreground placeholder:text-field-placeholder focus:outline-none focus:border-accent"
                />
              </label>
            </div>
          </div>

          {/* Section 2: Canvas Arrangement */}
          <div className="pt-4 border-t border-separator space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-foreground">Canvas Arrangement</h3>
              <span className="text-[11px] text-muted font-mono tabular-nums">
                {columnBreakdownText}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1 p-1 bg-background border border-border rounded-lg">
              {(
                [
                  { id: 'balanced-columns', label: 'Balanced Columns' },
                  { id: 'single-column', label: 'Single Column' },
                  { id: 'single-row', label: 'Single Row' },
                ] as { id: SpeakerBatchLayoutMode; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLayoutMode(opt.id)}
                  className={`h-7 px-2 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    layoutMode === opt.id
                      ? 'bg-accent/20 text-sky-300'
                      : 'text-muted hover:text-foreground'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {layoutMode === 'balanced-columns' && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-[11px] text-muted">
                  Wrap into equal columns above
                </span>
                <div className="flex items-center gap-1 p-0.5 bg-background border border-border rounded-lg">
                  {MAX_PER_COL_OPTIONS.map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setMaxPerColumn(n)}
                      className={`h-6 px-2 text-[11px] font-mono tabular-nums rounded transition-colors cursor-pointer ${
                        maxPerColumn === n
                          ? 'bg-surface-secondary text-foreground font-semibold'
                          : 'text-muted hover:text-foreground'
                      }`}
                    >
                      {n}/col
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Section 3: Daisy-Chain & Amplifier Wiring */}
          <div className="pt-4 border-t border-separator space-y-3.5">
            <h3 className="text-xs font-semibold text-foreground">Auto-Wiring Options</h3>

            {speakerPorts.supportsDaisyChain ? (
              <AppCheckbox
                isSelected={daisyChain}
                onChange={setDaisyChain}
                label="Daisy-chain speakers together"
                description={`Connects ${speakerPorts.loopOutPort?.name} → ${speakerPorts.inputPort?.name} down each column.`}
              />
            ) : (
              <div className="text-[11px] text-muted bg-background/70 border border-border rounded-lg px-3 py-2">
                This speaker model has no loop-through output port, so speakers will not be daisy-chained.
              </div>
            )}

            {compatibleAmps.length > 0 && speakerPorts.inputPort ? (
              <div className="space-y-3">
                <AppCheckbox
                  isSelected={wireToAmp}
                  onChange={setWireToAmp}
                  label="Wire to an amplifier on this sheet"
                  description={
                    effectiveDaisyChain
                      ? 'Runs the speaker feed into the first speaker and places the batch beside the amp.'
                      : 'Wires each speaker directly to the selected amplifier output channel.'
                  }
                />

                {wireToAmp && selectedAmp && selectedChannel && (
                  <div className="pl-6 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <span className="text-[11px] text-muted block">Amplifier</span>
                        <AppSelect
                          ariaLabel="Target Amplifier"
                          value={selectedAmp.device.id}
                          onChange={handleAmpChange}
                          options={ampSelectOptions}
                          size="sm"
                        />
                      </div>
                      <div className="space-y-1">
                        <span className="text-[11px] text-muted block">Output Channel</span>
                        <AppSelect
                          ariaLabel="Amplifier Output Channel"
                          value={selectedChannel.port.id}
                          onChange={handleChannelChange}
                          options={channelSelectOptions}
                          size="sm"
                        />
                      </div>
                    </div>

                    {effectiveDaisyChain && selectedChannel.tailSpeaker && (
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-muted flex items-center gap-1.5">
                          <GitBranch className="w-3 h-3 text-sky-400" />
                          <span>Existing chain found</span>
                        </span>
                        <div className="flex items-center gap-1 p-0.5 bg-background border border-border rounded-lg">
                          <button
                            type="button"
                            onClick={() => setAmpFeedMode('tail-of-chain')}
                            className={`h-6 px-2 text-[11px] rounded transition-colors whitespace-nowrap cursor-pointer ${
                              ampFeedMode === 'tail-of-chain'
                                ? 'bg-accent/20 text-sky-300 font-medium'
                                : 'text-muted hover:text-foreground'
                            }`}
                          >
                            Continue from{' '}
                            {selectedChannel.tailSpeaker.device.deviceTag ||
                              selectedChannel.tailSpeaker.device.model}
                          </button>
                          <button
                            type="button"
                            onClick={() => setAmpFeedMode('amp-direct')}
                            className={`h-6 px-2 text-[11px] rounded transition-colors whitespace-nowrap cursor-pointer ${
                              ampFeedMode === 'amp-direct'
                                ? 'bg-accent/20 text-sky-300 font-medium'
                                : 'text-muted hover:text-foreground'
                            }`}
                          >
                            Branch from amp
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] gap-2.5 items-end">
                      <div className="space-y-1">
                        <span className="text-[11px] text-muted block">
                          Speaker Power Tap ({activeVoltageMode.toUpperCase()})
                        </span>
                        <AppSelect
                          ariaLabel="Speaker Wattage Tap"
                          value={String(speakerTapWatts)}
                          onChange={(val) => setSpeakerTapWatts(parseFloat(val))}
                          options={tapSelectOptions}
                          size="sm"
                        />
                      </div>
                      <p className="text-[11px] text-muted leading-snug pb-1">
                        Watts drawn per speaker. Staying under 80% of the amp channel rating keeps safe headroom.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="text-[11px] text-muted bg-background/70 border border-border rounded-lg px-3 py-2">
                No amplifiers placed on this sheet yet — speakers will be placed standalone and can be wired to an amp anytime.
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Live Schematic Preview & Plain-Language Power Summary */}
        <div className="p-5 bg-background/40 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Layers className="w-3.5 h-3.5 text-sky-400" />
                <span>Schematic Preview</span>
              </div>
              <span className="text-[11px] text-muted font-mono tabular-nums">
                {count} speakers
              </span>
            </div>

            {/* Miniature SVG Schematic Diagram */}
            <div className="bg-background border border-border rounded-lg p-3 overflow-auto">
              <svg
                viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                className="w-full h-auto max-h-[240px]"
                role="img"
                aria-label={`Preview of ${count} speakers in ${columnBreakdownText}`}
              >
                {/* Subtle CAD Grid Dots */}
                <defs>
                  <pattern
                    id="spk-preview-grid"
                    width="14"
                    height="14"
                    patternUnits="userSpaceOnUse"
                  >
                    <circle cx="1" cy="1" r="0.7" fill="currentColor" className="text-border" />
                  </pattern>
                </defs>
                <rect width={svgWidth} height={svgHeight} fill="url(#spk-preview-grid)" rx="4" />

                {/* Optional Amplifier Feed Node */}
                {showAmpNode && selectedChannel && (
                  <g>
                    <rect
                      x={padX}
                      y={padY}
                      width={ampNodeW}
                      height={nodeH + 10}
                      rx="4"
                      fill="#1e293b"
                      stroke="#38bdf8"
                      strokeWidth="1.2"
                    />
                    <text
                      x={padX + ampNodeW / 2}
                      y={padY + 13}
                      textAnchor="middle"
                      fontSize="7.5"
                      fontWeight="700"
                      fill="#e2e8f0"
                      fontFamily="monospace"
                    >
                      {ampFeedMode === 'tail-of-chain' && selectedChannel.tailSpeaker
                        ? (selectedChannel.tailSpeaker.device.deviceTag || 'CHAIN').slice(0, 8)
                        : (selectedAmp?.device.deviceTag || 'AMP').slice(0, 8)}
                    </text>
                    <text
                      x={padX + ampNodeW / 2}
                      y={padY + 24}
                      textAnchor="middle"
                      fontSize="6.5"
                      fill="#94a3b8"
                      fontFamily="monospace"
                    >
                      {ampFeedMode === 'tail-of-chain' && selectedChannel.tailSpeaker
                        ? 'LOOP THRU'
                        : `${selectedChannel.ratedWatts}W OUT`}
                    </text>

                    {/* Feed cable(s) from Amp / Tail to Speakers */}
                    {effectiveDaisyChain && cellCoords.length > 0 ? (
                      <line
                        x1={padX + ampNodeW}
                        y1={ampCenterY}
                        x2={cellCoords[0].x}
                        y2={cellCoords[0].y + nodeH / 2}
                        stroke={speakerColor}
                        strokeWidth="1.6"
                      />
                    ) : (
                      cellCoords.map((cell) => {
                        const midX = padX + ampNodeW + ampGapX * 0.45;
                        const cy = cell.y + nodeH / 2;
                        return (
                          <path
                            key={`feed-${cell.index}`}
                            d={`M ${padX + ampNodeW} ${ampCenterY} H ${midX} V ${cy} H ${cell.x}`}
                            fill="none"
                            stroke={speakerColor}
                            strokeWidth="1.2"
                            strokeOpacity="0.85"
                          />
                        );
                      })
                    )}
                  </g>
                )}

                {/* Daisy-Chain Jumpers between consecutive speakers */}
                {effectiveDaisyChain &&
                  cellCoords.slice(0, -1).map((from, i) => {
                    const to = cellCoords[i + 1];
                    const fromX = from.x + nodeW;
                    const fromY = from.y + nodeH / 2;
                    const toX = to.x;
                    const toY = to.y + nodeH / 2;

                    let pathD = '';
                    if (from.col === to.col) {
                      // Same column: exit right stub, drop between rows, return left to next input
                      const stubR = fromX + 7;
                      const midY = from.y + nodeH + gapY / 2;
                      const stubL = toX - 7;
                      pathD = `M ${fromX} ${fromY} H ${stubR} V ${midY} H ${stubL} V ${toY} H ${toX}`;
                    } else {
                      // Next column: clean orthogonal step across the corridor
                      const midX = fromX + gapX / 2;
                      pathD = `M ${fromX} ${fromY} H ${midX} V ${toY} H ${toX}`;
                    }

                    return (
                      <path
                        key={`chain-${from.index}-${to.index}`}
                        d={pathD}
                        fill="none"
                        stroke={speakerColor}
                        strokeWidth="1.4"
                      />
                    );
                  })}

                {/* Speaker Nodes */}
                {cellCoords.map((cell) => (
                  <g key={`spk-${cell.index}`}>
                    <rect
                      x={cell.x}
                      y={cell.y}
                      width={nodeW}
                      height={nodeH}
                      rx="3.5"
                      fill="#0f172a"
                      stroke="#475569"
                      strokeWidth="1"
                    />
                    {/* Input port dot (left) */}
                    <circle
                      cx={cell.x}
                      cy={cell.y + nodeH / 2}
                      r="2.2"
                      fill={speakerColor}
                    />
                    {/* Loop-thru port dot (right) */}
                    {speakerPorts.supportsDaisyChain && (
                      <circle
                        cx={cell.x + nodeW}
                        cy={cell.y + nodeH / 2}
                        r="2.2"
                        fill={effectiveDaisyChain ? speakerColor : '#64748b'}
                      />
                    )}
                    <text
                      x={cell.x + nodeW / 2}
                      y={cell.y + nodeH / 2 + 2.5}
                      textAnchor="middle"
                      fontSize="7.5"
                      fontWeight="600"
                      fill="#f1f5f9"
                      fontFamily="monospace"
                    >
                      {cell.label.slice(0, 8)}
                    </text>
                  </g>
                ))}
              </svg>
            </div>

            {/* Wiring & Cable Tag Readout */}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted font-mono tabular-nums">
              <span>{count} speakers</span>
              <span aria-hidden="true">·</span>
              <span>{cableCount} cables</span>
              {firstTag && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-foreground/90">
                    {firstTag === lastTag ? firstTag : `${firstTag} → ${lastTag}`}
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Plain-Language Amplifier Wattage Load Preview */}
          {loadPreview && loadStatusMeta ? (
            <div className="pt-4 border-t border-separator space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">
                  Amplifier Channel Load
                </span>
                <span className={`text-[11px] font-medium flex items-center gap-1 ${loadStatusMeta.textClass}`}>
                  {loadStatusMeta.icon}
                  <span>{loadStatusMeta.label}</span>
                </span>
              </div>

              {/* Load Progress Bar with 80% Safe Limit Marker */}
              <div className="space-y-1">
                <div className="relative h-2 bg-surface-secondary rounded-full overflow-hidden border border-border/70">
                  <div
                    className={`h-full transition-all duration-150 ${loadStatusMeta.barClass}`}
                    style={{ width: `${loadBarFillPct}%` }}
                  />
                  {/* 80% AVIXA safe ceiling tick */}
                  <div
                    className="absolute top-0 bottom-0 w-px bg-foreground/60"
                    style={{ left: '80%' }}
                    title="80% Recommended Safe Limit"
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                  <span className="text-foreground font-medium">
                    {loadPreview.combinedLoadWatts}W / {loadPreview.ratedWatts}W ({loadPreview.loadPercentage}%)
                  </span>
                  <span className="text-muted">80% max: {loadPreview.maxSafeWatts}W</span>
                </div>
              </div>

              {/* Plain-English Breakdown */}
              <div className="text-[11px] text-muted space-y-0.5 font-mono tabular-nums">
                {loadPreview.existingSpeakerCount > 0 ? (
                  <div>
                    Existing ({loadPreview.existingSpeakerCount} × avg) {loadPreview.existingLoadWatts}W + New ({loadPreview.newSpeakerCount} × {speakerTapWatts}W) = {loadPreview.combinedLoadWatts}W
                  </div>
                ) : (
                  <div>
                    {loadPreview.newSpeakerCount} speakers × {speakerTapWatts}W = {loadPreview.newBatchWatts}W
                  </div>
                )}
              </div>

              {/* 1-Click Auto-Fit Safe Tap Action when overloaded */}
              {(loadPreview.status === 'overload' || loadPreview.status === 'clip') && (
                <div className="pt-1 flex items-center justify-between gap-2">
                  {loadPreview.recommendedSafeTap !== null ? (
                    <>
                      <span className="text-[11px] text-amber-300 leading-snug">
                        Lower tap to {loadPreview.recommendedSafeTap}W to stay under 80%.
                      </span>
                      <Button
                        size="sm"
                        variant="secondary"
                        onPress={() => setSpeakerTapWatts(loadPreview.recommendedSafeTap!)}
                        className="h-7 px-2.5 text-[11px] font-medium rounded-md gap-1 text-sky-300 shrink-0 whitespace-nowrap"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>Auto-fit ({loadPreview.recommendedSafeTap}W)</span>
                      </Button>
                    </>
                  ) : (
                    <span className="text-[11px] text-rose-400 leading-snug">
                      Too many speakers for this channel even at the lowest tap — try splitting across a second amp channel.
                    </span>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="pt-4 border-t border-separator text-[11px] text-muted leading-relaxed">
              Newly placed speakers will be selected together on the canvas so you can drag the entire group into final position right away.
            </div>
          )}
        </div>
      </div>
    </AppModal>
  );
};
