import React, { useState } from 'react';
import { ProjectMetadata, RevisionEntry } from '../types/cad';
import {
  X,
  Building2,
  Calendar,
  User,
  MapPin,
  FileText,
  GitCommit,
  Plus,
  Trash2,
  Check,
  History,
  Layers,
  Sparkles,
} from 'lucide-react';

interface ProjectMetadataModalProps {
  isOpen: boolean;
  onClose: () => void;
  metadata: ProjectMetadata;
  onUpdateMetadata: (meta: ProjectMetadata) => void;
}

export const ProjectMetadataModal: React.FC<ProjectMetadataModalProps> = ({
  isOpen,
  onClose,
  metadata,
  onUpdateMetadata,
}) => {
  if (!isOpen) return null;

  // Local editable form state
  const [formMeta, setFormMeta] = useState<ProjectMetadata>(() => {
    const existingRevs = metadata.revisions && metadata.revisions.length > 0
      ? metadata.revisions
      : [
          {
            id: 'rev-init',
            rev: metadata.revision || 'Rev A',
            date: metadata.date || new Date().toISOString().slice(0, 10),
            description: 'Initial schematic release and signal flow design',
            approvedBy: metadata.engineer || 'Lead Engineer',
          },
        ];
    return {
      ...metadata,
      revisions: existingRevs,
    };
  });

  const [activeTab, setActiveTab] = useState<'info' | 'revisions'>('info');

  // New revision inline form
  const [newRevCode, setNewRevCode] = useState('');
  const [newRevDesc, setNewRevDesc] = useState('');
  const [newRevAuthor, setNewRevAuthor] = useState(metadata.engineer || '');
  const [newRevDate, setNewRevDate] = useState(new Date().toISOString().slice(0, 10));
  const [isAddingRev, setIsAddingRev] = useState(false);

  const handleAddRevision = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRevCode.trim()) return;

    const newEntry: RevisionEntry = {
      id: `rev-${Date.now()}`,
      rev: newRevCode.trim(),
      date: newRevDate || new Date().toISOString().slice(0, 10),
      description: newRevDesc.trim() || 'Engineering design update',
      approvedBy: newRevAuthor.trim() || formMeta.engineer || 'Engineer',
    };

    setFormMeta((prev) => ({
      ...prev,
      revision: newEntry.rev, // Set active revision to newly added one
      revisions: [newEntry, ...(prev.revisions || [])],
    }));

    setNewRevCode('');
    setNewRevDesc('');
    setIsAddingRev(false);
  };

  const handleDeleteRevision = (id: string) => {
    setFormMeta((prev) => {
      const nextRevs = (prev.revisions || []).filter((r) => r.id !== id);
      return {
        ...prev,
        revisions: nextRevs,
        // If the active revision was deleted, pick the top one
        revision: nextRevs[0] ? nextRevs[0].rev : prev.revision,
      };
    });
  };

  const handleSetActiveRevision = (revCode: string) => {
    setFormMeta((prev) => ({
      ...prev,
      revision: revCode,
    }));
  };

  const handleSave = () => {
    onUpdateMetadata(formMeta);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-700/80 rounded-xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh] text-slate-100 animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-sky-500/10 border border-sky-400/30 flex items-center justify-center text-sky-400">
              <FolderGit2Icon className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-100 flex items-center gap-2">
                Project Information & Revisions
                <span className="text-xs px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/30 font-mono font-normal">
                  {formMeta.revision}
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                Configure CAD schematic title block properties and engineering revision tracking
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

        {/* Tab Navigation */}
        <div className="flex border-b border-slate-800 bg-slate-950/30 px-5 pt-2 gap-4 text-xs font-medium">
          <button
            onClick={() => setActiveTab('info')}
            className={`pb-2.5 flex items-center gap-2 border-b-2 transition-colors ${
              activeTab === 'info'
                ? 'border-sky-500 text-sky-400 font-semibold'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Building2 className="w-4 h-4" />
            <span>Project & Client Details</span>
          </button>
          <button
            onClick={() => setActiveTab('revisions')}
            className={`pb-2.5 flex items-center gap-2 border-b-2 transition-colors ${
              activeTab === 'revisions'
                ? 'border-sky-500 text-sky-400 font-semibold'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <History className="w-4 h-4" />
            <span>Revision History ({formMeta.revisions?.length || 1})</span>
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {activeTab === 'info' ? (
            <div className="space-y-4">
              {/* Project Name */}
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Project Title / Name
                </label>
                <div className="relative">
                  <input
                    type="text"
                    value={formMeta.name}
                    onChange={(e) => setFormMeta({ ...formMeta, name: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-hidden focus:border-sky-500 focus:ring-1 focus:ring-sky-500"
                    placeholder="e.g. Global HQ Executive Boardroom AV Integration"
                  />
                </div>
              </div>

              {/* Grid 2x2 for Client & Company */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Client / Organization
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      value={formMeta.client}
                      onChange={(e) => setFormMeta({ ...formMeta, client: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-hidden focus:border-sky-500"
                      placeholder="e.g. Acme Enterprise Holdings"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Engineering Firm / Company
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      value={formMeta.company}
                      onChange={(e) => setFormMeta({ ...formMeta, company: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-hidden focus:border-sky-500"
                      placeholder="e.g. Apex Audiovisual Engineering"
                    />
                  </div>
                </div>
              </div>

              {/* Location & Engineer */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Job Location / Facility
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      value={formMeta.location}
                      onChange={(e) => setFormMeta({ ...formMeta, location: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-hidden focus:border-sky-500"
                      placeholder="e.g. Floor 42, Conference Suite A"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Lead Systems Engineer (CTS)
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      value={formMeta.engineer}
                      onChange={(e) => setFormMeta({ ...formMeta, engineer: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-hidden focus:border-sky-500"
                      placeholder="e.g. A. Medina, CTS-D"
                    />
                  </div>
                </div>
              </div>

              {/* Active Revision & Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Current Active Revision
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      value={formMeta.revision}
                      onChange={(e) => setFormMeta({ ...formMeta, revision: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 font-mono focus:outline-hidden focus:border-sky-500"
                      placeholder="e.g. Rev C"
                    />
                  </div>
                  <span className="text-[10px] text-slate-500 mt-1 block">
                    Displays in the CAD title block and sheet headers
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Drawing Release Date
                  </label>
                  <div className="relative">
                    <input
                      type="date"
                      value={formMeta.date}
                      onChange={(e) => setFormMeta({ ...formMeta, date: e.target.value })}
                      className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 font-mono focus:outline-hidden focus:border-sky-500"
                    />
                  </div>
                </div>
              </div>

              {/* Engineering Notes */}
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  General Engineering Notes & Specifications
                </label>
                <textarea
                  value={formMeta.notes}
                  onChange={(e) => setFormMeta({ ...formMeta, notes: e.target.value })}
                  rows={2}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-hidden focus:border-sky-500"
                  placeholder="e.g. All Cat6A runs shielded F/UTP. Dante primary network isolated on VLAN 20."
                />
              </div>

              {/* Live Title Block Preview Card */}
              <div className="p-3 bg-slate-950/80 rounded-lg border border-slate-800">
                <div className="text-[10px] font-mono text-slate-400 uppercase tracking-wider mb-2 flex items-center justify-between">
                  <span>CAD Title Block Preview</span>
                  <span className="text-sky-400">AVIXA / ANSI Standard</span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs border border-slate-800 p-2.5 rounded bg-slate-900/90 font-mono">
                  <div className="col-span-2 border-r border-slate-800 pr-2">
                    <div className="font-bold text-sky-300 truncate">{formMeta.company || 'APEX AV'}</div>
                    <div className="text-[10px] text-slate-300 font-sans truncate">{formMeta.name}</div>
                    <div className="text-[9.5px] text-slate-400 truncate">CLIENT: {formMeta.client || 'N/A'}</div>
                    <div className="text-[9.5px] text-slate-400 truncate">LOC: {formMeta.location || 'N/A'}</div>
                  </div>
                  <div className="pl-1 flex flex-col justify-between">
                    <div>
                      <div className="text-[9px] text-slate-500 uppercase">REV</div>
                      <div className="font-bold text-amber-300">{formMeta.revision}</div>
                    </div>
                    <div>
                      <div className="text-[9px] text-slate-500 uppercase">DATE</div>
                      <div className="text-[10px] text-slate-300">{formMeta.date}</div>
                    </div>
                    <div>
                      <div className="text-[9px] text-slate-500 uppercase">ENG</div>
                      <div className="text-[9.5px] text-slate-300 truncate">{formMeta.engineer}</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* Revisions Tab */
            <div className="space-y-4">
              {/* Revision Header & Add Button */}
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-semibold text-slate-200">
                    Engineering Revisions History
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Track drawing revisions, issued dates, change logs, and sign-offs.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAddingRev(true)}
                  className="px-2.5 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded text-xs font-medium flex items-center gap-1.5 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Revision</span>
                </button>
              </div>

              {/* Add Revision Form */}
              {isAddingRev && (
                <form
                  onSubmit={handleAddRevision}
                  className="p-3.5 bg-slate-950 rounded-lg border border-sky-500/40 space-y-3"
                >
                  <div className="text-xs font-semibold text-sky-300 flex items-center gap-1.5">
                    <GitCommit className="w-3.5 h-3.5" />
                    <span>New Revision Entry</span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-0.5">Revision (e.g. Rev D)</label>
                      <input
                        type="text"
                        required
                        value={newRevCode}
                        onChange={(e) => setNewRevCode(e.target.value)}
                        placeholder="Rev D"
                        className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-100 font-mono focus:border-sky-500 focus:outline-hidden"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-400 mb-0.5">Date</label>
                      <input
                        type="date"
                        value={newRevDate}
                        onChange={(e) => setNewRevDate(e.target.value)}
                        className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-xs text-slate-100 font-mono focus:border-sky-500 focus:outline-hidden"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-[10px] text-slate-400 mb-0.5">Approved By</label>
                      <input
                        type="text"
                        value={newRevAuthor}
                        onChange={(e) => setNewRevAuthor(e.target.value)}
                        placeholder="Engineer / CTS-D"
                        className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-hidden"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] text-slate-400 mb-0.5">Description of Changes</label>
                    <input
                      type="text"
                      required
                      value={newRevDesc}
                      onChange={(e) => setNewRevDesc(e.target.value)}
                      placeholder="e.g. Updated 70V ceiling speaker taps and Dante channel routing"
                      className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-hidden"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setIsAddingRev(false)}
                      className="px-2.5 py-1 text-xs text-slate-400 hover:text-slate-200"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-3 py-1 bg-sky-600 hover:bg-sky-500 text-white rounded text-xs font-medium"
                    >
                      Save Revision & Set Active
                    </button>
                  </div>
                </form>
              )}

              {/* Revisions Table */}
              <div className="border border-slate-800 rounded-lg overflow-hidden bg-slate-950">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-900/90 text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="py-2 px-3 font-medium">Rev</th>
                      <th className="py-2 px-3 font-medium">Date</th>
                      <th className="py-2 px-3 font-medium">Description of Changes</th>
                      <th className="py-2 px-3 font-medium">Approved</th>
                      <th className="py-2 px-3 font-medium text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 font-mono">
                    {(formMeta.revisions || []).map((rev) => {
                      const isActive = formMeta.revision === rev.rev;
                      return (
                        <tr
                          key={rev.id}
                          className={`hover:bg-slate-900/40 transition-colors ${
                            isActive ? 'bg-sky-950/20' : ''
                          }`}
                        >
                          <td className="py-2 px-3 font-bold text-sky-400">
                            {rev.rev}
                          </td>
                          <td className="py-2 px-3 text-slate-300 text-[11px]">
                            {rev.date}
                          </td>
                          <td className="py-2 px-3 font-sans text-slate-200 text-xs">
                            {rev.description}
                          </td>
                          <td className="py-2 px-3 font-sans text-slate-400 text-[11px]">
                            {rev.approvedBy}
                          </td>
                          <td className="py-2 px-3 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {isActive ? (
                                <span className="inline-flex items-center gap-1 text-[10px] bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded border border-emerald-500/30">
                                  <Check className="w-3 h-3" />
                                  Active
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleSetActiveRevision(rev.rev)}
                                  className="text-[10px] text-slate-400 hover:text-sky-300 hover:bg-slate-800 px-2 py-0.5 rounded transition-colors"
                                  title="Set as active revision"
                                >
                                  Set Active
                                </button>
                              )}
                              {(formMeta.revisions || []).length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteRevision(rev.id)}
                                  className="text-slate-500 hover:text-rose-400 p-1 rounded"
                                  title="Delete revision entry"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-800 bg-slate-950/80 flex items-center justify-between">
          <div className="text-xs text-slate-400 flex items-center gap-1.5">
            <span className="font-mono text-slate-500">Current Rev:</span>
            <span className="font-mono font-bold text-sky-400">{formMeta.revision}</span>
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
              onClick={handleSave}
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

function FolderGit2Icon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d="M9 20H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2v5" />
      <circle cx="13" cy="12" r="2" />
      <path d="M18 19c-2.8 0-5-2.2-5-5v8" />
      <circle cx="18" cy="19" r="2" />
    </svg>
  );
}
