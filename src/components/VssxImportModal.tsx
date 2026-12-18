import React, { useState, useMemo, useRef, useCallback } from 'react';
import {
  AlertTriangle,
  Check,
  FileUp,
  FolderArchive,
  Layers,
  Loader2,
  RotateCcw,
  Trash2,
  Zap,
} from 'lucide-react';
import { Button, Checkbox, Input, Label, SearchField } from '@heroui/react';
import {
  ConnectorType,
  DeviceTemplate,
  EquipmentCategory,
  PortDefinition,
  SignalCategory,
} from '../types/cad';
import {
  CONNECTOR_TAB_OUTSET,
  FOOTER_HEIGHT,
  HEADER_HEIGHT,
  calculateDeviceHeight,
  getDeviceLayout,
} from '../utils/cadLayout';
import { getCleanPortLabel, getShortConnectorTag } from '../utils/euroblock';
import { getSignalColor } from './DeviceNode';
import {
  ExistingDuplicateMatch,
  ParsedVssxDevice,
  VssxParseResult,
  findExistingTemplateDuplicate,
  parseVssxFiles,
} from '../utils/vssxParser';
import { AppModal, AppSelect } from './ui/HeroHelpers';

export type VssxDuplicatePolicy = 'replace' | 'keep-both' | 'skip';

interface VssxImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  customTemplates: DeviceTemplate[];
  standardTemplates: DeviceTemplate[];
  onImportTemplates: (templates: DeviceTemplate[], duplicatePolicy: VssxDuplicatePolicy) => void;
}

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

const CONNECTOR_OPTIONS: { value: ConnectorType; label: string }[] = (
  [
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
  ] as ConnectorType[]
).map((c) => ({ value: c, label: c }));

const SIGNAL_CATEGORY_OPTIONS: { value: SignalCategory; label: string }[] = [
  { value: 'video', label: 'Video' },
  { value: 'audio-line', label: 'Line Audio' },
  { value: 'audio-mic', label: 'Mic Level' },
  { value: 'audio-speaker', label: 'Speaker' },
  { value: 'dante', label: 'Dante / AES67' },
  { value: 'network', label: 'Network / PoE' },
  { value: 'control', label: 'Control' },
  { value: 'usb', label: 'USB Data' },
  { value: 'power', label: 'Power' },
];

const RU_OPTIONS = [
  { value: '0', label: 'Surface (0 RU)' },
  { value: '1', label: '1 RU' },
  { value: '2', label: '2 RU' },
  { value: '3', label: '3 RU' },
  { value: '4', label: '4 RU' },
];

/**
 * Crisp read-only SVG CAD schematic preview matching SchemAV's exact 20px grid layout,
 * signal-colored port stubs, external connector border tags, section dividers, and lower-left power inlet.
 */
const DeviceSchematicPreview: React.FC<{ template: DeviceTemplate }> = ({ template }) => {
  const layout = useMemo(
    () => getDeviceLayout(template, { euroblockMode: 'collapsed' }),
    [template]
  );

  const padX = CONNECTOR_TAB_OUTSET + 28;
  const padY = 16;
  const vbWidth = layout.deviceWidth + padX * 2;
  const vbHeight = layout.totalHeight + padY * 2;

  const primaryTag = template.deviceTag || template.model;
  const rawFunctionalTitle = template.deviceTag
    ? template.productName || template.model
    : template.productName || template.model;
  const functionalTitle = rawFunctionalTitle !== primaryTag ? rawFunctionalTitle : '';
  const modelMeta = [
    template.manufacturer,
    template.model && template.model !== primaryTag && template.model !== functionalTitle
      ? template.model
      : null,
    template.modelNumber && template.modelNumber !== template.model
      ? template.modelNumber
      : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="w-full h-full flex items-center justify-center bg-background rounded-lg border border-border overflow-auto p-3">
      <svg
        viewBox={`${-padX} ${-padY} ${vbWidth} ${vbHeight}`}
        className="w-full h-auto max-h-[340px]"
        role="img"
        aria-label={`Schematic preview for ${template.manufacturer} ${template.model}`}
      >
        {/* Subtle 20px CAD grid */}
        <defs>
          <pattern id="vssx-preview-grid" width="20" height="20" patternUnits="userSpaceOnUse">
            <path
              d="M 20 0 L 0 0 0 20"
              fill="none"
              stroke="#1e293b"
              strokeWidth="0.6"
              opacity="0.65"
            />
          </pattern>
        </defs>
        <rect
          x={-padX}
          y={-padY}
          width={vbWidth}
          height={vbHeight}
          fill="url(#vssx-preview-grid)"
        />

        {/* Device Chassis */}
        <rect
          x={0}
          y={0}
          width={layout.deviceWidth}
          height={layout.totalHeight}
          rx={6}
          fill="#0f172a"
          stroke="#38bdf8"
          strokeWidth={1.5}
        />

        {/* Header Band — exact 3-line schematic header matching DeviceNode */}
        <path
          d={`M 6 0 H ${layout.deviceWidth - 6} Q ${layout.deviceWidth} 0 ${layout.deviceWidth} 6 V ${HEADER_HEIGHT} H 0 V 6 Q 0 0 6 0 Z`}
          fill="#141e33"
        />
        <line
          x1={0}
          y1={HEADER_HEIGHT}
          x2={layout.deviceWidth}
          y2={HEADER_HEIGHT}
          stroke="#253349"
          strokeWidth={1}
        />

        {/* Row 1: Primary Tag (left) + Rack Units (right) */}
        <text
          x={10}
          y={17}
          fill="#f8fafc"
          fontSize="12"
          fontWeight="700"
          fontFamily="JetBrains Mono, monospace"
        >
          {primaryTag.length > 22 ? `${primaryTag.slice(0, 21)}…` : primaryTag}
        </text>
        {template.rackUnits ? (
          <text
            x={layout.deviceWidth - 10}
            y={16}
            textAnchor="end"
            fill="#94a3b8"
            fontSize="8.5"
            fontFamily="JetBrains Mono, monospace"
          >
            {template.rackUnits}RU
          </text>
        ) : null}

        {/* Row 2: Model / Functional Name */}
        {functionalTitle && (
          <text
            x={10}
            y={35}
            fill="#e2e8f0"
            fontSize="10"
            fontWeight="500"
            fontFamily="Plus Jakarta Sans, sans-serif"
          >
            {functionalTitle.length > 34 ? `${functionalTitle.slice(0, 33)}…` : functionalTitle}
          </text>
        )}

        {/* Row 3: Manufacturer · Part Number */}
        <text
          x={10}
          y={51}
          fill="#94a3b8"
          fontSize="8.5"
          fontFamily="JetBrains Mono, monospace"
        >
          {modelMeta.length > 38 ? `${modelMeta.slice(0, 37)}…` : modelMeta}
        </text>

        {/* Section Group Headers */}
        {layout.groupHeaders.map((gh, i) => (
          <g key={`${gh.side}-${gh.label}-${i}`}>
            <line
              x1={gh.side === 'left' ? 8 : layout.deviceWidth * 0.52}
              y1={gh.y - 7}
              x2={gh.side === 'left' ? layout.deviceWidth * 0.48 : layout.deviceWidth - 8}
              y2={gh.y - 7}
              stroke="#1e293b"
              strokeWidth={1}
            />
            <text
              x={gh.side === 'left' ? 10 : layout.deviceWidth - 10}
              y={gh.y + 3}
              textAnchor={gh.side === 'left' ? 'start' : 'end'}
              fill="#64748b"
              fontSize="7.5"
              fontWeight="600"
              fontFamily="JetBrains Mono, monospace"
            >
              {gh.label}
            </text>
          </g>
        ))}

        {/* Left Signal Inputs */}
        {layout.signalInputPositions.map((entry) => {
          const color = getSignalColor(entry.port.signalCategory);
          const tag = getShortConnectorTag(entry.port);
          const cleanName = getCleanPortLabel(entry.port);
          return (
            <g key={entry.port.id}>
              {/* External Connector Tag */}
              <rect
                x={-CONNECTOR_TAB_OUTSET}
                y={entry.y - 7}
                width={CONNECTOR_TAB_OUTSET}
                height={14}
                rx={2}
                fill="#0b1120"
                stroke={color}
                strokeWidth={1}
              />
              <text
                x={-CONNECTOR_TAB_OUTSET / 2}
                y={entry.y + 3}
                textAnchor="middle"
                fill="#e2e8f0"
                fontSize="7.5"
                fontFamily="JetBrains Mono, monospace"
              >
                {tag.slice(0, 6)}
              </text>
              {/* Connection Dot */}
              <circle cx={-CONNECTOR_TAB_OUTSET} cy={entry.y} r={2.5} fill={color} />
              {/* Internal Port Label */}
              <text
                x={10}
                y={entry.y + 3.5}
                fill="#e2e8f0"
                fontSize="9"
                fontFamily="JetBrains Mono, monospace"
              >
                {cleanName.length > 18 ? `${cleanName.slice(0, 17)}…` : cleanName}
              </text>
            </g>
          );
        })}

        {/* Lower-Left Standardized Power Inlet */}
        {layout.powerPortPosition && (
          <g>
            <rect
              x={-CONNECTOR_TAB_OUTSET}
              y={layout.powerPortPosition.y - 7}
              width={CONNECTOR_TAB_OUTSET}
              height={14}
              rx={2}
              fill="#1c1917"
              stroke="#f59e0b"
              strokeWidth={1}
            />
            <text
              x={-CONNECTOR_TAB_OUTSET / 2}
              y={layout.powerPortPosition.y + 3}
              textAnchor="middle"
              fill="#fbbf24"
              fontSize="7.5"
              fontFamily="JetBrains Mono, monospace"
            >
              {getShortConnectorTag(layout.powerPortPosition.port).slice(0, 6)}
            </text>
            <circle
              cx={-CONNECTOR_TAB_OUTSET}
              cy={layout.powerPortPosition.y}
              r={2.5}
              fill="#f59e0b"
            />
            <text
              x={10}
              y={layout.powerPortPosition.y + 3.5}
              fill="#fbbf24"
              fontSize="9"
              fontFamily="JetBrains Mono, monospace"
            >
              {getCleanPortLabel(layout.powerPortPosition.port)}
            </text>
          </g>
        )}

        {/* Right Edge Outputs / I/O */}
        {layout.outputPositions.map((entry) => {
          const color = getSignalColor(entry.port.signalCategory);
          const tag = getShortConnectorTag(entry.port);
          const cleanName = getCleanPortLabel(entry.port);
          return (
            <g key={entry.port.id}>
              <rect
                x={layout.deviceWidth}
                y={entry.y - 7}
                width={CONNECTOR_TAB_OUTSET}
                height={14}
                rx={2}
                fill="#0b1120"
                stroke={color}
                strokeWidth={1}
              />
              <text
                x={layout.deviceWidth + CONNECTOR_TAB_OUTSET / 2}
                y={entry.y + 3}
                textAnchor="middle"
                fill="#e2e8f0"
                fontSize="7.5"
                fontFamily="JetBrains Mono, monospace"
              >
                {tag.slice(0, 6)}
              </text>
              <circle
                cx={layout.deviceWidth + CONNECTOR_TAB_OUTSET}
                cy={entry.y}
                r={2.5}
                fill={color}
              />
              <text
                x={layout.deviceWidth - 10}
                y={entry.y + 3.5}
                textAnchor="end"
                fill="#e2e8f0"
                fontSize="9"
                fontFamily="JetBrains Mono, monospace"
              >
                {cleanName.length > 18 ? `${cleanName.slice(0, 17)}…` : cleanName}
              </text>
            </g>
          );
        })}

        {/* Footer Band */}
        <line
          x1={0}
          y1={layout.footerTop}
          x2={layout.deviceWidth}
          y2={layout.footerTop}
          stroke="#253349"
          strokeWidth={1}
        />
        <text
          x={12}
          y={layout.footerTop + FOOTER_HEIGHT - 6}
          fill="#64748b"
          fontSize="8.5"
          fontFamily="JetBrains Mono, monospace"
        >
          {template.inputs.length} IN · {template.outputs.length} OUT
        </text>
        {template.amplifierChannelWatts ? (
          <text
            x={layout.deviceWidth - 12}
            y={layout.footerTop + FOOTER_HEIGHT - 6}
            textAnchor="end"
            fill="#f59e0b"
            fontSize="8.5"
            fontFamily="JetBrains Mono, monospace"
          >
            {template.amplifierChannelWatts}W AMP
          </text>
        ) : null}
      </svg>
    </div>
  );
};

export const VssxImportModal: React.FC<VssxImportModalProps> = ({
  isOpen,
  onClose,
  customTemplates,
  standardTemplates,
  onImportTemplates,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [phase, setPhase] = useState<'upload' | 'parsing' | 'review' | 'error'>('upload');
  const [isDragging, setIsDragging] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [parseResult, setParseResult] = useState<VssxParseResult | null>(null);
  const [candidates, setCandidates] = useState<ParsedVssxDevice[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [activeId, setActiveId] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'new'>('all');
  const [duplicatePolicy, setDuplicatePolicy] = useState<VssxDuplicatePolicy>('replace');
  const [portSideTab, setPortSideTab] = useState<'inputs' | 'outputs'>('inputs');

  const resetModal = useCallback(() => {
    setPhase('upload');
    setErrorMessage(null);
    setParseResult(null);
    setCandidates([]);
    setSelectedIds(new Set());
    setActiveId(null);
    setSearchQuery('');
    setFilterMode('all');
    setPortSideTab('inputs');
  }, []);

  const handleClose = () => {
    resetModal();
    onClose();
  };

  const duplicateLookup = useMemo(() => {
    const map = new Map<string, ExistingDuplicateMatch | null>();
    for (const c of candidates) {
      map.set(
        c.parseId,
        findExistingTemplateDuplicate(c.template, customTemplates, standardTemplates)
      );
    }
    return map;
  }, [candidates, customTemplates, standardTemplates]);

  const customDuplicateCount = useMemo(() => {
    let count = 0;
    for (const c of candidates) {
      if (duplicateLookup.get(c.parseId)?.source === 'custom') count += 1;
    }
    return count;
  }, [candidates, duplicateLookup]);

  const handleProcessFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setPhase('parsing');
    setErrorMessage(null);

    try {
      const result = await parseVssxFiles(files, {
        mergeStereoPairs: true,
        standardizePowerToLeft: true,
      });

      if (result.devices.length === 0) {
        setErrorMessage(
          'No importable Visio device masters were found in the selected file(s).'
        );
        setPhase('error');
        return;
      }

      setParseResult(result);
      setCandidates(result.devices);
      setSelectedIds(
        new Set(result.devices.filter((d) => d.selectedByDefault).map((d) => d.parseId))
      );
      setActiveId(result.devices[0].parseId);
      setSearchQuery('');
      setFilterMode('all');
      setPhase('review');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to parse the selected Visio stencil file.'
      );
      setPhase('error');
    }
  };

  const filteredCandidates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return candidates.filter((item) => {
      if (filterMode === 'new' && duplicateLookup.get(item.parseId)) {
        return false;
      }
      if (!q) return true;
      const t = item.template;
      return (
        t.model.toLowerCase().includes(q) ||
        (t.modelNumber && t.modelNumber.toLowerCase().includes(q)) ||
        t.manufacturer.toLowerCase().includes(q) ||
        (t.productName && t.productName.toLowerCase().includes(q)) ||
        item.masterName.toLowerCase().includes(q)
      );
    });
  }, [candidates, searchQuery, filterMode, duplicateLookup]);

  const activeCandidate = useMemo(
    () => candidates.find((c) => c.parseId === activeId) || filteredCandidates[0] || null,
    [candidates, activeId, filteredCandidates]
  );

  const toggleSelected = (parseId: string, nextChecked?: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const shouldSelect = nextChecked !== undefined ? nextChecked : !next.has(parseId);
      if (shouldSelect) next.add(parseId);
      else next.delete(parseId);
      return next;
    });
  };

  const handleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const item of filteredCandidates) {
        if (item.template.inputs.length + item.template.outputs.length > 0) {
          next.add(item.parseId);
        }
      }
      return next;
    });
  };

  const handleClearVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const item of filteredCandidates) {
        next.delete(item.parseId);
      }
      return next;
    });
  };

  const updateActiveTemplate = (updater: (tpl: DeviceTemplate) => DeviceTemplate) => {
    if (!activeCandidate) return;
    const targetId = activeCandidate.parseId;
    setCandidates((prev) =>
      prev.map((item) => {
        if (item.parseId !== targetId) return item;
        const updated = updater(item.template);
        return {
          ...item,
          template: {
            ...updated,
            height: calculateDeviceHeight(updated),
          },
        };
      })
    );
  };

  const updatePort = (
    side: 'inputs' | 'outputs',
    portIdx: number,
    patch: Partial<PortDefinition>
  ) => {
    updateActiveTemplate((tpl) => {
      const list = [...tpl[side]];
      list[portIdx] = { ...list[portIdx], ...patch };
      return { ...tpl, [side]: list };
    });
  };

  const removePort = (side: 'inputs' | 'outputs', portIdx: number) => {
    updateActiveTemplate((tpl) => ({
      ...tpl,
      [side]: tpl[side].filter((_, i) => i !== portIdx),
    }));
  };

  const selectedCount = selectedIds.size;

  const handleCommitImport = () => {
    const templatesToSave = candidates
      .filter((c) => selectedIds.has(c.parseId))
      .map((c) => c.template);
    if (templatesToSave.length === 0) return;
    onImportTemplates(templatesToSave, duplicatePolicy);
    handleClose();
  };

  const activePorts = activeCandidate
    ? portSideTab === 'inputs'
      ? activeCandidate.template.inputs
      : activeCandidate.template.outputs
    : [];

  return (
    <AppModal
      isOpen={isOpen}
      onClose={handleClose}
      title="Import Visio Stencil (.vssx)"
      subtitle="Parse manufacturer Visio libraries into electrically accurate SchemAV devices"
      icon={<FolderArchive className="w-4 h-4" />}
      maxWidthClass={phase === 'review' ? 'max-w-6xl' : 'max-w-2xl'}
      dialogClassName={phase === 'review' ? 'h-[86vh] max-h-[86vh]' : 'max-h-[85vh]'}
      bodyClassName={phase === 'review' ? 'p-0 flex flex-col min-h-0 overflow-hidden' : 'p-5'}
      headerExtra={
        phase === 'review' ? (
          <Button
            size="sm"
            variant="ghost"
            onPress={resetModal}
            className="h-7 px-2.5 text-[11px] text-muted hover:text-foreground gap-1.5 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Load Another File</span>
          </Button>
        ) : undefined
      }
      footer={
        phase === 'review' ? (
          <>
            <div className="flex items-center gap-3 text-xs text-muted min-w-0">
              <span className="font-mono tabular-nums text-foreground">
                {selectedCount} of {candidates.length} selected
              </span>
              <span aria-hidden="true">·</span>
              <span className="truncate">Saves to Custom Library tab</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button size="sm" variant="ghost" onPress={handleClose}>
                Cancel
              </Button>
              <Button
                size="sm"
                variant="primary"
                isDisabled={selectedCount === 0}
                onPress={handleCommitImport}
                className="gap-1.5 whitespace-nowrap"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Import Selected ({selectedCount})</span>
              </Button>
            </div>
          </>
        ) : (
          <>
            <span className="text-[11px] text-muted">
              Processed locally in browser — nothing is uploaded externally
            </span>
            <Button size="sm" variant="ghost" onPress={handleClose}>
              Cancel
            </Button>
          </>
        )
      }
    >
      {/* Hidden File Input */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".vssx,.vsdx,.zip,.xml"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleProcessFiles(e.target.files);
          }
          e.target.value = '';
        }}
      />

      {/* PHASE 1: UPLOAD / DROPZONE */}
      {phase === 'upload' && (
        <div className="space-y-4">
          <div
            role="button"
            tabIndex={0}
            aria-label="Upload Visio stencil file"
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                handleProcessFiles(e.dataTransfer.files);
              }
            }}
            className={`rounded-xl border border-dashed p-10 text-center transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-focus ${
              isDragging
                ? 'border-sky-400 bg-sky-500/10'
                : 'border-border bg-background/70 hover:border-sky-500/60 hover:bg-surface-secondary/50'
            }`}
          >
            <div className="w-11 h-11 rounded-lg bg-accent/15 border border-accent/30 text-sky-400 flex items-center justify-center mx-auto mb-3">
              <FileUp className="w-5 h-5" />
            </div>
            <p className="text-sm font-semibold text-foreground">
              Drop a manufacturer Visio stencil (.vssx) here
            </p>
            <p className="text-xs text-muted mt-1">
              or click to browse — also supports .zip archives and extracted Visio master XML files
            </p>
            <div className="mt-4">
              <Button
                size="sm"
                variant="primary"
                onPress={() => fileInputRef.current?.click()}
                className="px-4 whitespace-nowrap"
              >
                Choose Stencil File
              </Button>
            </div>
          </div>

          <div className="border-t border-separator pt-3.5 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <div className="font-medium text-foreground">Automatic Pinout Mapping</div>
              <p className="text-[11px] text-muted mt-0.5 leading-relaxed">
                Extracts Make, Model, Part #, connectors, and captive-screw CS-2 to CS-5 pinouts.
              </p>
            </div>
            <div>
              <div className="font-medium text-foreground">Stereo L/R Merging</div>
              <p className="text-[11px] text-muted mt-0.5 leading-relaxed">
                Combines bracketed L/R captive-screw pairs into single stereo audio or speaker ports.
              </p>
            </div>
            <div>
              <div className="font-medium text-foreground">Standardized Power Slot</div>
              <p className="text-[11px] text-muted mt-0.5 leading-relaxed">
                Normalizes AC/DC power inlets to SchemAV&apos;s lower-left power position automatically.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* PHASE 2: PARSING */}
      {phase === 'parsing' && (
        <div className="py-14 flex flex-col items-center justify-center text-center gap-3">
          <Loader2 className="w-7 h-7 text-sky-400 animate-spin" />
          <div>
            <p className="text-sm font-medium text-foreground">Extracting Visio masters…</p>
            <p className="text-xs text-muted mt-0.5">
              Reading shape properties, connection pins, and connector labels
            </p>
          </div>
        </div>
      )}

      {/* PHASE 3: ERROR */}
      {phase === 'error' && (
        <div className="py-8 flex flex-col items-center text-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-danger/15 border border-danger/30 text-rose-400 flex items-center justify-center">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="max-w-md space-y-1">
            <p className="text-sm font-semibold text-foreground">Could not import stencil</p>
            <p className="text-xs text-muted leading-relaxed">{errorMessage}</p>
          </div>
          <div className="flex items-center gap-2 mt-2">
            <Button size="sm" variant="primary" onPress={() => fileInputRef.current?.click()}>
              Try Another File
            </Button>
          </div>
        </div>
      )}

      {/* PHASE 4: SPLIT-PANE REVIEW & SELECT */}
      {phase === 'review' && parseResult && (
        <div className="flex flex-col flex-1 min-h-0">
          {/* Sub-header summary strip */}
          <div className="px-5 py-2.5 border-b border-separator bg-background/60 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2 text-xs text-muted min-w-0">
              <Layers className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span className="font-medium text-foreground truncate">{parseResult.fileName}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums whitespace-nowrap">
                {candidates.length} {candidates.length === 1 ? 'device' : 'devices'} parsed
              </span>
              {parseResult.skippedMasters.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-400 font-mono tabular-nums whitespace-nowrap">
                    {parseResult.skippedMasters.length} skipped
                  </span>
                </>
              )}
            </div>

            {customDuplicateCount > 0 && (
              <div className="flex items-center gap-2 text-[11px] shrink-0">
                <span className="text-amber-400 font-medium whitespace-nowrap">
                  {customDuplicateCount} existing in Custom:
                </span>
                <div className="inline-flex rounded-md border border-border bg-surface p-0.5">
                  {(
                    [
                      { id: 'replace', label: 'Update' },
                      { id: 'keep-both', label: 'Keep Both' },
                      { id: 'skip', label: 'Skip' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setDuplicatePolicy(opt.id)}
                      className={`px-2 py-0.5 text-[10.5px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                        duplicatePolicy === opt.id
                          ? 'bg-accent text-accent-foreground'
                          : 'text-muted hover:text-foreground'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Main Split Pane */}
          <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[310px_1fr] divide-y md:divide-y-0 md:divide-x divide-separator overflow-hidden">
            {/* LEFT: Master Selection List */}
            <div className="flex flex-col min-h-0 bg-surface">
              <div className="p-3 border-b border-separator space-y-2 shrink-0">
                <SearchField
                  aria-label="Filter parsed stencil devices"
                  value={searchQuery}
                  onChange={setSearchQuery}
                  fullWidth
                >
                  <SearchField.Group className="h-7 bg-field-background border border-field-border rounded-md px-2 gap-1.5">
                    <SearchField.SearchIcon className="w-3.5 h-3.5 text-muted shrink-0" />
                    <SearchField.Input
                      placeholder="Filter model, part #..."
                      className="text-xs bg-transparent text-foreground placeholder:text-field-placeholder"
                    />
                    <SearchField.ClearButton className="w-4 h-4" />
                  </SearchField.Group>
                </SearchField>

                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex rounded-md border border-border bg-background p-0.5">
                    <button
                      type="button"
                      onClick={() => setFilterMode('all')}
                      className={`px-2 py-0.5 text-[10.5px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                        filterMode === 'all'
                          ? 'bg-surface-tertiary text-sky-300'
                          : 'text-muted hover:text-foreground'
                      }`}
                    >
                      All ({candidates.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setFilterMode('new')}
                      className={`px-2 py-0.5 text-[10.5px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                        filterMode === 'new'
                          ? 'bg-surface-tertiary text-sky-300'
                          : 'text-muted hover:text-foreground'
                      }`}
                    >
                      New Only
                    </button>
                  </div>

                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={handleSelectAllVisible}
                      className="text-sky-400 hover:text-sky-300 cursor-pointer whitespace-nowrap"
                    >
                      Select All
                    </button>
                    <span className="text-border" aria-hidden="true">
                      /
                    </span>
                    <button
                      type="button"
                      onClick={handleClearVisible}
                      className="text-muted hover:text-foreground cursor-pointer whitespace-nowrap"
                    >
                      Clear
                    </button>
                  </div>
                </div>
              </div>

              {/* Device Rows */}
              <div className="flex-1 overflow-y-auto divide-y divide-separator/70">
                {filteredCandidates.length === 0 ? (
                  <div className="p-6 text-center text-xs text-muted">
                    No parsed devices match your current filter.
                  </div>
                ) : (
                  filteredCandidates.map((item) => {
                    const isChecked = selectedIds.has(item.parseId);
                    const isActive = activeCandidate?.parseId === item.parseId;
                    const dup = duplicateLookup.get(item.parseId);
                    const t = item.template;
                    const portCount = t.inputs.length + t.outputs.length;

                    return (
                      <div
                        key={item.parseId}
                        onClick={() => setActiveId(item.parseId)}
                        className={`px-3 py-2.5 flex items-start gap-2.5 cursor-pointer transition-colors ${
                          isActive ? 'bg-accent/15' : 'hover:bg-surface-secondary/70'
                        }`}
                      >
                        <div
                          className="pt-0.5 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Checkbox
                            aria-label={`Select ${t.model}`}
                            isSelected={isChecked}
                            onChange={(checked) => toggleSelected(item.parseId, checked)}
                            className="cursor-pointer"
                          >
                            <Checkbox.Content className="flex items-center cursor-pointer">
                              <Checkbox.Control>
                                <Checkbox.Indicator />
                              </Checkbox.Control>
                            </Checkbox.Content>
                          </Checkbox>
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`text-xs font-semibold truncate ${
                                isActive ? 'text-sky-300' : 'text-foreground'
                              }`}
                            >
                              {t.model}
                            </span>
                            <span className="text-[10px] font-mono tabular-nums text-muted shrink-0">
                              {t.inputs.length}I / {t.outputs.length}O
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 text-[10.5px] text-muted mt-0.5 truncate">
                            <span className="truncate">{t.manufacturer}</span>
                            {t.modelNumber && t.modelNumber !== t.model && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums text-foreground/75 truncate">
                                  {t.modelNumber}
                                </span>
                              </>
                            )}
                          </div>

                          {(dup || portCount === 0) && (
                            <div className="mt-1 flex items-center gap-2 text-[10px]">
                              {dup && (
                                <span className="text-amber-400">
                                  {dup.source === 'custom'
                                    ? 'Matches Custom device'
                                    : 'Matches Built-in Gear'}
                                </span>
                              )}
                              {portCount === 0 && (
                                <span className="text-rose-400">No pins detected</span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* RIGHT: Live CAD Preview & Quick Inspector */}
            <div className="flex flex-col min-h-0 overflow-y-auto bg-surface p-4 space-y-4">
              {!activeCandidate ? (
                <div className="flex-1 flex items-center justify-center text-xs text-muted">
                  Select a device on the left to inspect its schematic and ports.
                </div>
              ) : (
                <>
                  {/* Top Split: CAD Preview + Editable Specs */}
                  <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_1fr] gap-4 items-stretch">
                    <div className="min-h-[260px] flex flex-col">
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[11px] font-medium text-muted">
                          CAD Schematic Preview
                        </span>
                        <span className="text-[10.5px] font-mono tabular-nums text-muted">
                          {activeCandidate.sourceFile} · {activeCandidate.template.width}×
                          {activeCandidate.template.height}px
                          {activeCandidate.mergedStereoCount > 0
                            ? ` · ${activeCandidate.mergedStereoCount} stereo merged`
                            : ''}
                          {activeCandidate.relocatedPowerToLeft ? ' · power normalized' : ''}
                          {activeCandidate.autoAddedLoopThru ? ' · loop thru added' : ''}
                        </span>
                      </div>
                      <div className="flex-1 min-h-0">
                        <DeviceSchematicPreview template={activeCandidate.template} />
                      </div>
                    </div>

                    {/* Device Identification & Quick Overrides */}
                    <div className="space-y-3 flex flex-col justify-between">
                      <div className="space-y-2.5">
                        <div className="text-[11px] font-medium text-muted">
                          Device Specification
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                          <div className="space-y-1">
                            <Label className="text-[10.5px] text-muted">Model Name</Label>
                            <Input
                              type="text"
                              fullWidth
                              value={activeCandidate.template.model}
                              onChange={(e) =>
                                updateActiveTemplate((tpl) => ({
                                  ...tpl,
                                  model: e.target.value,
                                  productName: e.target.value,
                                }))
                              }
                              className="h-8 px-2.5 text-xs"
                            />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-[10.5px] text-muted">Part Number</Label>
                            <Input
                              type="text"
                              fullWidth
                              value={activeCandidate.template.modelNumber || ''}
                              onChange={(e) =>
                                updateActiveTemplate((tpl) => ({
                                  ...tpl,
                                  modelNumber: e.target.value,
                                }))
                              }
                              className="h-8 px-2.5 text-xs font-mono"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                          <div className="space-y-1">
                            <Label className="text-[10.5px] text-muted">Manufacturer</Label>
                            <Input
                              type="text"
                              fullWidth
                              value={activeCandidate.template.manufacturer}
                              onChange={(e) =>
                                updateActiveTemplate((tpl) => ({
                                  ...tpl,
                                  manufacturer: e.target.value,
                                }))
                              }
                              className="h-8 px-2.5 text-xs"
                            />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-[10.5px] text-muted">Device Tag</Label>
                            <Input
                              type="text"
                              fullWidth
                              placeholder="Optional (e.g. SW-1)"
                              value={activeCandidate.template.deviceTag || ''}
                              onChange={(e) =>
                                updateActiveTemplate((tpl) => ({
                                  ...tpl,
                                  deviceTag: e.target.value.trim() ? e.target.value : undefined,
                                }))
                              }
                              className="h-8 px-2.5 text-xs font-mono"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                          <div className="space-y-1">
                            <Label className="text-[10.5px] text-muted">Equipment Category</Label>
                            <AppSelect
                              ariaLabel="Equipment Category"
                              value={activeCandidate.template.category}
                              onChange={(val) =>
                                updateActiveTemplate((tpl) => ({
                                  ...tpl,
                                  category: val as EquipmentCategory,
                                }))
                              }
                              options={EQUIPMENT_CATEGORY_OPTIONS}
                              size="sm"
                            />
                          </div>

                          <div className="space-y-1">
                            <Label className="text-[10.5px] text-muted">Form Factor</Label>
                            <AppSelect
                              ariaLabel="Rack Units"
                              value={String(activeCandidate.template.rackUnits || 0)}
                              onChange={(val) => {
                                const ru = Number(val);
                                updateActiveTemplate((tpl) => ({
                                  ...tpl,
                                  rackUnits: ru,
                                  rackWidth: ru > 0 ? tpl.rackWidth || 'full' : undefined,
                                  rackDepthInches: ru > 0 ? tpl.rackDepthInches || 6 : undefined,
                                }));
                              }}
                              options={RU_OPTIONS}
                              size="sm"
                            />
                          </div>
                        </div>

                        {activeCandidate.rawProperties['Description'] &&
                          activeCandidate.rawProperties['Description'] !==
                            activeCandidate.template.model && (
                            <p className="text-[11px] text-muted leading-snug pt-0.5">
                              {activeCandidate.rawProperties['Description']}
                            </p>
                          )}

                        {activeCandidate.rawProperties['Version'] && (
                          <p className="text-[11px] text-foreground/80 font-mono">
                            {activeCandidate.rawProperties['Version']}
                          </p>
                        )}
                      </div>

                      {activeCandidate.warnings.length > 0 && (
                        <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-300 space-y-1">
                          {activeCandidate.warnings.map((w, idx) => (
                            <div key={idx} className="flex items-start gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span>{w}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Port Breakdown Table */}
                  <div className="border-t border-separator pt-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="inline-flex rounded-md border border-border bg-background p-0.5">
                        <button
                          type="button"
                          onClick={() => setPortSideTab('inputs')}
                          className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap font-mono tabular-nums ${
                            portSideTab === 'inputs'
                              ? 'bg-surface-tertiary text-sky-300'
                              : 'text-muted hover:text-foreground'
                          }`}
                        >
                          Left Edge / Inputs ({activeCandidate.template.inputs.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setPortSideTab('outputs')}
                          className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap font-mono tabular-nums ${
                            portSideTab === 'outputs'
                              ? 'bg-surface-tertiary text-sky-300'
                              : 'text-muted hover:text-foreground'
                          }`}
                        >
                          Right Edge / Outputs ({activeCandidate.template.outputs.length})
                        </button>
                      </div>

                      <span className="text-[11px] text-muted hidden sm:inline">
                        Edit labels, connectors, or drop unused pins before saving
                      </span>
                    </div>

                    {activePorts.length === 0 ? (
                      <div className="py-5 text-center text-xs text-muted border border-border rounded-lg bg-background/50">
                        No ports on this edge.
                      </div>
                    ) : (
                      <div className="border border-border rounded-lg overflow-hidden bg-background/50">
                        <div className="grid grid-cols-[minmax(120px,1.2fr)_110px_115px_86px_32px] gap-2 px-2.5 py-1.5 border-b border-separator bg-surface-secondary/60 text-[10.5px] font-medium text-muted">
                          <span>Port Label</span>
                          <span>Connector</span>
                          <span>Signal</span>
                          <span>Direction</span>
                          <span className="sr-only">Remove</span>
                        </div>
                        <div className="divide-y divide-separator/70 max-h-56 overflow-y-auto">
                          {activePorts.map((port, idx) => (
                            <div
                              key={port.id}
                              className="grid grid-cols-[minmax(120px,1.2fr)_110px_115px_86px_32px] gap-2 px-2.5 py-1.5 items-center text-xs"
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                {port.signalCategory === 'power' && (
                                  <Zap className="w-3 h-3 text-amber-400 shrink-0" />
                                )}
                                <Input
                                  type="text"
                                  aria-label={`Port ${idx + 1} label`}
                                  value={port.name}
                                  onChange={(e) =>
                                    updatePort(portSideTab, idx, { name: e.target.value })
                                  }
                                  className="h-7 px-2 text-[11px] font-mono w-full"
                                />
                              </div>

                              <AppSelect
                                ariaLabel={`Port ${idx + 1} connector`}
                                value={port.connectorType}
                                onChange={(val) =>
                                  updatePort(portSideTab, idx, {
                                    connectorType: val as ConnectorType,
                                  })
                                }
                                options={CONNECTOR_OPTIONS}
                                size="xs"
                              />

                              <AppSelect
                                ariaLabel={`Port ${idx + 1} signal category`}
                                value={port.signalCategory}
                                onChange={(val) =>
                                  updatePort(portSideTab, idx, {
                                    signalCategory: val as SignalCategory,
                                  })
                                }
                                options={SIGNAL_CATEGORY_OPTIONS}
                                size="xs"
                              />

                              <div className="inline-flex rounded border border-border bg-surface overflow-hidden">
                                {(
                                  [
                                    { value: 'input', label: 'IN' },
                                    { value: 'bidirectional', label: 'BI' },
                                    { value: 'output', label: 'OUT' },
                                  ] as const
                                ).map((opt) => (
                                  <button
                                    key={opt.value}
                                    type="button"
                                    onClick={() =>
                                      updatePort(portSideTab, idx, { direction: opt.value })
                                    }
                                    className={`flex-1 py-0.5 text-[9.5px] font-mono font-semibold cursor-pointer transition-colors ${
                                      port.direction === opt.value
                                        ? 'bg-accent/25 text-sky-300'
                                        : 'text-muted hover:text-foreground'
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                ))}
                              </div>

                              <Button
                                isIconOnly
                                size="sm"
                                variant="ghost"
                                aria-label={`Remove port ${port.name}`}
                                onPress={() => removePort(portSideTab, idx)}
                                className="h-7 w-7 min-w-7 text-muted hover:text-rose-400"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </AppModal>
  );
};
