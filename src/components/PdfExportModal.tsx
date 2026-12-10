import React, { useState } from 'react';
import { CanvasSheet, ProjectMetadata } from '../types/cad';
import { exportProjectToPdf, PdfExportOptions } from '../utils/pdfExport';
import { X, FileDown, CheckSquare, Square, Layers, Sparkles } from 'lucide-react';

interface PdfExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  sheets: CanvasSheet[];
  metadata: ProjectMetadata;
  onUpdateMetadata: (meta: ProjectMetadata) => void;
}

export const PdfExportModal: React.FC<PdfExportModalProps> = ({
  isOpen,
  onClose,
  sheets,
  metadata,
  onUpdateMetadata,
}) => {
  if (!isOpen) return null;

  const [selectedSheetIds, setSelectedSheetIds] = useState<string[]>(
    sheets.map((s) => s.id)
  );
  const [includeCableSchedule, setIncludeCableSchedule] = useState(true);
  const [includeBom, setIncludeBom] = useState(true);
  const [pageSize, setPageSize] = useState<'a4' | 'a3'>('a4');
  const [isExporting, setIsExporting] = useState(false);

  // Form local state
  const [formMeta, setFormMeta] = useState<ProjectMetadata>(metadata);

  const toggleSheet = (id: string) => {
    if (selectedSheetIds.includes(id)) {
      if (selectedSheetIds.length > 1) {
        setSelectedSheetIds(selectedSheetIds.filter((s) => s !== id));
      }
    } else {
      setSelectedSheetIds([...selectedSheetIds, id]);
    }
  };

  const handleExport = () => {
    setIsExporting(true);
    onUpdateMetadata(formMeta);

    setTimeout(() => {
      try {
        const options: PdfExportOptions = {
          sheetIds: selectedSheetIds,
          includeCableSchedule,
          includeBom,
          pageSize,
          orientation: 'landscape',
        };
        exportProjectToPdf(sheets, formMeta, options);
        onClose();
      } catch (err) {
        console.error('PDF export failed', err);
      } finally {
        setIsExporting(false);
      }
    }, 150);
  };

  return (
    <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center z-50 p-4 select-none">
      <div className="bg-slate-900 border border-slate-800 rounded-lg max-w-2xl w-full max-h-[90vh] flex flex-col shadow-2xl text-slate-200">
        {/* Header */}
        <div className="px-5 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileDown className="w-4 h-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Export Professional AV Documentation PDF
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-200 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Section 1: Title Block Engineering Information */}
          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Drawing Title Block Information
            </h4>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="text-[10px] text-slate-400 block mb-1">
                  PROJECT TITLE
                </label>
                <input
                  type="text"
                  value={formMeta.name}
                  onChange={(e) => setFormMeta({ ...formMeta, name: e.target.value })}
                  className="w-full bg-slate-950 text-slate-200 px-2.5 py-1.5 rounded border border-slate-800"
                />
              </div>

              <div>
                <label className="text-[10px] text-slate-400 block mb-1">CLIENT</label>
                <input
                  type="text"
                  value={formMeta.client}
                  onChange={(e) => setFormMeta({ ...formMeta, client: e.target.value })}
                  className="w-full bg-slate-950 text-slate-200 px-2.5 py-1.5 rounded border border-slate-800"
                />
              </div>

              <div>
                <label className="text-[10px] text-slate-400 block mb-1">
                  LOCATION / ROOM
                </label>
                <input
                  type="text"
                  value={formMeta.location}
                  onChange={(e) =>
                    setFormMeta({ ...formMeta, location: e.target.value })
                  }
                  className="w-full bg-slate-950 text-slate-200 px-2.5 py-1.5 rounded border border-slate-800"
                />
              </div>

              <div>
                <label className="text-[10px] text-slate-400 block mb-1">
                  SYSTEM ENGINEER
                </label>
                <input
                  type="text"
                  value={formMeta.engineer}
                  onChange={(e) =>
                    setFormMeta({ ...formMeta, engineer: e.target.value })
                  }
                  className="w-full bg-slate-950 text-slate-200 px-2.5 py-1.5 rounded border border-slate-800"
                />
              </div>

              <div>
                <label className="text-[10px] text-slate-400 block mb-1">
                  ENGINEERING FIRM
                </label>
                <input
                  type="text"
                  value={formMeta.company}
                  onChange={(e) =>
                    setFormMeta({ ...formMeta, company: e.target.value })
                  }
                  className="w-full bg-slate-950 text-slate-200 px-2.5 py-1.5 rounded border border-slate-800"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">
                    REVISION
                  </label>
                  <input
                    type="text"
                    value={formMeta.revision}
                    onChange={(e) =>
                      setFormMeta({ ...formMeta, revision: e.target.value })
                    }
                    className="w-full bg-slate-950 text-slate-200 px-2.5 py-1.5 rounded border border-slate-800 font-mono"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">DATE</label>
                  <input
                    type="date"
                    value={formMeta.date}
                    onChange={(e) =>
                      setFormMeta({ ...formMeta, date: e.target.value })
                    }
                    className="w-full bg-slate-950 text-slate-200 px-2 py-1.5 rounded border border-slate-800 font-mono text-[11px]"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Section 2: Sheets Selection */}
          <div className="space-y-2 pt-2 border-t border-slate-800">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Select Drawing Sheets to Include
            </h4>

            <div className="space-y-1.5 max-h-36 overflow-y-auto bg-slate-950 p-2.5 rounded border border-slate-800">
              {sheets.map((sheet) => {
                const isChecked = selectedSheetIds.includes(sheet.id);
                return (
                  <div
                    key={sheet.id}
                    onClick={() => toggleSheet(sheet.id)}
                    className="flex items-center gap-2 p-1.5 rounded hover:bg-slate-900 cursor-pointer text-xs transition-colors"
                  >
                    {isChecked ? (
                      <CheckSquare className="w-4 h-4 text-sky-400" />
                    ) : (
                      <Square className="w-4 h-4 text-slate-600" />
                    )}
                    <span className="font-mono text-[11px] text-slate-400">
                      {sheet.sheetNumber}
                    </span>
                    <span className="text-slate-200 font-medium">{sheet.name}</span>
                    <span className="text-[11px] text-slate-500">
                      ({sheet.devices.length} devices, {sheet.cables.length} cables)
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Section 3: Appendices & Format */}
          <div className="space-y-2 pt-2 border-t border-slate-800 text-xs">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Documentation Schedules &amp; Layout
            </h4>

            <div className="grid grid-cols-2 gap-3">
              <label
                onClick={() => setIncludeCableSchedule(!includeCableSchedule)}
                className="flex items-center gap-2 p-2 rounded bg-slate-950 border border-slate-800 hover:border-slate-700 cursor-pointer"
              >
                {includeCableSchedule ? (
                  <CheckSquare className="w-4 h-4 text-sky-400" />
                ) : (
                  <Square className="w-4 h-4 text-slate-600" />
                )}
                <div>
                  <span className="font-medium text-slate-200 block">
                    Include Cable Schedule Sheet
                  </span>
                  <span className="text-[10px] text-slate-500 block">
                    Wire run list with tags &amp; distances
                  </span>
                </div>
              </label>

              <label
                onClick={() => setIncludeBom(!includeBom)}
                className="flex items-center gap-2 p-2 rounded bg-slate-950 border border-slate-800 hover:border-slate-700 cursor-pointer"
              >
                {includeBom ? (
                  <CheckSquare className="w-4 h-4 text-sky-400" />
                ) : (
                  <Square className="w-4 h-4 text-slate-600" />
                )}
                <div>
                  <span className="font-medium text-slate-200 block">
                    Include Equipment BOM Sheet
                  </span>
                  <span className="text-[10px] text-slate-500 block">
                    Hardware schedule &amp; power loads
                  </span>
                </div>
              </label>
            </div>

            <div className="flex items-center gap-4 pt-1">
              <span className="text-slate-400">Paper Standard:</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPageSize('a4')}
                  className={`px-3 py-1 rounded text-xs font-medium border ${
                    pageSize === 'a4'
                      ? 'bg-sky-500/20 text-sky-300 border-sky-500/50'
                      : 'bg-slate-950 text-slate-400 border-slate-800'
                  }`}
                >
                  A4 Landscape (297 × 210 mm)
                </button>
                <button
                  type="button"
                  onClick={() => setPageSize('a3')}
                  className={`px-3 py-1 rounded text-xs font-medium border ${
                    pageSize === 'a3'
                      ? 'bg-sky-500/20 text-sky-300 border-sky-500/50'
                      : 'bg-slate-950 text-slate-400 border-slate-800'
                  }`}
                >
                  A3 Tabloid / Ledger (420 × 297 mm)
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-800 flex items-center justify-between bg-slate-950/60">
          <span className="text-xs text-slate-400">
            Exporting {selectedSheetIds.length + (includeCableSchedule ? 1 : 0) + (includeBom ? 1 : 0)} Total Pages
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-4 py-1.5 text-xs text-slate-400 hover:text-slate-200"
            >
              Cancel
            </button>
            <button
              onClick={handleExport}
              disabled={isExporting}
              className="px-4 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded text-xs font-medium flex items-center gap-1.5 shadow-sm disabled:opacity-50"
            >
              <FileDown className="w-3.5 h-3.5" />
              <span>{isExporting ? 'Generating PDF...' : 'Download PDF Package'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
