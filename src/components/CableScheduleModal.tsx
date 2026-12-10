import React, { useState } from 'react';
import { CanvasSheet, CableConnection, PlacedDevice } from '../types/cad';
import {
  X,
  Download,
  Search,
  FileSpreadsheet,
  Filter,
  Ruler,
  Cable as CableIcon,
  Check,
  Edit2,
  Layers,
} from 'lucide-react';
import {
  getAllCableModels,
  CableModel,
  METERS_TO_FEET,
  FEET_TO_METERS,
} from '../data/cableLibrary';
import { CableModelLibraryModal } from './CableModelLibraryModal';

interface CableScheduleModalProps {
  isOpen: boolean;
  onClose: () => void;
  sheets: CanvasSheet[];
  activeSheetId: string;
  onUpdateCable?: (cableId: string, updates: Partial<CableConnection>) => void;
}

export const CableScheduleModal: React.FC<CableScheduleModalProps> = ({
  isOpen,
  onClose,
  sheets,
  activeSheetId,
  onUpdateCable,
}) => {
  if (!isOpen) return null;

  const [filterScope, setFilterScope] = useState<'current' | 'all'>('all');
  const [search, setSearch] = useState('');
  const [signalFilter, setSignalFilter] = useState<string>('all');
  const [unit, setUnit] = useState<'meters' | 'feet'>('meters');

  // Cable Library Modal for assigning model to a specific cable
  const [modelPickerTargetCableId, setModelPickerTargetCableId] = useState<string | null>(null);

  const targetSheets =
    filterScope === 'current'
      ? sheets.filter((s) => s.id === activeSheetId)
      : sheets;

  const allDevices = sheets.flatMap((s) => s.devices);
  const seenCableIds = new Set<string>();

  const cableRows = targetSheets.flatMap((sheet) =>
    sheet.cables.flatMap((cable) => {
      if (filterScope === 'all') {
        if (seenCableIds.has(cable.id)) return [];
        seenCableIds.add(cable.id);
      }

      const fromDev = allDevices.find((d) => d.id === cable.fromDeviceId);
      const toDev = allDevices.find((d) => d.id === cable.toDeviceId);
      const fromSheet = sheets.find(
        (s) => s.devices.some((d) => d.id === cable.fromDeviceId) || s.id === cable.fromSheetId
      );
      const toSheet = sheets.find(
        (s) => s.devices.some((d) => d.id === cable.toDeviceId) || s.id === cable.toSheetId
      );

      const fromPort = fromDev
        ? [...fromDev.inputs, ...fromDev.outputs].find((p) => p.id === cable.fromPortId)
        : null;
      const toPort = toDev
        ? [...toDev.inputs, ...toDev.outputs].find((p) => p.id === cable.toPortId)
        : null;

      const sheetDisplay =
        cable.isCrossSheet && fromSheet && toSheet
          ? `${fromSheet.sheetNumber} ➔ ${toSheet.sheetNumber}`
          : sheet.sheetNumber;

      return [
        {
          cable,
          sheetNumber: sheetDisplay,
          sheetName: sheet.name,
          fromDevName: fromDev ? fromDev.customName || fromDev.model : 'Unknown',
          fromLocation: fromDev?.location,
          fromPortName: fromPort ? fromPort.name : 'Unknown',
          toDevName: toDev ? toDev.customName || toDev.model : 'Unknown',
          toLocation: toDev?.location,
          toPortName: toPort ? toPort.name : 'Unknown',
        },
      ];
    })
  );

  const filteredRows = cableRows.filter((row) => {
    const matchesSearch =
      row.cable.cableIdTag.toLowerCase().includes(search.toLowerCase()) ||
      row.fromDevName.toLowerCase().includes(search.toLowerCase()) ||
      row.toDevName.toLowerCase().includes(search.toLowerCase()) ||
      (row.fromLocation && row.fromLocation.toLowerCase().includes(search.toLowerCase())) ||
      (row.toLocation && row.toLocation.toLowerCase().includes(search.toLowerCase())) ||
      (row.cable.cableType && row.cable.cableType.toLowerCase().includes(search.toLowerCase())) ||
      (row.cable.cableModelName && row.cable.cableModelName.toLowerCase().includes(search.toLowerCase())) ||
      (row.cable.cableManufacturer && row.cable.cableManufacturer.toLowerCase().includes(search.toLowerCase()));

    const matchesSignal =
      signalFilter === 'all' || row.cable.signalCategory === signalFilter;

    return matchesSearch && matchesSignal;
  });

  const totalLengthMeters = filteredRows.reduce(
    (acc, row) => acc + (row.cable.lengthMeters || 5.0),
    0
  );
  const totalLengthFeet = Math.round(totalLengthMeters * METERS_TO_FEET);

  // Group by cable model for material spool takeoff breakdown
  const modelTakeoffMap: Record<
    string,
    { modelName: string; manufacturer: string; count: number; totalMeters: number; totalFeet: number }
  > = {};

  filteredRows.forEach((row) => {
    const key = row.cable.cableModelName || row.cable.cableType || 'Generic Cable';
    const m = row.cable.lengthMeters || 5.0;
    if (!modelTakeoffMap[key]) {
      modelTakeoffMap[key] = {
        modelName: key,
        manufacturer: row.cable.cableManufacturer || 'Standard',
        count: 1,
        totalMeters: m,
        totalFeet: Math.round(m * METERS_TO_FEET),
      };
    } else {
      modelTakeoffMap[key].count += 1;
      modelTakeoffMap[key].totalMeters += m;
      modelTakeoffMap[key].totalFeet = Math.round(modelTakeoffMap[key].totalMeters * METERS_TO_FEET);
    }
  });

  const takeoffList = Object.values(modelTakeoffMap).sort((a, b) => b.totalMeters - a.totalMeters);

  // CSV Export
  const handleExportCsv = () => {
    const headers = [
      'Cable ID',
      'Signal Category',
      'Cable Model',
      'Manufacturer',
      'Specification',
      'Length (m)',
      'Length (ft)',
      'Source Device',
      'Source Location',
      'Source Port',
      'Dest Device',
      'Dest Location',
      'Dest Port',
      'Drawing Sheet',
    ];

    const rows = filteredRows.map((r) => [
      `"${r.cable.cableIdTag}"`,
      `"${r.cable.signalCategory}"`,
      `"${r.cable.cableModelName || ''}"`,
      `"${r.cable.cableManufacturer || ''}"`,
      `"${r.cable.cableType || ''}"`,
      (r.cable.lengthMeters || 5.0).toFixed(1),
      Math.round((r.cable.lengthMeters || 5.0) * METERS_TO_FEET),
      `"${r.fromDevName}"`,
      `"${r.fromLocation || ''}"`,
      `"${r.fromPortName}"`,
      `"${r.toDevName}"`,
      `"${r.toLocation || ''}"`,
      `"${r.toPortName}"`,
      `"${r.sheetNumber}"`,
    ]);

    const csvContent =
      'data:text/csv;charset=utf-8,' +
      [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', 'AV_Cable_Schedule_RunList.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center z-50 p-4 select-none">
      <div className="bg-slate-900 border border-slate-800 rounded-lg max-w-6xl w-full max-h-[90vh] flex flex-col shadow-2xl text-slate-200">
        {/* Header */}
        <div className="px-5 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-amber-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Cable Schedule &amp; Wire Run List
            </h3>
            <span className="text-[11px] font-mono text-slate-400 bg-slate-800 px-2 py-0.5 rounded">
              {filteredRows.length} cables
            </span>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-200 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Filter Controls & Unit Toggle Toolbar */}
        <div className="p-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-950/40 text-xs">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex bg-slate-950 p-0.5 rounded border border-slate-800">
              <button
                onClick={() => setFilterScope('all')}
                className={`px-2.5 py-1 rounded text-[11px] font-medium ${
                  filterScope === 'all'
                    ? 'bg-slate-800 text-sky-400'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                All Sheets ({sheets.length})
              </button>
              <button
                onClick={() => setFilterScope('current')}
                className={`px-2.5 py-1 rounded text-[11px] font-medium ${
                  filterScope === 'current'
                    ? 'bg-slate-800 text-sky-400'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Current Sheet Only
              </button>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search tag, device, cable model..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="bg-slate-950 text-slate-200 text-xs pl-7 pr-3 py-1 rounded border border-slate-800 w-56 focus:border-sky-500"
              />
            </div>

            <select
              value={signalFilter}
              onChange={(e) => setSignalFilter(e.target.value)}
              className="bg-slate-950 text-slate-300 border border-slate-800 rounded px-2.5 py-1 text-xs capitalize"
            >
              <option value="all">All Signals</option>
              <option value="video">Video</option>
              <option value="network">Network</option>
              <option value="audio-line">Line Audio</option>
              <option value="audio-mic">Microphone</option>
              <option value="audio-speaker">Speaker</option>
              <option value="dante">Dante</option>
              <option value="control">Control</option>
              <option value="usb">USB</option>
              <option value="power">Power</option>
            </select>
          </div>

          <div className="flex items-center gap-4 flex-wrap">
            {/* Imperial vs Metric Toggle */}
            <div className="flex items-center gap-1.5 bg-slate-950 p-1 rounded border border-slate-800">
              <Ruler className="w-3 h-3 text-sky-400 ml-1" />
              <button
                type="button"
                onClick={() => setUnit('meters')}
                className={`px-2 py-0.5 rounded text-[11px] font-mono transition-colors ${
                  unit === 'meters'
                    ? 'bg-sky-500/25 text-sky-300 font-semibold border border-sky-500/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Metric (m)
              </button>
              <button
                type="button"
                onClick={() => setUnit('feet')}
                className={`px-2 py-0.5 rounded text-[11px] font-mono transition-colors ${
                  unit === 'feet'
                    ? 'bg-sky-500/25 text-sky-300 font-semibold border border-sky-500/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Imperial (ft)
              </button>
            </div>

            <div className="text-[11px] text-slate-400">
              <span>Total Pull: </span>
              <strong className="text-slate-100 font-mono">
                {unit === 'meters'
                  ? `${Math.round(totalLengthMeters)} m (${totalLengthFeet} ft)`
                  : `${totalLengthFeet} ft (${Math.round(totalLengthMeters)} m)`}
              </strong>
            </div>

            <button
              onClick={handleExportCsv}
              className="px-3 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded text-xs font-medium border border-slate-700 flex items-center gap-1.5 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        {/* Cable Model Spool Breakdown Pill Banner */}
        {takeoffList.length > 0 && (
          <div className="px-4 py-2 border-b border-slate-800/80 bg-slate-950/20 flex items-center gap-2 overflow-x-auto text-[11px]">
            <span className="text-slate-500 shrink-0 font-medium uppercase tracking-wider text-[10px]">
              Spool Takeoff:
            </span>
            {takeoffList.slice(0, 5).map((item) => (
              <div
                key={item.modelName}
                className="shrink-0 px-2 py-0.5 rounded bg-slate-800/80 border border-slate-700/60 flex items-center gap-1.5 font-mono text-[10.5px]"
              >
                <span className="font-semibold text-slate-200">{item.modelName}</span>
                <span className="text-sky-400">
                  {unit === 'meters'
                    ? `${Math.round(item.totalMeters)}m`
                    : `${item.totalFeet}ft`}
                </span>
                <span className="text-slate-400 text-[9px]">({item.count} runs)</span>
              </div>
            ))}
            {takeoffList.length > 5 && (
              <span className="text-slate-500 text-[10px] shrink-0 font-mono">
                +{takeoffList.length - 5} more models
              </span>
            )}
          </div>
        )}

        {/* Cable Table */}
        <div className="flex-1 overflow-y-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-950 sticky top-0 border-b border-slate-800 text-[11px] text-slate-400 uppercase tracking-wider font-semibold z-10">
              <tr>
                <th className="py-2.5 px-3">Cable ID</th>
                <th className="py-2.5 px-3">Signal</th>
                <th className="py-2.5 px-3">Cable Model</th>
                <th className="py-2.5 px-3">Origin (Device : Port)</th>
                <th className="py-2.5 px-3">Destination (Device : Port)</th>
                <th className="py-2.5 px-3 text-right">
                  Length ({unit === 'meters' ? 'm' : 'ft'})
                </th>
                <th className="py-2.5 px-3 text-center">Sheet</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-850">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    No cables found in this selection.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const m = row.cable.lengthMeters || 5.0;
                  const ft = Math.round(m * METERS_TO_FEET * 10) / 10;
                  const displayLength = unit === 'meters' ? m.toFixed(1) : ft.toFixed(1);

                  return (
                    <tr
                      key={row.cable.id}
                      className="hover:bg-slate-850/60 transition-colors group"
                    >
                      {/* Cable ID Tag */}
                      <td className="py-2 px-3 font-mono font-semibold text-slate-200">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: row.cable.color }}
                          />
                          <span>{row.cable.cableIdTag}</span>
                        </div>
                      </td>

                      {/* Signal Category */}
                      <td className="py-2 px-3 uppercase text-[10px] text-slate-400 font-mono">
                        {row.cable.signalCategory}
                      </td>

                      {/* Cable Model & Brand */}
                      <td className="py-2 px-3">
                        <div className="flex items-center gap-2">
                          <div>
                            <div className="font-semibold text-slate-200 font-mono text-[11px] flex items-center gap-1.5">
                              <span>{row.cable.cableModelName || row.cable.cableType || 'Category Shielded'}</span>
                              {row.cable.cableManufacturer && (
                                <span className="text-[9px] bg-slate-800 text-sky-400 px-1 py-0.2 rounded font-sans">
                                  {row.cable.cableManufacturer}
                                </span>
                              )}
                            </div>
                            {row.cable.cablePartNumber && (
                              <div className="text-[9.5px] font-mono text-slate-500">
                                PN: {row.cable.cablePartNumber}
                              </div>
                            )}
                          </div>
                          {onUpdateCable && (
                            <button
                              type="button"
                              onClick={() => setModelPickerTargetCableId(row.cable.id)}
                              className="opacity-0 group-hover:opacity-100 p-1 hover:bg-slate-800 text-slate-400 hover:text-sky-300 rounded transition-opacity"
                              title="Assign cable model from library"
                            >
                              <CableIcon className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </td>

                      {/* Origin */}
                      <td className="py-2 px-3 text-slate-300">
                        <div className="font-medium text-slate-200">
                          {row.fromDevName}
                        </div>
                        <div className="text-slate-400 font-mono text-[10px] flex items-center gap-1.5 flex-wrap">
                          <span>[{row.fromPortName}]</span>
                          {row.fromLocation && (
                            <span className="text-amber-400 text-[9.5px]">📍 {row.fromLocation}</span>
                          )}
                        </div>
                      </td>

                      {/* Destination */}
                      <td className="py-2 px-3 text-slate-300">
                        <div className="font-medium text-slate-200">
                          {row.toDevName}
                        </div>
                        <div className="text-slate-400 font-mono text-[10px] flex items-center gap-1.5 flex-wrap">
                          <span>[{row.toPortName}]</span>
                          {row.toLocation && (
                            <span className="text-amber-400 text-[9.5px]">📍 {row.toLocation}</span>
                          )}
                        </div>
                      </td>

                      {/* Inline Editable Cable Length */}
                      <td className="py-2 px-3 text-right font-mono">
                        {onUpdateCable ? (
                          <div className="inline-flex items-center justify-end gap-1">
                            <input
                              type="number"
                              min="0.5"
                              step={unit === 'meters' ? '0.5' : '1'}
                              value={displayLength}
                              onChange={(e) => {
                                const val = parseFloat(e.target.value);
                                if (!isNaN(val) && val > 0) {
                                  const newMeters =
                                    unit === 'meters'
                                      ? Math.round(val * 10) / 10
                                      : Math.round(val * FEET_TO_METERS * 10) / 10;
                                  onUpdateCable(row.cable.id, { lengthMeters: newMeters });
                                }
                              }}
                              className="w-16 bg-slate-950 text-right text-slate-100 font-mono text-xs px-1.5 py-0.5 rounded border border-slate-700/80 focus:border-sky-500 focus:outline-hidden"
                            />
                            <span className="text-[10px] text-slate-400 uppercase w-4">
                              {unit === 'meters' ? 'm' : 'ft'}
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-200 font-medium">
                            {displayLength} {unit === 'meters' ? 'm' : 'ft'}
                          </span>
                        )}
                        <div className="text-[9.5px] text-slate-500 text-right">
                          {unit === 'meters' ? `(${ft} ft)` : `(${m.toFixed(1)} m)`}
                        </div>
                      </td>

                      {/* Sheet */}
                      <td className="py-2 px-3 text-center font-mono text-[11px] text-sky-400">
                        {row.sheetNumber}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400 bg-slate-950/60">
          <span>Showing {filteredRows.length} total cable runs</span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded text-xs font-medium"
          >
            Close
          </button>
        </div>
      </div>

      {/* Cable Model Picker Modal opened from Schedule */}
      {modelPickerTargetCableId && (
        <CableModelLibraryModal
          isOpen={Boolean(modelPickerTargetCableId)}
          onClose={() => setModelPickerTargetCableId(null)}
          onSelectModel={(model) => {
            if (modelPickerTargetCableId && onUpdateCable) {
              onUpdateCable(modelPickerTargetCableId, {
                cableModelId: model.id,
                cableModelName: model.model,
                cableManufacturer: model.manufacturer,
                cablePartNumber: model.partNumber,
                cableType: model.fullName,
                color: model.defaultColorHex,
              });
            }
            setModelPickerTargetCableId(null);
          }}
        />
      )}
    </div>
  );
};
