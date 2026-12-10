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
} from 'lucide-react';
import {
  Button,
  Card,
  Chip,
  SearchField,
  Tabs,
} from '@heroui/react';
import { DeviceTemplate } from '../types/cad';
import { AppSelect } from './ui/HeroHelpers';

interface LibrarySidebarProps {
  templates: DeviceTemplate[];
  customTemplates: DeviceTemplate[];
  onAddDeviceToCanvas: (template: DeviceTemplate) => void;
  onOpenCustomDeviceModal: () => void;
  onEditTemplate?: (template: DeviceTemplate) => void;
}

const CATEGORIES: { id: string; label: string; shortLabel: string; icon: React.ReactNode }[] = [
  { id: 'all', label: 'All Gear', shortLabel: 'All', icon: <Layers className="w-3.5 h-3.5" /> },
  { id: 'video-source', label: 'Video & Cameras', shortLabel: 'Video', icon: <Video className="w-3.5 h-3.5 text-amber-400" /> },
  { id: 'video-switch', label: 'Switchers & Matrix', shortLabel: 'Switchers', icon: <Tv className="w-3.5 h-3.5 text-amber-400" /> },
  { id: 'dsp', label: 'DSP & Audio', shortLabel: 'Audio/DSP', icon: <Mic className="w-3.5 h-3.5 text-pink-400" /> },
  { id: 'amplifier', label: 'Amps & Speakers', shortLabel: 'Amps/Spk', icon: <Volume2 className="w-3.5 h-3.5 text-orange-400" /> },
  { id: 'display', label: 'Displays & Projectors', shortLabel: 'Displays', icon: <MonitorPlay className="w-3.5 h-3.5 text-yellow-400" /> },
  { id: 'network', label: 'Network & PoE', shortLabel: 'Network', icon: <Network className="w-3.5 h-3.5 text-blue-400" /> },
  { id: 'control', label: 'Control Automation', shortLabel: 'Control', icon: <Cpu className="w-3.5 h-3.5 text-emerald-400" /> },
  { id: 'power', label: 'Power & AC', shortLabel: 'Power', icon: <Zap className="w-3.5 h-3.5 text-slate-400" /> },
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
  onOpenCustomDeviceModal,
  onEditTemplate,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [activeTab, setActiveTab] = useState<'standard' | 'custom'>('standard');
  const [groupBy, setGroupBy] = useState<'none' | 'manufacturer' | 'category'>('none');

  const sourceList = activeTab === 'standard' ? templates : customTemplates;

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
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            Equipment Library
          </span>
          <Button
            size="sm"
            variant="primary"
            onPress={onOpenCustomDeviceModal}
            aria-label="Create Custom AV Component"
            className="h-7 px-2.5 text-[11px] font-medium rounded-md gap-1"
          >
            <Plus className="w-3 h-3" />
            <span>Custom</span>
          </Button>
        </div>

        {/* HeroUI Tabs: Built-in Gear vs Custom Library */}
        <Tabs
          selectedKey={activeTab}
          onSelectionChange={(key) => setActiveTab(String(key) as 'standard' | 'custom')}
          variant="primary"
          className="w-full"
        >
          <Tabs.ListContainer>
            <Tabs.List
              aria-label="Library Source"
              className="w-full grid grid-cols-2 bg-background p-0.5 rounded-lg border border-border"
            >
              <Tabs.Tab
                id="standard"
                className="text-[11px] font-medium py-1 px-2 rounded-md text-muted data-[selected=true]:text-sky-300"
              >
                Built-in ({templates.length})
                <Tabs.Indicator className="bg-surface-tertiary rounded-md" />
              </Tabs.Tab>
              <Tabs.Tab
                id="custom"
                className="text-[11px] font-medium py-1 px-2 rounded-md text-muted data-[selected=true]:text-sky-300"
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
            aria-label="Search equipment library"
            value={searchQuery}
            onChange={setSearchQuery}
            fullWidth
            className="flex-1 min-w-0"
          >
            <SearchField.Group className="h-7 bg-field-background border border-field-border rounded-md px-2 gap-1.5">
              <SearchField.SearchIcon className="w-3.5 h-3.5 text-muted shrink-0" />
              <SearchField.Input
                placeholder="Search model, ports..."
                className="text-xs bg-transparent text-foreground placeholder:text-field-placeholder"
              />
              <SearchField.ClearButton className="w-4 h-4" />
            </SearchField.Group>
          </SearchField>

          <div className="w-[108px] shrink-0">
            <AppSelect
              ariaLabel="Group catalog listings"
              value={groupBy}
              onChange={(val) => setGroupBy(val as 'none' | 'manufacturer' | 'category')}
              options={GROUP_OPTIONS}
              size="xs"
            />
          </div>
        </div>
      </div>

      {/* Category Filter Bar */}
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

      {/* Device List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-3">
        {filteredTemplates.length === 0 ? (
          <Card variant="secondary" className="p-4 text-center border border-border/60">
            <Card.Content className="text-xs text-muted space-y-2">
              {activeTab === 'custom' ? (
                <>
                  <p>No custom components saved yet.</p>
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={onOpenCustomDeviceModal}
                    className="h-7 text-xs text-sky-300"
                  >
                    Create your first device
                  </Button>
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
                      <div className="flex items-center gap-1.5 text-[10px] text-muted mt-0.5">
                        <span className="truncate">{item.manufacturer}</span>
                        {item.modelNumber && item.modelNumber !== item.productName && (
                          <>
                            <span>·</span>
                            <span className="font-mono text-foreground/80 truncate">
                              {item.modelNumber}
                            </span>
                          </>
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
                  <div className="flex items-center justify-between text-[10px] text-muted pt-1.5 border-t border-separator">
                    <div className="flex items-center gap-2 font-mono tabular-nums">
                      <span>
                        <strong className="text-foreground/90">{item.inputs.length}</strong> In
                      </span>
                      <span>·</span>
                      <span>
                        <strong className="text-foreground/90">{item.outputs.length}</strong> Out
                      </span>
                    </div>

                    <Button
                      size="sm"
                      variant="secondary"
                      onPress={() => onAddDeviceToCanvas(item)}
                      className="h-6 px-2 text-[10px] font-medium rounded-md gap-1 group-hover:bg-accent group-hover:text-accent-foreground transition-colors"
                    >
                      <Plus className="w-2.5 h-2.5" />
                      <span>Place</span>
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          ))
        )}
      </div>

      {/* Footer Info */}
      <div className="p-2.5 border-t border-border bg-background/50 text-[11px] text-muted flex items-center gap-1.5 shrink-0">
        <Info className="w-3.5 h-3.5 text-sky-400 shrink-0" />
        <span>Drag gear onto canvas or click Place.</span>
      </div>
    </aside>
  );
};
