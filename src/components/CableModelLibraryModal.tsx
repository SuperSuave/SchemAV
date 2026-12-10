import React, { useState } from 'react';
import { SignalCategory } from '../types/cad';
import { CableModel, getAllCableModels, saveCustomCableModel, deleteCustomCableModel } from '../data/cableLibrary';
import { X, Search, Plus, Trash2, Check, Cable, Layers, ShieldCheck, Tag } from 'lucide-react';

interface CableModelLibraryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectModel: (model: CableModel) => void;
  initialCategory?: SignalCategory;
  selectedModelId?: string;
}

export const CableModelLibraryModal: React.FC<CableModelLibraryModalProps> = ({
  isOpen,
  onClose,
  onSelectModel,
  initialCategory,
  selectedModelId,
}) => {
  if (!isOpen) return null;

  const [models, setModels] = useState<CableModel[]>(getAllCableModels());
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>(initialCategory || 'all');
  const [manufacturerFilter, setManufacturerFilter] = useState<string>('all');
  const [isAddingCustom, setIsAddingCustom] = useState(false);

  // New Custom Model form state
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

  const manufacturers = Array.from(new Set(models.map((m) => m.manufacturer))).sort();

  const filteredModels = models.filter((m) => {
    const matchesSearch =
      m.model.toLowerCase().includes(searchTerm.toLowerCase()) ||
      m.manufacturer.toLowerCase().includes(searchTerm.toLowerCase()) ||
      m.fullName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (m.partNumber && m.partNumber.toLowerCase().includes(searchTerm.toLowerCase())) ||
      m.description.toLowerCase().includes(searchTerm.toLowerCase()) ||
      m.gaugeOrConstruction.toLowerCase().includes(searchTerm.toLowerCase());

    const matchesCategory = categoryFilter === 'all' || m.signalCategory === categoryFilter;
    const matchesMfr = manufacturerFilter === 'all' || m.manufacturer === manufacturerFilter;

    return matchesSearch && matchesCategory && matchesMfr;
  });

  const handleSaveCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newModel.model || !newModel.manufacturer) return;

    const full =
      newModel.fullName || `${newModel.manufacturer} ${newModel.model} ${newModel.gaugeOrConstruction || ''}`.trim();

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

    const updated = saveCustomCableModel(created);
    setModels(updated);
    setIsAddingCustom(false);
    onSelectModel(created);
    onClose();
  };

  const handleDeleteCustom = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const updated = deleteCustomCableModel(id);
    setModels(updated);
  };

  return (
    <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center z-50 p-4 select-none">
      <div className="bg-slate-900 border border-slate-800 rounded-lg max-w-4xl w-full max-h-[85vh] flex flex-col shadow-2xl text-slate-200">
        {/* Header */}
        <div className="px-5 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Cable className="w-4 h-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              AV Cable Model Library
            </h3>
            <span className="text-[11px] font-mono text-slate-400 bg-slate-800 px-2 py-0.5 rounded">
              {models.length} models
            </span>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-200 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search & Filter Toolbar */}
        <div className="p-4 border-b border-slate-800 bg-slate-950/40 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 flex-1 min-w-[240px]">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search model (e.g. 2183P, 1505A, L-4E6S, Cat6A)..."
                className="w-full bg-slate-950 text-slate-200 pl-8 pr-3 py-1.5 rounded border border-slate-800 focus:border-sky-500 text-xs"
              />
            </div>

            {/* Manufacturer filter */}
            <select
              value={manufacturerFilter}
              onChange={(e) => setManufacturerFilter(e.target.value)}
              className="bg-slate-950 text-slate-300 border border-slate-800 rounded px-2.5 py-1.5 text-xs"
            >
              <option value="all">All Brands ({manufacturers.length})</option>
              {manufacturers.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>

            {/* Signal filter */}
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="bg-slate-950 text-slate-300 border border-slate-800 rounded px-2.5 py-1.5 text-xs capitalize"
            >
              <option value="all">All Signals</option>
              <option value="video">Video / SDI</option>
              <option value="network">Network / Cat6A</option>
              <option value="audio-line">Line Audio</option>
              <option value="audio-mic">Microphone</option>
              <option value="audio-speaker">Speaker</option>
              <option value="dante">Dante AoIP</option>
              <option value="control">Control / RS-232</option>
              <option value="usb">USB</option>
              <option value="power">Power</option>
            </select>
          </div>

          <button
            onClick={() => setIsAddingCustom(!isAddingCustom)}
            className="px-3 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded text-xs font-medium flex items-center gap-1.5 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Shop Cable Model</span>
          </button>
        </div>

        {/* Custom Model Form */}
        {isAddingCustom && (
          <form
            onSubmit={handleSaveCustom}
            className="p-4 bg-slate-950/70 border-b border-sky-900/40 text-xs space-y-3"
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold text-sky-400 text-xs flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5" /> New Shop Standard Cable Model
              </span>
              <button
                type="button"
                onClick={() => setIsAddingCustom(false)}
                className="text-slate-400 hover:text-slate-200 text-xs"
              >
                Cancel
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[10px] text-slate-400 block mb-1">
                  MANUFACTURER *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Belden, Canare, West Penn"
                  value={newModel.manufacturer}
                  onChange={(e) => setNewModel({ ...newModel, manufacturer: e.target.value })}
                  className="w-full bg-slate-900 text-slate-200 px-2.5 py-1.5 rounded border border-slate-700"
                />
              </div>

              <div>
                <label className="text-[10px] text-slate-400 block mb-1">
                  MODEL NUMBER / SERIES *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. 2183P, 1505A, L-4E6S"
                  value={newModel.model}
                  onChange={(e) => setNewModel({ ...newModel, model: e.target.value })}
                  className="w-full bg-slate-900 text-slate-200 px-2.5 py-1.5 rounded border border-slate-700 font-mono"
                />
              </div>

              <div>
                <label className="text-[10px] text-slate-400 block mb-1">
                  SKU / PART NUMBER
                </label>
                <input
                  type="text"
                  placeholder="e.g. 2183P 0101000"
                  value={newModel.partNumber}
                  onChange={(e) => setNewModel({ ...newModel, partNumber: e.target.value })}
                  className="w-full bg-slate-900 text-slate-200 px-2.5 py-1.5 rounded border border-slate-700 font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[10px] text-slate-400 block mb-1">
                  SIGNAL CATEGORY
                </label>
                <select
                  value={newModel.signalCategory}
                  onChange={(e) =>
                    setNewModel({ ...newModel, signalCategory: e.target.value as SignalCategory })
                  }
                  className="w-full bg-slate-900 text-slate-200 px-2.5 py-1.5 rounded border border-slate-700"
                >
                  <option value="video">Video</option>
                  <option value="network">Network</option>
                  <option value="audio-line">Line Audio</option>
                  <option value="audio-mic">Microphone</option>
                  <option value="audio-speaker">Speaker</option>
                  <option value="dante">Dante AoIP</option>
                  <option value="control">Control</option>
                  <option value="usb">USB</option>
                  <option value="power">Power</option>
                </select>
              </div>

              <div>
                <label className="text-[10px] text-slate-400 block mb-1">
                  JACKET FLAME RATING
                </label>
                <select
                  value={newModel.jacketRating}
                  onChange={(e) =>
                    setNewModel({
                      ...newModel,
                      jacketRating: e.target.value as CableModel['jacketRating'],
                    })
                  }
                  className="w-full bg-slate-900 text-slate-200 px-2.5 py-1.5 rounded border border-slate-700"
                >
                  <option value="CMP (Plenum)">CMP (Plenum)</option>
                  <option value="CMR (Riser)">CMR (Riser)</option>
                  <option value="LSZH">LSZH</option>
                  <option value="Direct Burial">Direct Burial</option>
                  <option value="PVC / Flexible">PVC / Flexible</option>
                </select>
              </div>

              <div>
                <label className="text-[10px] text-slate-400 block mb-1">
                  GAUGE &amp; SHIELDING CONSTRUCTION
                </label>
                <input
                  type="text"
                  placeholder="e.g. 23 AWG 4-Pair F/UTP Shielded"
                  value={newModel.gaugeOrConstruction}
                  onChange={(e) =>
                    setNewModel({ ...newModel, gaugeOrConstruction: e.target.value })
                  }
                  className="w-full bg-slate-900 text-slate-200 px-2.5 py-1.5 rounded border border-slate-700"
                />
              </div>
            </div>

            <div>
              <label className="text-[10px] text-slate-400 block mb-1">
                DESCRIPTION &amp; TYPICAL APPLICATION
              </label>
              <input
                type="text"
                placeholder="e.g. Standard shop spool for all boardroom HDBaseT video runs"
                value={newModel.description}
                onChange={(e) => setNewModel({ ...newModel, description: e.target.value })}
                className="w-full bg-slate-900 text-slate-200 px-2.5 py-1.5 rounded border border-slate-700"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsAddingCustom(false)}
                className="px-3 py-1 bg-slate-800 text-slate-300 rounded hover:bg-slate-700 text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3 py-1 bg-sky-600 hover:bg-sky-500 text-white rounded font-medium text-xs shadow-sm"
              >
                Save &amp; Select Model
              </button>
            </div>
          </form>
        )}

        {/* Model Cards / List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {filteredModels.length === 0 ? (
            <div className="text-center py-12 text-slate-500 text-xs">
              No cable models found matching your search.
            </div>
          ) : (
            filteredModels.map((model) => {
              const isSelected = selectedModelId === model.id;
              return (
                <div
                  key={model.id}
                  onClick={() => {
                    onSelectModel(model);
                    onClose();
                  }}
                  className={`p-3 rounded-lg border transition-all cursor-pointer flex items-center justify-between gap-4 ${
                    isSelected
                      ? 'bg-sky-950/40 border-sky-500/60 shadow-xs'
                      : 'bg-slate-950/60 hover:bg-slate-850/80 border-slate-800/80 hover:border-slate-700'
                  }`}
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <span className="font-semibold text-slate-100 font-mono text-xs">
                        {model.model}
                      </span>
                      <span className="text-[11px] font-medium text-sky-400 bg-sky-950/60 border border-sky-800/40 px-2 py-0.2 rounded">
                        {model.manufacturer}
                      </span>
                      {model.partNumber && (
                        <span className="text-[10px] font-mono text-slate-400">
                          PN: {model.partNumber}
                        </span>
                      )}
                      <span className="text-[10px] uppercase font-mono px-1.5 py-0.2 rounded bg-slate-800 text-slate-300">
                        {model.signalCategory}
                      </span>
                      <span className="text-[10px] text-amber-400/90 bg-amber-950/40 border border-amber-900/30 px-1.5 py-0.2 rounded">
                        {model.jacketRating}
                      </span>
                      {model.isCustom && (
                        <span className="text-[10px] text-teal-400 bg-teal-950/50 border border-teal-800/40 px-1.5 py-0.2 rounded">
                          Shop Custom
                        </span>
                      )}
                    </div>

                    <div className="text-slate-300 text-xs font-medium truncate">
                      {model.fullName}
                    </div>

                    <div className="text-slate-400 text-[11px] mt-0.5 line-clamp-1">
                      {model.gaugeOrConstruction} • {model.description}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {model.isCustom && (
                      <button
                        onClick={(e) => handleDeleteCustom(model.id, e)}
                        title="Delete custom model"
                        className="p-1 text-slate-500 hover:text-rose-400 hover:bg-rose-950/30 rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      className={`px-3 py-1 rounded text-xs font-medium flex items-center gap-1 transition-colors ${
                        isSelected
                          ? 'bg-sky-600 text-white'
                          : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
                      }`}
                    >
                      {isSelected ? (
                        <>
                          <Check className="w-3 h-3" /> Selected
                        </>
                      ) : (
                        'Use Model'
                      )}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400 bg-slate-950/60">
          <span>
            Showing {filteredModels.length} of {models.length} pro AV models
          </span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded text-xs font-medium"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
