import React, { useState, useMemo } from 'react';
import {
  Plus,
  Tv,
  Mic,
  Volume2,
  Network,
  Cpu,
  Zap,
  Video,
  MonitorPlay,
  Layers,
  Info,
  Edit2,
  Users,
  Type,
  Compass,
  FileSymlink,
  Shapes,
  PanelLeftClose,
  FolderArchive,
  Trash2,
  Sparkles,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';
import {
  Button,
  Card,
  Chip,
  SearchField,
  Tabs,
} from '@heroui/react';
import { CableSymbolCategory, DeviceTemplate } from '../types/cad';
import { SYMBOL_PRESETS, SymbolPreset } from '../utils/cableSymbols';
import { isSpeakerTemplate } from '../utils/speakerBatchPlacement';
import { getTemplateVersion, scanTemplateDuplicates } from '../utils/deviceLibrary';
import { SymbolPreviewIcon } from './CableSymbolSvg';
import { AppSelect } from './ui/HeroHelpers';

interface LibrarySidebarProps {
  templates: DeviceTemplate[];
  customTemplates: DeviceTemplate[];
  onAddDeviceToCanvas: (template: DeviceTemplate) => void;
  onOpenPlaceMultipleSpeakers?: (template: DeviceTemplate) => void;
  onAddSymbolToCanvas?: (preset: SymbolPreset) => void;
  onSelectSymbolPresetForTool?: (preset: SymbolPreset) => void;
  activeSymbolPresetId?: string;
  hasSelectedCable?: boolean;
  onOpenCustomDeviceModal: () => void;
  onOpenVssxImportModal?: () => void;
  onOpenSpecDraftModal?: () => void;
  onOpenSharedLibrary?: () => void;
  onEditTemplate?: (template: DeviceTemplate) => void;
  onDeleteCustomTemplate?: (templateId: string) => void;
  customTabFocusSignal?: number;
  onCollapse?: () => void;
}

const CATEGORIES: { id: string; label: string; shortLabel: string; icon: React.ReactNode }[] = [
  { id: 'all', label: 'All Gear', shortLabel: 'All', icon: <Layers className="w-3.5 h-3.5" /> },
  { id: 'video-source', label: 'Video & Cameras', shortLabel: 'Video', icon: <Video className="w-3.5 h-3.5 text-amber-400" /> },
  { id: 'video-switch', label: 'Switchers & Matrix', shortLabel: 'Switchers', icon: <Tv className="w-3.5 h-3.5 text-amber-400" /> },
  { id: 'conferencing', label: 'Conferencing & UC', shortLabel: 'Conferencing', icon: <Users className="w-3.5 h-3.5 text-cyan-400" /> },
  { id: 'dsp', label: 'DSP & Audio', shortLabel: 'Audio/DSP', icon: <Mic className="w-3.5 h-3.5 text-pink-400" /> },
  { id: 'amplifier', label: 'Amps & Speakers', shortLabel: 'Amps/Spk', icon: <Volume2 className="w-3.5 h-3.5 text-orange-400" /> },
  { id: 'display', label: 'Displays & Projectors', shortLabel: 'Displays', icon: <MonitorPlay className="w-3.5 h-3.5 text-yellow-400" /> },
  { id: 'network', label: 'Network & PoE', shortLabel: 'Network', icon: <Network className="w-3.5 h-3.5 text-blue-400" /> },
  { id: 'control', label: 'Control Automation', shortLabel: 'Control', icon: <Cpu className="w-3.5 h-3.5 text-emerald-400" /> },
  { id: 'power', label: 'Power & AC', shortLabel: 'Power', icon: <Zap className="w-3.5 h-3.5 text-slate-400" /> },
];

const SYMBOL_CATEGORIES: { id: 'all' | CableSymbolCategory; label: string; shortLabel: string }[] = [
  { id: 'all', label: 'All Symbols', shortLabel: 'All' },
  { id: 'textbox', label: 'Text Boxes', shortLabel: 'Text Box' },
  { id: 'avixa', label: 'AVIXA Symbols', shortLabel: 'AVIXA' },
  { id: 'page-ref', label: 'Page References', shortLabel: 'Page Ref' },
];

const GROUP_OPTIONS = [
  { value: 'none', label: 'No Group' },
  { value: 'manufacturer', label: 'By Brand' },
  { value: 'category', label: 'By Type' },
];

export const LibrarySidebar: React.FC<LibrarySidebarProps> = ({
  templates,
  customTemplates,
  onAddDeviceToCanvas,
  onOpenPlaceMultipleSpeakers,
  onAddSymbolToCanvas,
  onSelectSymbolPresetForTool,
  activeSymbolPresetId,
  hasSelectedCable = false,
  onOpenCustomDeviceModal,
  onOpenVssxImportModal,
  onOpenSpecDraftModal,
  onOpenSharedLibrary,
  onEditTemplate,
  onDeleteCustomTemplate,
  customTabFocusSignal,
  onCollapse,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [activeSymbolCategory, setActiveSymbolCategory] = useState<'all' | CableSymbolCategory>('all');
  const [activeTab, setActiveTab] = useState<'standard' | 'custom' | 'symbols'>('standard');
  const [groupBy, setGroupBy] = useState<'none' | 'manufacturer' | 'category'>('none');

  React.useEffect(() => {
    if (customTabFocusSignal && customTabFocusSignal > 0) {
      setActiveTab('custom');
      setActiveCategory('all');
    }
  }, [customTabFocusSignal]);

  const sourceList = activeTab === 'standard' ? templates : customTemplates;

  const duplicateKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const group of scanTemplateDuplicates(templates, customTemplates)) {
      for (const item of group.items) {
        keys.add(`${item.source}:${item.template.id}`);
      }
    }
    return keys;
  }, [templates, customTemplates]);

  const filteredTemplates = sourceList.filter((item) => {
    const matchesCategory =
      activeCategory === 'all' ||
      item.category === activeCategory ||
      (activeCategory === 'amplifier' && item.category === 'speaker') ||
      (activeCategory === 'dsp' && item.category === 'audio-source');

    const q = searchQuery.toLowerCase();
    const matchesSearch =
      !q ||
      item.model.toLowerCase().includes(q) ||
      (item.productName && item.productName.toLowerCase().includes(q)) ||
      (item.modelNumber && item.modelNumber.toLowerCase().includes(q)) ||
      (item.ipAddress && item.ipAddress.toLowerCase().includes(q)) ||
      item.manufacturer.toLowerCase().includes(q) ||
      (item.notes && item.notes.toLowerCase().includes(q)) ||
      item.inputs.some((p) => p.name.toLowerCase().includes(q)) ||
      item.outputs.some((p) => p.name.toLowerCase().includes(q));

    return matchesCategory && matchesSearch;
  });

  const filteredSymbols = useMemo(() => {
    const q = searchQuery.toLowerCase();
    return SYMBOL_PRESETS.filter((preset) => {
      const matchesCat = activeSymbolCategory === 'all' || preset.category === activeSymbolCategory;
      const matchesQuery =
        !q ||
        preset.name.toLowerCase().includes(q) ||
        preset.shortName.toLowerCase().includes(q) ||
        preset.standardCode.toLowerCase().includes(q) ||
        preset.description.toLowerCase().includes(q) ||
        preset.defaultText.toLowerCase().includes(q);
      return matchesCat && matchesQuery;
    });
  }, [searchQuery, activeSymbolCategory]);

  const groupedTemplates = useMemo(() => {
    if (groupBy === 'none') {
      return { '': filteredTemplates };
    }

    const groups: Record<string, DeviceTemplate[]> = {};
    filteredTemplates.forEach((item) => {
      let key = '';
      if (groupBy === 'manufacturer') {
        key = item.manufacturer || 'Unknown Manufacturer';
      } else if (groupBy === 'category') {
        const match = CATEGORIES.find((c) => c.id === item.category);
        key = match ? match.label : item.category;
      }

      if (!groups[key]) groups[key] = [];
      groups[key].push(item);
    });

    return groups;
  }, [filteredTemplates, groupBy]);

  return (
    <aside className="w-72 bg-surface border-r border-border flex flex-col h-full shrink-0 select-none text-foreground z-10">
      {/* Header & Tabs */}
      <div className="p-3 border-b border-border space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted truncate">
            {activeTab === 'symbols' ? 'CAD Symbols Library' : 'Equipment Library'}
          </span>
          <div className="flex items-center gap-1 shrink-0">
            {onOpenSpecDraftModal && (
              <Button
                size="sm"
                variant="secondary"
                onPress={onOpenSpecDraftModal}
                aria-label="Draft Device from Spec Sheet"
                className="h-7 px-2 text-[11px] font-medium rounded-md gap-1 whitespace-nowrap"
              >
                <Sparkles className="w-3 h-3 text-violet-400" />
                <span>Spec</span>
              </Button>
            )}
            {onOpenVssxImportModal && (
              <Button
                size="sm"
                variant="secondary"
                onPress={onOpenVssxImportModal}
                aria-label="Import Visio .vssx Stencil"
                className="h-7 px-2 text-[11px] font-medium rounded-md gap-1 whitespace-nowrap"
              >
                <FolderArchive className="w-3 h-3 text-sky-400" />
                <span>.vssx</span>
              </Button>
            )}
            <Button
              size="sm"
              variant="primary"
              onPress={onOpenCustomDeviceModal}
              aria-label="Create Custom AV Component"
              className="h-7 px-2 text-[11px] font-medium rounded-md gap-1 whitespace-nowrap"
            >
              <Plus className="w-3 h-3" />
              <span>Custom</span>
            </Button>
            {onCollapse && (
              <Button
                isIconOnly
                size="sm"
                variant="ghost"
                onPress={onCollapse}
                aria-label="Collapse Equipment Library"
                className="h-7 w-7 min-w-7 rounded-md text-muted hover:text-foreground"
              >
                <PanelLeftClose className="w-3.5 h-3.5" />
              </Button>
            )}
          </div>
        </div>

        {/* HeroUI Tabs: Built-in Gear, Custom Library, & Cable Symbols */}
        <Tabs
          selectedKey={activeTab}
          onSelectionChange={(key) => setActiveTab(String(key) as 'standard' | 'custom' | 'symbols')}
          variant="primary"
          className="w-full"
        >
          <Tabs.ListContainer>
            <Tabs.List
              aria-label="Library Source"
              className="w-full grid grid-cols-3 bg-background p-0.5 rounded-lg border border-border"
            >
              <Tabs.Tab
                id="standard"
                className="text-[11px] font-medium py-1 px-1.5 rounded-md text-muted data-[selected=true]:text-sky-300 whitespace-nowrap"
              >
                Gear ({templates.length})
                <Tabs.Indicator className="bg-surface-tertiary rounded-md" />
              </Tabs.Tab>
              <Tabs.Tab
                id="symbols"
                className="text-[11px] font-medium py-1 px-1.5 rounded-md text-muted data-[selected=true]:text-sky-300 whitespace-nowrap"
              >
                Symbols ({SYMBOL_PRESETS.length})
                <Tabs.Indicator className="bg-surface-tertiary rounded-md" />
              </Tabs.Tab>
              <Tabs.Tab
                id="custom"
                className="text-[11px] font-medium py-1 px-1.5 rounded-md text-muted data-[selected=true]:text-sky-300 whitespace-nowrap"
              >
                Custom ({customTemplates.length})
                <Tabs.Indicator className="bg-surface-tertiary rounded-md" />
              </Tabs.Tab>
            </Tabs.List>
          </Tabs.ListContainer>
        </Tabs>

        {/* HeroUI SearchField & Group By Select */}
        <div className="flex items-center gap-1.5">
          <SearchField
            aria-label={activeTab === 'symbols' ? 'Search CAD symbols' : 'Search equipment library'}
            value={searchQuery}
            onChange={setSearchQuery}
            fullWidth
            className="flex-1 min-w-0"
          >
            <SearchField.Group className="h-7 bg-field-background border border-field-border rounded-md px-2 gap-1.5">
              <SearchField.SearchIcon className="w-3.5 h-3.5 text-muted shrink-0" />
              <SearchField.Input
                placeholder={activeTab === 'symbols' ? 'Search AVIXA, page ref, text...' : 'Search model, ports...'}
                className="text-xs bg-transparent text-foreground placeholder:text-field-placeholder"
              />
              <SearchField.ClearButton className="w-4 h-4" />
            </SearchField.Group>
          </SearchField>

          {activeTab !== 'symbols' && (
            <div className="w-[108px] shrink-0">
              <AppSelect
                ariaLabel="Group catalog listings"
                value={groupBy}
                onChange={(val) => setGroupBy(val as 'none' | 'manufacturer' | 'category')}
                options={GROUP_OPTIONS}
                size="xs"
              />
            </div>
          )}
        </div>
      </div>

      {/* Category Filter Bar */}
      {activeTab === 'symbols' ? (
        <div className="px-2.5 py-2 border-b border-border/70 flex flex-wrap gap-1 text-[11px] shrink-0">
          {SYMBOL_CATEGORIES.map((cat) => {
            const isActive = activeSymbolCategory === cat.id;
            return (
              <Button
                key={cat.id}
                size="sm"
                variant={isActive ? 'secondary' : 'ghost'}
                onPress={() => setActiveSymbolCategory(cat.id)}
                aria-label={cat.label}
                className={`h-6 px-2 text-[10px] rounded-md whitespace-nowrap ${
                  isActive
                    ? 'bg-accent/20 text-sky-300 border border-accent/35 font-medium'
                    : 'text-muted hover:text-foreground'
                }`}
              >
                {cat.shortLabel}
              </Button>
            );
          })}
        </div>
      ) : (
        <div className="px-2.5 py-2 border-b border-border/70 flex flex-wrap gap-1 text-[11px] shrink-0">
          {CATEGORIES.map((cat) => {
            const isActive = activeCategory === cat.id;
            return (
              <Button
                key={cat.id}
                size="sm"
                variant={isActive ? 'secondary' : 'ghost'}
                onPress={() => setActiveCategory(cat.id)}
                aria-label={cat.label}
                className={`h-6 px-2 text-[10px] rounded-md whitespace-nowrap ${
                  isActive
                    ? 'bg-accent/20 text-sky-300 border border-accent/35 font-medium'
                    : 'text-muted hover:text-foreground'
                }`}
              >
                {cat.shortLabel}
              </Button>
            );
          })}
        </div>
      )}

      {/* Catalog List (Symbols OR Equipment) */}
      <div className="flex-1 overflow-y-auto p-2 space-y-2.5">
        {activeTab === 'symbols' ? (
          filteredSymbols.length === 0 ? (
            <Card variant="secondary" className="p-4 text-center border border-border/60">
              <Card.Content className="text-xs text-muted">
                No symbols match your search.
              </Card.Content>
            </Card>
          ) : (
            filteredSymbols.map((preset) => {
              const isToolPreset = activeSymbolPresetId === preset.id;
              const categoryColor =
                preset.category === 'textbox'
                  ? '#38bdf8'
                  : preset.category === 'avixa'
                  ? '#f59e0b'
                  : '#22d3ee';
              const categoryText =
                preset.category === 'textbox'
                  ? 'Text Box'
                  : preset.category === 'avixa'
                  ? 'AVIXA'
                  : 'Page Ref';

              return (
                <Card
                  key={preset.id}
                  variant="secondary"
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('application/x-schemav-symbol', JSON.stringify(preset));
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                  className={`bg-background/80 hover:bg-surface-secondary border rounded-lg p-2.5 transition-all group cursor-grab active:cursor-grabbing shadow-none gap-1.5 ${
                    isToolPreset
                      ? 'border-sky-400/70 ring-1 ring-sky-400/30'
                      : 'border-border hover:border-accent/50'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <div className="bg-surface/90 border border-border/80 rounded-md p-1 flex items-center justify-center shrink-0">
                      <SymbolPreviewIcon variant={preset.variant} color={categoryColor} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h4 className="text-xs font-semibold text-foreground group-hover:text-sky-300 transition-colors truncate">
                        {preset.name}
                      </h4>
                      <div className="flex items-center gap-1.5 text-[10px] text-muted mt-0.5 font-mono">
                        <span>{categoryText}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-foreground/80">{preset.standardCode}</span>
                      </div>
                    </div>
                  </div>

                  <p className="text-[10px] text-muted leading-snug line-clamp-2">
                    {preset.description}
                  </p>

                  <div className="flex items-center justify-between gap-1.5 pt-1.5 border-t border-separator">
                    <Button
                      size="sm"
                      variant={isToolPreset ? 'primary' : 'ghost'}
                      onPress={() => onSelectSymbolPresetForTool?.(preset)}
                      aria-label={`Stamp ${preset.name} onto cables`}
                      className="h-6 px-2 text-[10px] font-medium rounded-md gap-1 text-muted hover:text-sky-300"
                    >
                      <Shapes className="w-2.5 h-2.5" />
                      <span>{isToolPreset ? 'Active Tool' : 'Stamp'}</span>
                    </Button>

                    <Button
                      size="sm"
                      variant="secondary"
                      onPress={() => onAddSymbolToCanvas?.(preset)}
                      aria-label={
                        hasSelectedCable
                          ? `Attach ${preset.name} to selected cable`
                          : `Place ${preset.name} on canvas`
                      }
                      className="h-6 px-2 text-[10px] font-medium rounded-md gap-1 group-hover:bg-accent group-hover:text-accent-foreground transition-colors"
                    >
                      <Plus className="w-2.5 h-2.5" />
                      <span>{hasSelectedCable ? 'Attach' : 'Place'}</span>
                    </Button>
                  </div>
                </Card>
              );
            })
          )
        ) : filteredTemplates.length === 0 ? (
          <Card variant="secondary" className="p-4 text-center border border-border/60">
            <Card.Content className="text-xs text-muted space-y-2">
              {activeTab === 'custom' ? (
                <>
                  <p>No custom components saved yet.</p>
                  <div className="flex flex-col gap-1.5 pt-1">
                    {onOpenVssxImportModal && (
                      <Button
                        size="sm"
                        variant="primary"
                        onPress={onOpenVssxImportModal}
                        className="h-7 text-xs gap-1.5"
                      >
                        <FolderArchive className="w-3.5 h-3.5" />
                        <span>Import Visio (.vssx)</span>
                      </Button>
                    )}
                    {onOpenSharedLibrary && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onPress={onOpenSharedLibrary}
                        className="h-7 text-xs gap-1.5 text-emerald-300"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Browse vendor packs & library tools</span>
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="secondary"
                      onPress={onOpenCustomDeviceModal}
                      className="h-7 text-xs text-sky-300"
                    >
                      Create custom device
                    </Button>
                  </div>
                </>
              ) : (
                <p>No equipment matches your filter.</p>
              )}
            </Card.Content>
          </Card>
        ) : (
          Object.entries(groupedTemplates).map(([groupTitle, groupItems]) => (
            <div key={groupTitle} className="space-y-1.5">
              {groupTitle && (
                <h5 className="text-[10px] font-bold uppercase tracking-wider text-muted px-1 pt-1.5 pb-0.5">
                  {groupTitle} ({groupItems.length})
                </h5>
              )}
              {groupItems.map((item) => (
                <Card
                  key={item.id}
                  variant="secondary"
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('application/json', JSON.stringify(item));
                  }}
                  className="bg-background/80 hover:bg-surface-secondary border border-border hover:border-accent/50 rounded-lg p-2.5 transition-all group cursor-grab active:cursor-grabbing shadow-none gap-1.5"
                >
                  <div className="flex items-start justify-between gap-1.5">
                    <div className="min-w-0 flex-1">
                      <h4 className="text-xs font-semibold text-foreground group-hover:text-sky-300 transition-colors truncate">
                        {item.productName || item.model}
                      </h4>
                      <div className="flex items-center gap-1.5 text-[10px] text-muted mt-0.5 min-w-0">
                        <span className="truncate">{item.manufacturer}</span>
                        {item.modelNumber && item.modelNumber !== item.productName && (
                          <>
                            <span>·</span>
                            <span className="font-mono text-foreground/80 truncate">
                              {item.modelNumber}
                            </span>
                          </>
                        )}
                        {item.verified && (
                          <ShieldCheck
                            className="w-3 h-3 text-emerald-400 shrink-0"
                            aria-label="Verified vendor pack template"
                          />
                        )}
                        {(activeTab === 'custom' || item.verified || getTemplateVersion(item) > 1) && (
                          <span
                            className="font-mono text-[9px] text-sky-300/90 shrink-0"
                            title={`Template version ${getTemplateVersion(item)}`}
                          >
                            v{getTemplateVersion(item)}
                          </span>
                        )}
                        {duplicateKeys.has(
                          `${activeTab === 'standard' ? 'standard' : 'custom'}:${item.id}`
                        ) && (
                          <AlertTriangle
                            className="w-3 h-3 text-amber-400 shrink-0"
                            aria-label="Duplicate template in shared library"
                          />
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {onEditTemplate && (
                        <Button
                          isIconOnly
                          size="sm"
                          variant="ghost"
                          onPress={() => onEditTemplate(item)}
                          aria-label={`Edit ${item.productName || item.model}`}
                          className="h-6 w-6 min-w-6 rounded text-muted hover:text-sky-400"
                        >
                          <Edit2 className="w-3 h-3" />
                        </Button>
                      )}
                      {activeTab === 'custom' && onDeleteCustomTemplate && (
                        <Button
                          isIconOnly
                          size="sm"
                          variant="ghost"
                          onPress={() => onDeleteCustomTemplate(item.id)}
                          aria-label={`Delete ${item.productName || item.model}`}
                          className="h-6 w-6 min-w-6 rounded text-muted hover:text-rose-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </Button>
                      )}
                      {item.rackUnits ? (
                        <Chip
                          size="sm"
                          variant="soft"
                          className="text-[10px] font-mono h-5 px-1.5 tabular-nums"
                        >
                          {item.rackUnits}RU
                        </Chip>
                      ) : (
                        <span className="text-[10px] font-mono text-muted px-1">Surface</span>
                      )}
                    </div>
                  </div>

                  {item.notes && (
                    <p className="text-[10px] text-muted line-clamp-1">{item.notes}</p>
                  )}

                  {/* Port Counts & Place Action */}
                  <div className="flex items-center justify-between gap-1.5 text-[10px] text-muted pt-1.5 border-t border-separator">
                    <div className="flex items-center gap-1.5 font-mono tabular-nums shrink-0">
                      <span>
                        <strong className="text-foreground/90">{item.inputs.length}</strong> In
                      </span>
                      <span>·</span>
                      <span>
                        <strong className="text-foreground/90">{item.outputs.length}</strong> Out
                      </span>
                    </div>

                    {isSpeakerTemplate(item) && onOpenPlaceMultipleSpeakers ? (
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          size="sm"
                          variant="ghost"
                          onPress={() => onOpenPlaceMultipleSpeakers(item)}
                          aria-label={`Place multiple ${item.productName || item.model} speakers`}
                          className="h-6 px-1.5 text-[10px] font-medium rounded-md gap-0.5 text-muted hover:text-sky-300 border border-border/80 hover:border-accent/40 whitespace-nowrap"
                        >
                          <Plus className="w-2.5 h-2.5" />
                          <span>Multiple</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onPress={() => onAddDeviceToCanvas(item)}
                          aria-label={`Place single ${item.productName || item.model} speaker`}
                          className="h-6 px-1.5 text-[10px] font-medium rounded-md gap-0.5 group-hover:bg-accent group-hover:text-accent-foreground transition-colors whitespace-nowrap"
                        >
                          <Plus className="w-2.5 h-2.5" />
                          <span>Single</span>
                        </Button>
                      </div>
                    ) : (
                      <Button
                        size="sm"
                        variant="secondary"
                        onPress={() => onAddDeviceToCanvas(item)}
                        className="h-6 px-2 text-[10px] font-medium rounded-md gap-1 group-hover:bg-accent group-hover:text-accent-foreground transition-colors whitespace-nowrap"
                      >
                        <Plus className="w-2.5 h-2.5" />
                        <span>Place</span>
                      </Button>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          ))
        )}
      </div>

      {/* Footer Info / Shared Library Entry */}
      <div className="p-2 border-t border-border bg-background/50 shrink-0">
        {onOpenSharedLibrary ? (
          <button
            type="button"
            onClick={onOpenSharedLibrary}
            aria-label="Open Shared Device Library"
            className="w-full flex items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-surface-secondary/70 transition-colors group"
          >
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="block text-[11px] font-medium text-foreground/90 group-hover:text-sky-300 transition-colors">
                Shared device library
              </span>
              <span className="block text-[10px] text-muted truncate">
                Vendor packs · Versions · Duplicates · Team sync
              </span>
            </span>
          </button>
        ) : (
          <div className="p-1 text-[11px] text-muted flex items-center gap-1.5">
            <Info className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>
              {activeTab === 'symbols'
                ? 'Drag symbols onto any cable to snap & attach, or click Attach/Stamp.'
                : 'Drag gear onto canvas or click Place.'}
            </span>
          </div>
        )}
      </div>
    </aside>
  );
};
