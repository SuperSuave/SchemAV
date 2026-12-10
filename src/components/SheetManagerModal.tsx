import React, { useState } from 'react';
import { CanvasSheet } from '../types/cad';
import {
  X,
  Layers,
  Edit2,
  Trash2,
  Copy,
  Plus,
  ArrowUp,
  ArrowDown,
  Check,
  FileSpreadsheet,
  AlertCircle,
  ExternalLink,
} from 'lucide-react';

interface SheetManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  sheets: CanvasSheet[];
  activeSheetId: string;
  onSelectSheet: (id: string) => void;
  onUpdateSheets: (sheets: CanvasSheet[]) => void;
  onAddSheet: () => void;
}

export const SheetManagerModal: React.FC<SheetManagerModalProps> = ({
  isOpen,
  onClose,
  sheets,
  activeSheetId,
  onSelectSheet,
  onUpdateSheets,
  onAddSheet,
}) => {
  if (!isOpen) return null;

  // Local copy of sheets to edit
  const [localSheets, setLocalSheets] = useState<CanvasSheet[]>(() =>
    sheets.map((s) => ({ ...s }))
  );
  const [selectedEditId, setSelectedEditId] = useState<string>(activeSheetId);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const selectedSheet =
    localSheets.find((s) => s.id === selectedEditId) || localSheets[0];

  const handleUpdateField = (
    field: keyof CanvasSheet,
    value: string
  ) => {
    setLocalSheets((prev) =>
      prev.map((s) => (s.id === selectedEditId ? { ...s, [field]: value } : s))
    );
  };

  const handleMoveSheet = (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= localSheets.length) return;

    const updated = [...localSheets];
    const [moved] = updated.splice(index, 1);
    updated.splice(targetIndex, 0, moved);
    setLocalSheets(updated);
  };

  const handleDuplicateSheet = (sheet: CanvasSheet) => {
    const nextNum = `AV-${String(localSheets.length + 101)}`;
    const newSheet: CanvasSheet = {
      ...sheet,
      id: `sheet-${Date.now()}`,
      name: `${sheet.name} (Copy)`,
      sheetNumber: nextNum,
      // Clone devices and cables with unique IDs
      devices: sheet.devices.map((d) => ({
        ...d,
        id: `${d.id}-dup-${Math.floor(Math.random() * 1000)}`,
        x: d.x + 40,
        y: d.y + 40,
      })),
      cables: sheet.cables.map((c) => ({
        ...c,
        id: `cbl-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      })),
      annotations: [],
    };

    const nextSheets = [...localSheets, newSheet];
    setLocalSheets(nextSheets);
    setSelectedEditId(newSheet.id);
  };

  const handleDeleteSheet = (id: string) => {
    if (localSheets.length <= 1) return; // Prevent deleting the last sheet

    const nextSheets = localSheets.filter((s) => s.id !== id);
    setLocalSheets(nextSheets);
    setDeleteConfirmId(null);

    if (selectedEditId === id) {
      setSelectedEditId(nextSheets[0].id);
    }
  };

  const handleSaveAndApply = () => {
    onUpdateSheets(localSheets);
    if (selectedEditId !== activeSheetId) {
      onSelectSheet(selectedEditId);
    }
    onClose();
  };

  const handleAddNew = () => {
    const nextNum = `AV-${String(localSheets.length + 101)}`;
    const newSheet: CanvasSheet = {
      id: `sheet-${Date.now()}`,
      name: `Sheet ${localSheets.length + 1}`,
      sheetNumber: nextNum,
      description: 'New drawing layout workspace',
      devices: [],
      cables: [],
      annotations: [],
    };
    const updated = [...localSheets, newSheet];
    setLocalSheets(updated);
    setSelectedEditId(newSheet.id);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-700/80 rounded-xl w-full max-w-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh] text-slate-100 animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-sky-500/10 border border-sky-400/30 flex items-center justify-center text-sky-400">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
                Manage & Edit Drawing Sheets
                <span className="text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono">
                  {localSheets.length} {localSheets.length === 1 ? 'Sheet' : 'Sheets'}
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                Rename, reorder, duplicate, or configure drawing sheet numbers and properties
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-200 p-1.5 rounded-lg hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body: Left column (Sheet List & Reorder) + Right column (Selected Sheet Editor) */}
        <div className="flex-1 overflow-hidden grid grid-cols-1 md:grid-cols-5 divide-y md:divide-y-0 md:divide-x divide-slate-800">
          {/* Left Column: Sheet List (2 cols) */}
          <div className="md:col-span-2 p-4 bg-slate-950/40 flex flex-col h-full overflow-hidden">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold text-slate-300 uppercase tracking-wider font-mono">
                Drawing Sheets
              </span>
              <button
                type="button"
                onClick={handleAddNew}
                className="text-xs text-sky-400 hover:text-sky-300 flex items-center gap-1 font-medium bg-sky-950/60 hover:bg-sky-900/60 px-2 py-1 rounded border border-sky-800/60 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Sheet</span>
              </button>
            </div>

            <div className="space-y-1.5 overflow-y-auto flex-1 pr-1">
              {localSheets.map((sheet, index) => {
                const isSelected = sheet.id === selectedEditId;
                const isCurrentlyActive = sheet.id === activeSheetId;

                return (
                  <div
                    key={sheet.id}
                    onClick={() => setSelectedEditId(sheet.id)}
                    className={`p-2.5 rounded-lg border text-left cursor-pointer transition-all flex items-center justify-between group ${
                      isSelected
                        ? 'bg-sky-500/15 border-sky-500/50 shadow-xs'
                        : 'bg-slate-900/80 border-slate-800 hover:bg-slate-850 hover:border-slate-700'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 mb-0.5">
                        <span className="font-mono text-xs font-bold text-sky-400">
                          {sheet.sheetNumber}
                        </span>
                        {isCurrentlyActive && (
                          <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 font-semibold border border-emerald-500/30">
                            Active
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-200 truncate font-medium">
                        {sheet.name}
                      </div>
                      <div className="text-[10px] text-slate-400 flex items-center gap-2 mt-0.5 font-mono">
                        <span>{sheet.devices.length} devs</span>
                        <span>•</span>
                        <span>{sheet.cables.length} cables</span>
                      </div>
                    </div>

                    {/* Move Up / Move Down buttons */}
                    <div className="flex flex-col gap-0.5 ml-2 opacity-60 group-hover:opacity-100 transition-opacity">
                      <button
                        type="button"
                        disabled={index === 0}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleMoveSheet(index, 'up');
                        }}
                        className="p-1 text-slate-400 hover:text-white disabled:opacity-20 disabled:hover:text-slate-400 rounded hover:bg-slate-800"
                        title="Move Up"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={index === localSheets.length - 1}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleMoveSheet(index, 'down');
                        }}
                        className="p-1 text-slate-400 hover:text-white disabled:opacity-20 disabled:hover:text-slate-400 rounded hover:bg-slate-800"
                        title="Move Down"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Column: Selected Sheet Editor (3 cols) */}
          <div className="md:col-span-3 p-5 overflow-y-auto space-y-4 flex flex-col justify-between">
            {selectedSheet ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                  <div>
                    <span className="text-xs font-mono text-sky-400 font-bold">
                      {selectedSheet.sheetNumber}
                    </span>
                    <h3 className="text-sm font-semibold text-slate-100">
                      Edit Sheet Properties
                    </h3>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleDuplicateSheet(selectedSheet)}
                      className="px-2.5 py-1 text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 rounded border border-slate-700 flex items-center gap-1 transition-colors"
                      title="Duplicate this sheet"
                    >
                      <Copy className="w-3.5 h-3.5 text-sky-400" />
                      <span>Duplicate</span>
                    </button>
                    {localSheets.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmId(selectedSheet.id)}
                        className="px-2.5 py-1 text-xs bg-rose-950/40 hover:bg-rose-900/60 text-rose-300 rounded border border-rose-800/60 flex items-center gap-1 transition-colors"
                        title="Delete this sheet"
                      >
                        <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                        <span>Delete</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Delete Confirmation Banner */}
                {deleteConfirmId === selectedSheet.id && (
                  <div className="p-3 bg-rose-950/60 border border-rose-500/50 rounded-lg text-xs space-y-2 text-rose-200">
                    <div className="flex items-center gap-2 font-medium">
                      <AlertCircle className="w-4 h-4 text-rose-400" />
                      <span>Are you sure you want to delete {selectedSheet.sheetNumber} ({selectedSheet.name})?</span>
                    </div>
                    <p className="text-[11px] text-rose-300">
                      This will remove all {selectedSheet.devices.length} placed equipment and {selectedSheet.cables.length} cables on this sheet.
                    </p>
                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmId(null)}
                        className="px-2 py-1 bg-slate-800 text-slate-300 rounded text-xs hover:bg-slate-700"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteSheet(selectedSheet.id)}
                        className="px-3 py-1 bg-rose-600 hover:bg-rose-500 text-white rounded text-xs font-semibold"
                      >
                        Yes, Delete Sheet
                      </button>
                    </div>
                  </div>
                )}

                {/* Sheet Number Input */}
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Drawing Sheet Number (Dwg No.)
                  </label>
                  <input
                    type="text"
                    value={selectedSheet.sheetNumber}
                    onChange={(e) => handleUpdateField('sheetNumber', e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 font-mono focus:border-sky-500 focus:outline-hidden"
                    placeholder="e.g. AV-101 or AUD-01"
                  />
                  <span className="text-[10px] text-slate-500 mt-0.5 block">
                    Used for cross-sheet references, destination chevrons, and PDF sheet index
                  </span>
                </div>

                {/* Sheet Title / Name Input */}
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Sheet Title / System Name
                  </label>
                  <input
                    type="text"
                    value={selectedSheet.name}
                    onChange={(e) => handleUpdateField('name', e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-hidden"
                    placeholder="e.g. Video & MTR Ingest Distribution"
                  />
                </div>

                {/* Sheet Description */}
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Description & Scope
                  </label>
                  <textarea
                    rows={3}
                    value={selectedSheet.description || ''}
                    onChange={(e) => handleUpdateField('description', e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 focus:border-sky-500 focus:outline-hidden"
                    placeholder="Brief description of the subsystem schematic displayed on this sheet..."
                  />
                </div>

                {/* Sheet Inventory Summary */}
                <div className="p-3 bg-slate-950 rounded-lg border border-slate-800 text-xs">
                  <div className="font-medium text-slate-300 mb-1.5 flex items-center justify-between">
                    <span>Sheet Schematic Inventory</span>
                    <span className="font-mono text-sky-400 text-[11px]">
                      {selectedSheet.id === activeSheetId ? 'Currently Open' : 'Background Sheet'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 font-mono text-[11px] text-slate-400">
                    <div className="p-2 bg-slate-900 rounded border border-slate-800">
                      <div className="text-slate-500 text-[9px] uppercase">Devices</div>
                      <div className="text-base font-bold text-slate-200">
                        {selectedSheet.devices.length}
                      </div>
                    </div>
                    <div className="p-2 bg-slate-900 rounded border border-slate-800">
                      <div className="text-slate-500 text-[9px] uppercase">Cables</div>
                      <div className="text-base font-bold text-slate-200">
                        {selectedSheet.cables.length}
                      </div>
                    </div>
                    <div className="p-2 bg-slate-900 rounded border border-slate-800">
                      <div className="text-slate-500 text-[9px] uppercase">Notes</div>
                      <div className="text-base font-bold text-slate-200">
                        {selectedSheet.annotations.length}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-center py-12 text-slate-500 text-xs">
                Select a sheet to edit its properties
              </div>
            )}

            {/* Quick Action to switch to this sheet */}
            {selectedSheet && selectedSheet.id !== activeSheetId && (
              <button
                type="button"
                onClick={() => {
                  onUpdateSheets(localSheets);
                  onSelectSheet(selectedSheet.id);
                  onClose();
                }}
                className="w-full mt-3 py-2 bg-slate-800 hover:bg-slate-750 text-sky-300 rounded-lg border border-slate-700/80 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Switch Workspace to Sheet {selectedSheet.sheetNumber}</span>
              </button>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-800 bg-slate-950/80 flex items-center justify-between">
          <div className="text-xs text-slate-400">
            Total Sheets: <span className="font-mono text-slate-200">{localSheets.length}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-xs text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveAndApply}
              className="px-4 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-lg shadow-sm transition-colors flex items-center gap-1.5"
            >
              <Check className="w-4 h-4" />
              <span>Apply Changes</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
