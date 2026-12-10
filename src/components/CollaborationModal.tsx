import React, { useState } from 'react';
import { CanvasSheet, ProjectMetadata, AnnotationPin } from '../types/cad';
import {
  X,
  Share2,
  Download,
  Upload,
  CheckCircle2,
  Award,
  MessageSquare,
  FileJson,
  Copy,
  Check,
} from 'lucide-react';

interface CollaborationModalProps {
  isOpen: boolean;
  onClose: () => void;
  sheets: CanvasSheet[];
  metadata: ProjectMetadata;
  onImportProject: (sheets: CanvasSheet[], metadata: ProjectMetadata) => void;
  onResolveAnnotation: (pinId: string) => void;
}

export const CollaborationModal: React.FC<CollaborationModalProps> = ({
  isOpen,
  onClose,
  sheets,
  metadata,
  onImportProject,
  onResolveAnnotation,
}) => {
  if (!isOpen) return null;

  const [copiedJson, setCopiedJson] = useState(false);
  const [stampSigned, setStampSigned] = useState(false);
  const [engineerSignee, setEngineerSignee] = useState(metadata.engineer || 'A. Medina, CTS-D');

  const allAnnotations = sheets.flatMap((s) =>
    s.annotations.map((a) => ({ ...a, sheetName: s.name, sheetNumber: s.sheetNumber }))
  );

  // Export full JSON bundle
  const handleExportJson = () => {
    const bundle = {
      version: '1.0.0',
      exportedAt: new Date().toISOString(),
      metadata,
      sheets,
    };

    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(bundle, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute(
      'download',
      `${metadata.name.replace(/[^a-zA-Z0-9_-]/g, '_')}_SchemAV_Project.json`
    );
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  // Copy JSON to clipboard
  const handleCopyJson = () => {
    const bundle = {
      version: '1.0.0',
      exportedAt: new Date().toISOString(),
      metadata,
      sheets,
    };
    navigator.clipboard.writeText(JSON.stringify(bundle, null, 2));
    setCopiedJson(true);
    setTimeout(() => setCopiedJson(false), 2000);
  };

  // Import JSON bundle
  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const content = event.target?.result as string;
        const parsed = JSON.parse(content);
        if (parsed.sheets && parsed.metadata) {
          onImportProject(parsed.sheets, parsed.metadata);
          onClose();
        } else {
          alert('Invalid project file schema');
        }
      } catch (err) {
        console.error('Failed to import JSON', err);
        alert('Error parsing project JSON file');
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center z-50 p-4 select-none">
      <div className="bg-slate-900 border border-slate-800 rounded-lg max-w-3xl w-full max-h-[88vh] flex flex-col shadow-2xl text-slate-200">
        {/* Header */}
        <div className="px-5 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Share2 className="w-4 h-4 text-teal-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Project Collaboration &amp; Engineering Sign-Off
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
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* Section 1: File Bundle Sharing */}
          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-2">
              <FileJson className="w-3.5 h-3.5 text-sky-400" />
              <span>Project Exchange Bundle (.json)</span>
            </h4>
            <p className="text-xs text-slate-400">
              Export the entire multi-sheet CAD project including device placements, cable routes,
              engineering notes, and custom devices to share with team members:
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <button
                onClick={handleExportJson}
                className="px-3.5 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded text-xs font-medium flex items-center gap-1.5 transition-colors shadow-sm"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Project JSON</span>
              </button>

              <button
                onClick={handleCopyJson}
                className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded text-xs font-medium border border-slate-700 flex items-center gap-1.5 transition-colors"
              >
                {copiedJson ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Copied to Clipboard</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Project JSON</span>
                  </>
                )}
              </button>

              <label className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded text-xs font-medium border border-slate-700 flex items-center gap-1.5 transition-colors cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-teal-400" />
                <span>Import Project File</span>
                <input
                  type="file"
                  accept=".json"
                  onChange={handleFileImport}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {/* Section 2: Certified Engineering Sign-off Stamp */}
          <div className="pt-3 border-t border-slate-800 space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-2">
              <Award className="w-3.5 h-3.5 text-amber-400" />
              <span>Certified Engineering Submittal Stamp</span>
            </h4>

            <div className="bg-slate-950 p-4 rounded-lg border border-slate-800 flex flex-col md:flex-row items-center justify-between gap-4">
              <div className="space-y-1">
                <span className="text-xs font-semibold text-slate-200 block">
                  AVIXA CTS-D Professional Review Status
                </span>
                <p className="text-[11px] text-slate-400 max-w-md">
                  Digitally seal this wiring schematic and signal flow diagram for client submittal,
                  conduit raceway verification, and field installation.
                </p>

                <div className="flex items-center gap-2 pt-2 text-xs">
                  <span className="text-slate-400 text-[11px]">Signee:</span>
                  <input
                    type="text"
                    value={engineerSignee}
                    onChange={(e) => setEngineerSignee(e.target.value)}
                    className="bg-slate-900 border border-slate-800 rounded px-2 py-0.5 text-xs text-slate-200 font-medium"
                  />
                </div>
              </div>

              {/* Digital Stamp Graphic */}
              <div
                onClick={() => setStampSigned(!stampSigned)}
                className={`p-3 rounded-lg border-2 border-dashed flex flex-col items-center justify-center text-center cursor-pointer transition-all w-52 ${
                  stampSigned
                    ? 'border-emerald-500 bg-emerald-950/20 text-emerald-400'
                    : 'border-slate-700 hover:border-slate-500 bg-slate-900 text-slate-400'
                }`}
              >
                <Award className={`w-6 h-6 mb-1 ${stampSigned ? 'text-emerald-400' : 'text-slate-500'}`} />
                <span className="text-xs font-bold uppercase tracking-wider">
                  {stampSigned ? 'APPROVED FOR INSTALL' : 'CLICK TO SEAL'}
                </span>
                <span className="text-[9px] font-mono mt-0.5">
                  {stampSigned ? `${engineerSignee} · ${metadata.date}` : 'AV IXA / CTS-D Standard'}
                </span>
              </div>
            </div>
          </div>

          {/* Section 3: Review Annotations List */}
          <div className="pt-3 border-t border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-2">
                <MessageSquare className="w-3.5 h-3.5 text-sky-400" />
                <span>Design Review Comments ({allAnnotations.length})</span>
              </h4>
            </div>

            {allAnnotations.length === 0 ? (
              <p className="text-xs text-slate-500 italic">
                No review comments placed on the schematic canvas yet. Use the Note (C) tool in the
                toolbar to add markup pins.
              </p>
            ) : (
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {allAnnotations.map((pin) => (
                  <div
                    key={pin.id}
                    className="bg-slate-950 p-2.5 rounded border border-slate-850 flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className="font-semibold text-slate-200">{pin.author}</span>
                        <span className="text-[10px] text-slate-400 font-mono">
                          [{pin.sheetNumber} - {pin.sheetName}]
                        </span>
                        <span className="text-[10px] text-slate-400">{pin.createdAt}</span>
                      </div>
                      <p className="text-[11px] text-slate-300">{pin.comment}</p>
                    </div>

                    <button
                      onClick={() => onResolveAnnotation(pin.id)}
                      className="px-2.5 py-1 bg-slate-800 hover:bg-emerald-600 hover:text-white text-slate-300 rounded text-[11px] font-medium transition-colors flex items-center gap-1 shrink-0"
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      <span>Resolve</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-800 flex items-center justify-end bg-slate-950/60">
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
