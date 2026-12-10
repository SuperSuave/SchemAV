import React from 'react';
import { ProjectTemplate, PROJECT_TEMPLATES } from '../data/templates';
import { X, FolderGit2, Check, ArrowRight } from 'lucide-react';

interface TemplatesModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectTemplate: (template: ProjectTemplate) => void;
}

export const TemplatesModal: React.FC<TemplatesModalProps> = ({
  isOpen,
  onClose,
  onSelectTemplate,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center z-50 p-4 select-none">
      <div className="bg-slate-900 border border-slate-800 rounded-lg max-w-3xl w-full max-h-[88vh] flex flex-col shadow-2xl text-slate-200">
        {/* Header */}
        <div className="px-5 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FolderGit2 className="w-4 h-4 text-sky-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Multi-Page AV Project Templates
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-200 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Templates Grid */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <p className="text-xs text-slate-400">
            Select an industry standard reference architecture to preload comprehensive multi-page
            schematics, cable runs, and signal routing topologies:
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {PROJECT_TEMPLATES.map((tmpl) => (
              <div
                key={tmpl.id}
                className="bg-slate-950 border border-slate-800 hover:border-sky-500/60 rounded-lg p-4 flex flex-col justify-between transition-all group shadow-sm hover:shadow-sky-500/5"
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <span className="text-[10px] font-mono text-sky-400 uppercase tracking-wider">
                      {tmpl.category}
                    </span>
                    <span className="text-[10px] text-slate-400 font-mono">
                      {tmpl.sheets.length} {tmpl.sheets.length === 1 ? 'Sheet' : 'Sheets'}
                    </span>
                  </div>

                  <h4 className="text-sm font-semibold text-slate-100 group-hover:text-sky-300 transition-colors mb-1.5">
                    {tmpl.name}
                  </h4>
                  <p className="text-xs text-slate-400 leading-relaxed mb-3">
                    {tmpl.description}
                  </p>

                  <div className="space-y-1 pt-2 border-t border-slate-850 text-[11px] text-slate-400 font-mono">
                    {tmpl.sheets.map((s) => (
                      <div key={s.id} className="flex items-center gap-2">
                        <span className="text-slate-400">{s.sheetNumber}:</span>
                        <span className="text-slate-300">{s.name}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="pt-4 mt-2">
                  <button
                    onClick={() => {
                      onSelectTemplate(tmpl);
                      onClose();
                    }}
                    className="w-full py-1.5 px-3 bg-slate-800 hover:bg-sky-600 hover:text-white text-slate-200 rounded text-xs font-medium transition-colors flex items-center justify-center gap-1.5"
                  >
                    <span>Load Project Template</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-800 flex items-center justify-end bg-slate-950/60">
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded text-xs font-medium"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};
