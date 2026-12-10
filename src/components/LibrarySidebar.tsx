import React, { useState } from 'react';
import {
  Search,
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
  ChevronRight,
  Info,
  Edit2,
} from 'lucide-react';
import { DeviceTemplate, EquipmentCategory } from '../types/cad';

interface LibrarySidebarProps {
  templates: DeviceTemplate[];
  customTemplates: DeviceTemplate[];
  onAddDeviceToCanvas: (template: DeviceTemplate) => void;
  onOpenCustomDeviceModal: () => void;
  onEditTemplate?: (template: DeviceTemplate) => void;
}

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

  const categories: { id: string; label: string; icon: React.ReactNode }[] = [
    { id: 'all', label: 'All Gear', icon: <Layers className="w-3.5 h-3.5" /> },
    { id: 'video-source', label: 'Video & Cameras', icon: <Video className="w-3.5 h-3.5 text-amber-400" /> },
    { id: 'video-switch', label: 'Switchers & Matrix', icon: <Tv className="w-3.5 h-3.5 text-amber-400" /> },
    { id: 'dsp', label: 'DSP & Audio', icon: <Mic className="w-3.5 h-3.5 text-pink-400" /> },
    { id: 'amplifier', label: 'Amps & Speakers', icon: <Volume2 className="w-3.5 h-3.5 text-orange-400" /> },
    { id: 'display', label: 'Displays & Projectors', icon: <MonitorPlay className="w-3.5 h-3.5 text-yellow-400" /> },
    { id: 'network', label: 'Network & PoE', icon: <Network className="w-3.5 h-3.5 text-blue-400" /> },
    { id: 'control', label: 'Control Automation', icon: <Cpu className="w-3.5 h-3.5 text-emerald-400" /> },
    { id: 'power', label: 'Power & AC', icon: <Zap className="w-3.5 h-3.5 text-slate-400" /> },
  ];

  const sourceList = activeTab === 'standard' ? templates : customTemplates;

  const filteredTemplates = sourceList.filter((item) => {
    const matchesCategory =
      activeCategory === 'all' ||
      item.category === activeCategory ||
      (activeCategory === 'amplifier' && item.category === 'speaker') ||
      (activeCategory === 'dsp' && item.category === 'audio-source');

    const matchesSearch =
      item.model.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (item.productName && item.productName.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (item.modelNumber && item.modelNumber.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (item.ipAddress && item.ipAddress.toLowerCase().includes(searchQuery.toLowerCase())) ||
      item.manufacturer.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (item.notes && item.notes.toLowerCase().includes(searchQuery.toLowerCase())) ||
      item.inputs.some((p) => p.name.toLowerCase().includes(searchQuery.toLowerCase())) ||
      item.outputs.some((p) => p.name.toLowerCase().includes(searchQuery.toLowerCase()));

    return matchesCategory && matchesSearch;
  });

  const groupedTemplates = React.useMemo(() => {
    if (groupBy === 'none') {
      return { '': filteredTemplates };
    }

    const groups: Record<string, DeviceTemplate[]> = {};
    filteredTemplates.forEach((item) => {
      let key = '';
      if (groupBy === 'manufacturer') {
        key = item.manufacturer || 'Unknown Manufacturer';
      } else if (groupBy === 'category') {
        const match = categories.find((c) => c.id === item.category);
        key = match ? match.label : item.category;
      }

      if (!groups[key]) groups[key] = [];
      groups[key].push(item);
    });

    return groups;
  }, [filteredTemplates, groupBy, categories]);

  return (
    <aside className="w-72 bg-slate-900 border-r border-slate-800 flex flex-col h-full shrink-0 select-none text-slate-200 z-10">
      {/* Header & Tabs */}
      <div className="p-3 border-b border-slate-800">
        <div className="flex items-center justify-between mb-2.5">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Equipment Library
          </span>
          <button
            onClick={onOpenCustomDeviceModal}
            className="flex items-center gap-1 px-2 py-1 bg-sky-600 hover:bg-sky-500 text-white rounded text-[11px] font-medium transition-colors"
            title="Create Custom AV Component with Custom Ports"
          >
            <Plus className="w-3 h-3" />
            <span>Custom</span>
          </button>
        </div>

        {/* Tab switcher: Standard vs Custom */}
        <div className="flex bg-slate-950 p-0.5 rounded border border-slate-800 text-xs mb-2">
          <button
            onClick={() => setActiveTab('standard')}
            className={`flex-1 py-1 rounded text-[11px] font-medium transition-colors ${
              activeTab === 'standard'
                ? 'bg-slate-800 text-sky-400 shadow-xs'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Built-in Gear ({templates.length})
          </button>
          <button
            onClick={() => setActiveTab('custom')}
            className={`flex-1 py-1 rounded text-[11px] font-medium transition-colors ${
              activeTab === 'custom'
                ? 'bg-slate-800 text-sky-400 shadow-xs'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Custom Library ({customTemplates.length})
          </button>
        </div>

        {/* Search & Group By Row */}
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search model, ports..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-slate-950 text-slate-200 text-xs pl-8 pr-3 py-1.5 rounded border border-slate-800 focus:outline-hidden focus:border-sky-500 placeholder:text-slate-600"
            />
          </div>

          <select
            value={groupBy}
            onChange={(e) => setGroupBy(e.target.value as 'none' | 'manufacturer' | 'category')}
            className="bg-slate-950 text-slate-300 text-[11px] px-1.5 rounded border border-slate-800 focus:outline-hidden focus:border-sky-500 font-medium cursor-pointer"
            title="Group catalog listings"
          >
            <option value="none">Ungrouped</option>
            <option value="manufacturer">By Brand</option>
            <option value="category">By Type</option>
          </select>
        </div>
      </div>

      {/* Category Filter Pills (unboxed clean segmented list) */}
      <div className="px-3 py-2 border-b border-slate-800/70 overflow-x-auto flex gap-1.5 text-[11px]">
        {categories.slice(0, 5).map((cat) => (
          <button
            key={cat.id}
            onClick={() => setActiveCategory(cat.id)}
            className={`px-2 py-0.5 rounded transition-colors whitespace-nowrap ${
              activeCategory === cat.id
                ? 'bg-sky-500/20 text-sky-300 font-medium border border-sky-500/30'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {/* Device List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-4">
        {filteredTemplates.length === 0 ? (
          <div className="p-4 text-center text-xs text-slate-500">
            {activeTab === 'custom' ? (
              <div>
                <p className="mb-2">No custom components saved yet.</p>
                <button
                  onClick={onOpenCustomDeviceModal}
                  className="px-2.5 py-1 text-sky-400 hover:text-sky-300 underline font-medium"
                >
                  Create your first device
                </button>
              </div>
            ) : (
              'No equipment matches your filter.'
            )}
          </div>
        ) : (
          Object.entries(groupedTemplates).map(([groupTitle, groupItems]) => (
            <div key={groupTitle} className="space-y-1.5">
              {groupTitle && (
                <h5 className="text-[10px] font-bold uppercase tracking-wider text-slate-500 px-1 pt-2 pb-0.5">
                  {groupTitle} ({groupItems.length})
                </h5>
              )}
              {groupItems.map((item) => (
                <div
                  key={item.id}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('application/json', JSON.stringify(item));
                  }}
                  className="bg-slate-950/80 hover:bg-slate-800/80 border border-slate-800 hover:border-sky-500/50 rounded p-2.5 transition-all group cursor-grab active:cursor-grabbing shadow-xs relative"
                >
                  <div className="flex items-start justify-between gap-1 mb-1">
                    <div className="min-w-0 flex-1">
                      <h4 className="text-xs font-semibold text-slate-100 group-hover:text-sky-300 transition-colors truncate">
                        {item.productName || item.model}
                      </h4>
                      <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
                        <span>{item.manufacturer}</span>
                        {item.modelNumber && item.modelNumber !== item.productName && (
                          <>
                            <span>·</span>
                            <span className="font-mono text-slate-300 truncate">{item.modelNumber}</span>
                          </>
                        )}
                      </div>
                    </div>
                    
                    <div className="flex items-center gap-1.5 shrink-0">
                      {onEditTemplate && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onEditTemplate(item);
                          }}
                          className="p-1 rounded text-slate-500 hover:text-sky-400 hover:bg-slate-900 transition-colors"
                          title="Edit device ports and specifications"
                        >
                          <Edit2 className="w-3 h-3" />
                        </button>
                      )}
                      {item.rackUnits ? (
                        <span className="text-[10px] font-mono text-slate-400 bg-slate-900 px-1.5 py-0.5 rounded border border-slate-800">
                          {item.rackUnits}RU
                        </span>
                      ) : (
                        <span className="text-[10px] font-mono text-slate-500">Surface</span>
                      )}
                    </div>
                  </div>

                  {item.notes && (
                    <p className="text-[10px] text-slate-500 line-clamp-1 mb-2">
                      {item.notes}
                    </p>
                  )}

                  {/* Port Counts breakdown */}
                  <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1.5 border-t border-slate-850">
                    <div className="flex items-center gap-2">
                      <span>
                        <strong className="text-slate-300">{item.inputs.length}</strong> In
                      </span>
                      <span>·</span>
                      <span>
                        <strong className="text-slate-300">{item.outputs.length}</strong> Out
                      </span>
                    </div>

                    <button
                      onClick={() => onAddDeviceToCanvas(item)}
                      className="px-2 py-0.5 bg-slate-800 hover:bg-sky-600 hover:text-white text-slate-300 rounded text-[10px] font-medium transition-colors flex items-center gap-1 opacity-80 group-hover:opacity-100"
                    >
                      <Plus className="w-2.5 h-2.5" />
                      <span>Place</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ))
        )}
      </div>

      {/* Footer Info */}
      <div className="p-2.5 border-t border-slate-800 bg-slate-950/40 text-[11px] text-slate-400 flex items-center gap-1.5">
        <Info className="w-3.5 h-3.5 text-sky-400 shrink-0" />
        <span>Drag gear onto drawing canvas or click Place.</span>
      </div>
    </aside>
  );
};
