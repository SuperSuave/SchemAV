import React, { useState, useEffect } from 'react';
import { SignalCategory } from '../types/cad';
import {
  CableModel,
  getAllCableModels,
  saveCustomCableModel,
  deleteCustomCableModel,
} from '../data/cableLibrary';
import { Plus, Trash2, Check, Cable, Tag } from 'lucide-react';
import {
  Button,
  Card,
  Chip,
  Input,
  Label,
  SearchField,
  Surface,
} from '@heroui/react';
import { AppModal, AppSelect } from './ui/HeroHelpers';
import { ESCAPE_PRIORITY, useEscapeDismiss } from '../hooks/useEscapeDismiss';

interface CableModelLibraryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectModel: (model: CableModel) => void;
  initialCategory?: SignalCategory;
  selectedModelId?: string;
}

const SIGNAL_FILTER_OPTIONS = [
  { value: 'all', label: 'All Signals' },
  { value: 'video', label: 'Video / SDI' },
  { value: 'network', label: 'Network / Cat6A' },
  { value: 'audio-line', label: 'Line Audio' },
  { value: 'audio-mic', label: 'Microphone' },
  { value: 'audio-speaker', label: 'Speaker' },
  { value: 'dante', label: 'Dante AoIP' },
  { value: 'control', label: 'Control / RS-232' },
  { value: 'usb', label: 'USB' },
  { value: 'power', label: 'Power' },
];

const JACKET_OPTIONS = [
  { value: 'CMP (Plenum)', label: 'CMP (Plenum)' },
  { value: 'CMR (Riser)', label: 'CMR (Riser)' },
  { value: 'LSZH', label: 'LSZH' },
  { value: 'Direct Burial', label: 'Direct Burial' },
  { value: 'PVC / Flexible', label: 'PVC / Flexible' },
];

export const CableModelLibraryModal: React.FC<CableModelLibraryModalProps> = ({
  isOpen,
  onClose,
  onSelectModel,
  initialCategory,
  selectedModelId,
}) => {
  const [models, setModels] = useState<CableModel[]>(() => getAllCableModels());
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>(initialCategory || 'all');
  const [manufacturerFilter, setManufacturerFilter] = useState<string>('all');
  const [isAddingCustom, setIsAddingCustom] = useState(false);

  const [newModel, setNewModel] = useState<Partial<CableModel>>({
    model: '',
    manufacturer: '',
    partNumber: '',
    fullName: '',
    description: '',
    signalCategory: initialCategory || 'video',
    jacketRating: 'CMP (Plenum)',
    gaugeOrConstruction: '',
  });

  useEffect(() => {
    if (isOpen) {
      setModels(getAllCableModels());
      setCategoryFilter(initialCategory || 'all');
      setIsAddingCustom(false);
    }
  }, [isOpen, initialCategory]);

  useEscapeDismiss(
    isOpen && isAddingCustom,
    () => setIsAddingCustom(false),
    ESCAPE_PRIORITY.INLINE_CANCEL
  );

  const manufacturers = Array.from(new Set(models.map((m) => m.manufacturer))).sort();
  const mfrOptions = [
    { value: 'all', label: `All Brands (${manufacturers.length})` },
    ...manufacturers.map((m) => ({ value: m, label: m })),
  ];

  const filteredModels = models.filter((m) => {
    const q = searchTerm.toLowerCase();
    const matchesSearch =
      !q ||
      m.model.toLowerCase().includes(q) ||
      m.manufacturer.toLowerCase().includes(q) ||
      m.fullName.toLowerCase().includes(q) ||
      (m.partNumber && m.partNumber.toLowerCase().includes(q)) ||
      m.description.toLowerCase().includes(q) ||
      m.gaugeOrConstruction.toLowerCase().includes(q);

    const matchesCategory = categoryFilter === 'all' || m.signalCategory === categoryFilter;
    const matchesMfr = manufacturerFilter === 'all' || m.manufacturer === manufacturerFilter;
    return matchesSearch && matchesCategory && matchesMfr;
  });

  const handleSaveCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newModel.model || !newModel.manufacturer) return;

    const full =
      newModel.fullName ||
      `${newModel.manufacturer} ${newModel.model} ${newModel.gaugeOrConstruction || ''}`.trim();

    const created: CableModel = {
      id: `custom-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      model: newModel.model.trim(),
      manufacturer: newModel.manufacturer.trim(),
      partNumber: newModel.partNumber?.trim() || '',
      fullName: full,
      description: newModel.description?.trim() || 'Custom shop standard cable model',
      signalCategory: (newModel.signalCategory as SignalCategory) || 'video',
      jacketRating: newModel.jacketRating || 'CMP (Plenum)',
      gaugeOrConstruction: newModel.gaugeOrConstruction?.trim() || 'Standard Pro AV Cable',
      isCustom: true,
    };

    saveCustomCableModel(created);
    setModels(getAllCableModels());
    setIsAddingCustom(false);
    onSelectModel(created);
    onClose();
  };

  const handleDeleteCustom = (id: string) => {
    deleteCustomCableModel(id);
    setModels(getAllCableModels());
  };

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title={
        <span className="inline-flex items-center gap-2">
          <span>AV Cable Model Library</span>
          <Chip size="sm" variant="soft" className="font-mono text-[10px] h-5 px-2">
            {models.length} models
          </Chip>
        </span>
      }
      subtitle="Select manufacturer-verified bulk cable specifications or define shop standards"
      icon={<Cable className="w-4 h-4" />}
      maxWidthClass="max-w-4xl"
      bodyClassName="p-0 flex flex-col overflow-hidden"
      footer={
        <>
          <span className="text-xs text-muted">
            Showing {filteredModels.length} of {models.length} pro AV models
          </span>
          <Button size="sm" variant="secondary" onPress={onClose}>
            Close
          </Button>
        </>
      }
    >
      {/* Search & Filter Toolbar */}
      <div className="p-4 border-b border-border bg-background/50 flex flex-wrap items-center justify-between gap-2.5 text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <SearchField
            aria-label="Search cable models"
            value={searchTerm}
            onChange={setSearchTerm}
            className="flex-1 min-w-[200px]"
          >
            <SearchField.Group className="h-8 bg-field-background border border-field-border rounded-lg px-2.5 gap-1.5">
              <SearchField.SearchIcon className="w-3.5 h-3.5 text-muted shrink-0" />
              <SearchField.Input
                placeholder="Search model (e.g. 2183P, 1505A, L-4E6S, Cat6A)..."
                className="text-xs bg-transparent text-foreground placeholder:text-field-placeholder"
              />
              <SearchField.ClearButton className="w-4 h-4" />
            </SearchField.Group>
          </SearchField>

          <div className="w-40">
            <AppSelect
              ariaLabel="Filter by manufacturer"
              value={manufacturerFilter}
              onChange={setManufacturerFilter}
              options={mfrOptions}
              size="sm"
            />
          </div>

          <div className="w-36">
            <AppSelect
              ariaLabel="Filter by signal category"
              value={categoryFilter}
              onChange={setCategoryFilter}
              options={SIGNAL_FILTER_OPTIONS}
              size="sm"
            />
          </div>
        </div>

        <Button
          size="sm"
          variant="primary"
          onPress={() => setIsAddingCustom(!isAddingCustom)}
          className="gap-1.5 shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Shop Cable Model</span>
        </Button>
      </div>

      {/* Custom Model Form */}
      {isAddingCustom && (
        <Surface
          variant="secondary"
          className="p-4 bg-background/80 border-b border-accent/30 text-xs shrink-0"
        >
          <form onSubmit={handleSaveCustom} className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-sky-400 text-xs flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5" /> New Shop Standard Cable Model
              </span>
              <Button size="sm" variant="ghost" onPress={() => setIsAddingCustom(false)}>
                Cancel
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label className="text-[10px] uppercase text-muted">Manufacturer *</Label>
                <Input
                  type="text"
                  required
                  fullWidth
                  placeholder="e.g. Belden, Canare, West Penn"
                  value={newModel.manufacturer || ''}
                  onChange={(e) => setNewModel({ ...newModel, manufacturer: e.target.value })}
                  className="h-8 px-2.5 text-xs"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-[10px] uppercase text-muted">Model / Series *</Label>
                <Input
                  type="text"
                  required
                  fullWidth
                  placeholder="e.g. 2183P, 1505A, L-4E6S"
                  value={newModel.model || ''}
                  onChange={(e) => setNewModel({ ...newModel, model: e.target.value })}
                  className="h-8 px-2.5 text-xs font-mono"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-[10px] uppercase text-muted">SKU / Part Number</Label>
                <Input
                  type="text"
                  fullWidth
                  placeholder="e.g. 2183P 0101000"
                  value={newModel.partNumber || ''}
                  onChange={(e) => setNewModel({ ...newModel, partNumber: e.target.value })}
                  className="h-8 px-2.5 text-xs font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label className="text-[10px] uppercase text-muted">Signal Category</Label>
                <AppSelect
                  ariaLabel="New cable signal category"
                  value={newModel.signalCategory || 'video'}
                  onChange={(val) =>
                    setNewModel({ ...newModel, signalCategory: val as SignalCategory })
                  }
                  options={SIGNAL_FILTER_OPTIONS.filter((o) => o.value !== 'all')}
                  size="sm"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-[10px] uppercase text-muted">Jacket Flame Rating</Label>
                <AppSelect
                  ariaLabel="Jacket rating"
                  value={newModel.jacketRating || 'CMP (Plenum)'}
                  onChange={(val) =>
                    setNewModel({
                      ...newModel,
                      jacketRating: val as CableModel['jacketRating'],
                    })
                  }
                  options={JACKET_OPTIONS}
                  size="sm"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-[10px] uppercase text-muted">Gauge &amp; Shielding</Label>
                <Input
                  type="text"
                  fullWidth
                  placeholder="e.g. 23 AWG 4-Pair F/UTP Shielded"
                  value={newModel.gaugeOrConstruction || ''}
                  onChange={(e) =>
                    setNewModel({ ...newModel, gaugeOrConstruction: e.target.value })
                  }
                  className="h-8 px-2.5 text-xs"
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-[10px] uppercase text-muted">
                Description &amp; Typical Application
              </Label>
              <Input
                type="text"
                fullWidth
                placeholder="e.g. Standard shop spool for all boardroom HDBaseT video runs"
                value={newModel.description || ''}
                onChange={(e) => setNewModel({ ...newModel, description: e.target.value })}
                className="h-8 px-2.5 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <Button size="sm" variant="secondary" onPress={() => setIsAddingCustom(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" variant="primary">
                Save &amp; Select Model
              </Button>
            </div>
          </form>
        </Surface>
      )}

      {/* Model Cards List */}
      <div className="flex-1 overflow-y-auto p-4 space-y-2">
        {filteredModels.length === 0 ? (
          <div className="text-center py-12 text-muted text-xs">
            No cable models found matching your search.
          </div>
        ) : (
          filteredModels.map((model) => {
            const isSelected = selectedModelId === model.id;
            return (
              <Card
                key={model.id}
                variant="secondary"
                onClick={() => {
                  onSelectModel(model);
                  onClose();
                }}
                className={`p-3 rounded-xl border transition-all cursor-pointer flex-row items-center justify-between gap-4 shadow-none ${
                  isSelected
                    ? 'bg-accent/15 border-accent/60'
                    : 'bg-background/70 hover:bg-surface-secondary border-border'
                }`}
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap mb-1">
                    <span className="font-semibold text-foreground font-mono text-xs">
                      {model.model}
                    </span>
                    <Chip size="sm" color="accent" variant="soft" className="text-[10px] h-5 px-1.5">
                      {model.manufacturer}
                    </Chip>
                    {model.partNumber && (
                      <span className="text-[10px] font-mono text-muted">PN: {model.partNumber}</span>
                    )}
                    <Chip size="sm" variant="soft" className="text-[10px] uppercase font-mono h-5 px-1.5">
                      {model.signalCategory}
                    </Chip>
                    <Chip size="sm" color="warning" variant="soft" className="text-[10px] h-5 px-1.5">
                      {model.jacketRating}
                    </Chip>
                    {model.isCustom && (
                      <Chip size="sm" color="success" variant="soft" className="text-[10px] h-5 px-1.5">
                        Shop Custom
                      </Chip>
                    )}
                  </div>

                  <div className="text-foreground/90 text-xs font-medium truncate">
                    {model.fullName}
                  </div>
                  <div className="text-muted text-[11px] mt-0.5 line-clamp-1">
                    {model.gaugeOrConstruction} • {model.description}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                  {model.isCustom && (
                    <Button
                      isIconOnly
                      size="sm"
                      variant="ghost"
                      onPress={() => handleDeleteCustom(model.id)}
                      aria-label="Delete custom cable model"
                      className="h-7 w-7 min-w-7 text-muted hover:text-rose-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant={isSelected ? 'primary' : 'secondary'}
                    onPress={() => {
                      onSelectModel(model);
                      onClose();
                    }}
                    className="h-7 px-3 text-xs gap-1"
                  >
                    {isSelected ? (
                      <>
                        <Check className="w-3 h-3" /> Selected
                      </>
                    ) : (
                      'Use Model'
                    )}
                  </Button>
                </div>
              </Card>
            );
          })
        )}
      </div>
    </AppModal>
  );
};
