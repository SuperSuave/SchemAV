import React, { useState } from 'react';
import { CanvasSheet, PlacedDevice } from '../types/cad';
import {
  X,
  Download,
  SlidersHorizontal,
  Zap,
  Server,
  Cable as CableIcon,
  Ruler,
  Layers,
} from 'lucide-react';
import { METERS_TO_FEET } from '../data/cableLibrary';

interface BomModalProps {
  isOpen: boolean;
  onClose: () => void;
  sheets: CanvasSheet[];
}

export const BomModal: React.FC<BomModalProps> = ({ isOpen, onClose, sheets }) => {
  if (!isOpen) return null;

  const [activeTab, setActiveTab] = useState<'equipment' | 'cables'>('equipment');
  const [cableUnit, setCableUnit] = useState<'meters' | 'feet'>('meters');

  // Aggregate all devices across sheets
  const deviceGroups: Record<
    string,
    {
      model: string;
      rawModel?: string;
      manufacturer: string;
      category: string;
      rackUnits: number;
      qty: number;
      powerWatts: number;
      locations: string[];
      devices: PlacedDevice[];
    }
  > = {};

  sheets.forEach((sheet) => {
    sheet.devices.forEach((dev) => {
      const key = `${dev.manufacturer}___${dev.model}`;
      if (!deviceGroups[key]) {
        deviceGroups[key] = {
          model: dev.productName ? `${dev.productName} (${dev.modelNumber || dev.model})` : dev.model,
          rawModel: dev.modelNumber || dev.model,
          manufacturer: dev.manufacturer,
          category: dev.category,
          rackUnits: dev.rackUnits || 0,
          qty: 1,
          powerWatts: 45, // default
          locations: dev.location ? [dev.location] : [],
          devices: [dev],
        };
      } else {
        deviceGroups[key].qty++;
        if (dev.location && !deviceGroups[key].locations.includes(dev.location)) {
          deviceGroups[key].locations.push(dev.location);
        }
        deviceGroups[key].devices.push(dev);
      }
    });
  });

  const items = Object.values(deviceGroups);

  const totalRu = items.reduce((acc, item) => acc + item.rackUnits * item.qty, 0);
  const totalWatts = items.reduce((acc, item) => acc + item.powerWatts * item.qty, 0);
  const totalBtu = Math.round(totalWatts * 3.41214); // BTU/hr

  // Aggregate cables across all sheets
  const allCables = sheets.flatMap((s) => s.cables);
  const seenCableIds = new Set<string>();
  const uniqueCables = allCables.filter((c) => {
    if (seenCableIds.has(c.id)) return false;
    seenCableIds.add(c.id);
    return true;
  });

  // Group cables by model/type
  const cableGroups: Record<
    string,
    {
      modelName: string;
      manufacturer: string;
      signalCategory: string;
      partNumber?: string;
      count: number;
      totalMeters: number;
      totalFeet: number;
    }
  > = {};

  uniqueCables.forEach((c) => {
    const key = c.cableModelName || c.cableType || 'Category Cable (General)';
    const m = c.lengthMeters || 5.0;
    if (!cableGroups[key]) {
      cableGroups[key] = {
        modelName: key,
        manufacturer: c.cableManufacturer || 'Standard',
        signalCategory: c.signalCategory,
        partNumber: c.cablePartNumber,
        count: 1,
        totalMeters: m,
        totalFeet: Math.round(m * METERS_TO_FEET),
      };
    } else {
      cableGroups[key].count += 1;
      cableGroups[key].totalMeters += m;
      cableGroups[key].totalFeet = Math.round(cableGroups[key].totalMeters * METERS_TO_FEET);
    }
  });

  const cableItems = Object.values(cableGroups).sort((a, b) => b.totalMeters - a.totalMeters);
  const totalCableMeters = cableItems.reduce((acc, c) => acc + c.totalMeters, 0);
  const totalCableFeet = Math.round(totalCableMeters * METERS_TO_FEET);

  const handleExportCsv = () => {
    if (activeTab === 'equipment') {
      const headers = [
        'Item #',
        'Model / Product',
        'Manufacturer',
        'Category',
        'Installed Locations',
        'Form Factor (RU)',
        'Qty',
        'Est. Power (Watts)',
      ];

      const rows = items.map((item, idx) => [
        idx + 1,
        `"${item.model}"`,
        `"${item.manufacturer}"`,
        `"${item.category}"`,
        `"${item.locations.join('; ') || 'Unassigned'}"`,
        item.rackUnits ? `${item.rackUnits} RU` : 'Surface',
        item.qty,
        item.powerWatts * item.qty,
      ]);

      const csvContent =
        'data:text/csv;charset=utf-8,' +
        [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');

      const encodedUri = encodeURI(csvContent);
      const link = document.createElement('a');
      link.setAttribute('href', encodedUri);
      link.setAttribute('download', 'AV_Bill_of_Materials_Equipment.csv');
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } else {
      const headers = [
        'Item #',
        'Cable Model / Specification',
        'Manufacturer',
        'Signal Category',
        'Part Number',
        'Total Runs (Qty)',
        'Total Length (m)',
        'Total Length (ft)',
        'Est. 1000ft / 305m Spools Required',
      ];

      const rows = cableItems.map((item, idx) => [
        idx + 1,
        `"${item.modelName}"`,
        `"${item.manufacturer}"`,
        `"${item.signalCategory}"`,
        `"${item.partNumber || ''}"`,
        item.count,
        item.totalMeters.toFixed(1),
        item.totalFeet,
        Math.ceil(item.totalFeet / 1000),
      ]);

      const csvContent =
        'data:text/csv;charset=utf-8,' +
        [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');

      const encodedUri = encodeURI(csvContent);
      const link = document.createElement('a');
      link.setAttribute('href', encodedUri);
      link.setAttribute('download', 'AV_Cable_Material_Takeoff.csv');
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center z-50 p-4 select-none">
      <div className="bg-slate-900 border border-slate-800 rounded-lg max-w-5xl w-full max-h-[88vh] flex flex-col shadow-2xl text-slate-200">
        {/* Header */}
        <div className="px-5 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-sky-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                Bill of Materials &amp; Procurement Takeoff
              </h3>
            </div>

            {/* Tab Switcher */}
            <div className="flex bg-slate-950 p-0.5 rounded border border-slate-800 text-xs">
              <button
                onClick={() => setActiveTab('equipment')}
                className={`px-3 py-1 rounded transition-colors flex items-center gap-1.5 ${
                  activeTab === 'equipment'
                    ? 'bg-slate-800 text-sky-400 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Server className="w-3.5 h-3.5" />
                <span>Equipment ({items.length})</span>
              </button>
              <button
                onClick={() => setActiveTab('cables')}
                className={`px-3 py-1 rounded transition-colors flex items-center gap-1.5 ${
                  activeTab === 'cables'
                    ? 'bg-slate-800 text-sky-400 font-semibold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <CableIcon className="w-3.5 h-3.5" />
                <span>Bulk Cable Takeoff ({cableItems.length} models)</span>
              </button>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-200 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Summary Stats Cards */}
        <div className="p-4 border-b border-slate-800 grid grid-cols-1 md:grid-cols-3 gap-3 bg-slate-950/40">
          {activeTab === 'equipment' ? (
            <>
              <div className="bg-slate-900 p-3 rounded border border-slate-800/80 flex items-center gap-3">
                <Server className="w-5 h-5 text-sky-400" />
                <div>
                  <span className="text-[10px] text-slate-400 block uppercase font-mono">
                    Rack Space Required
                  </span>
                  <strong className="text-sm text-slate-100 font-mono">{totalRu} RU</strong>
                  <span className="text-[10px] text-slate-400 block">
                    ~{Math.ceil(totalRu / 44)}x 44U Racks
                  </span>
                </div>
              </div>

              <div className="bg-slate-900 p-3 rounded border border-slate-800/80 flex items-center gap-3">
                <Zap className="w-5 h-5 text-amber-400" />
                <div>
                  <span className="text-[10px] text-slate-400 block uppercase font-mono">
                    Total Power Budget
                  </span>
                  <strong className="text-sm text-slate-100 font-mono">{totalWatts} Watts</strong>
                  <span className="text-[10px] text-slate-400 block">
                    {(totalWatts / 120).toFixed(1)}A @ 120V AC Load
                  </span>
                </div>
              </div>

              <div className="bg-slate-900 p-3 rounded border border-slate-800/80 flex items-center justify-between p-3">
                <div>
                  <span className="text-[10px] text-slate-400 block uppercase font-mono">
                    Thermal Dissipation
                  </span>
                  <strong className="text-sm text-slate-100 font-mono">
                    {totalBtu.toLocaleString()} BTU/hr
                  </strong>
                  <span className="text-[10px] text-slate-400 block">HVAC Cooling Load</span>
                </div>
                <button
                  onClick={handleExportCsv}
                  className="px-3 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded text-xs font-medium flex items-center gap-1.5 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export CSV</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="bg-slate-900 p-3 rounded border border-slate-800/80 flex items-center gap-3">
                <CableIcon className="w-5 h-5 text-sky-400" />
                <div>
                  <span className="text-[10px] text-slate-400 block uppercase font-mono">
                    Total Cable Pull
                  </span>
                  <strong className="text-sm text-slate-100 font-mono">
                    {cableUnit === 'meters'
                      ? `${Math.round(totalCableMeters)} m (${totalCableFeet} ft)`
                      : `${totalCableFeet} ft (${Math.round(totalCableMeters)} m)`}
                  </strong>
                  <span className="text-[10px] text-slate-400 block">
                    {uniqueCables.length} distinct cable runs
                  </span>
                </div>
              </div>

              <div className="bg-slate-900 p-3 rounded border border-slate-800/80 flex items-center justify-between">
                <div>
                  <span className="text-[10px] text-slate-400 block uppercase font-mono">
                    Unit Mode
                  </span>
                  <div className="flex bg-slate-950 p-0.5 rounded border border-slate-800 text-xs mt-1">
                    <button
                      onClick={() => setCableUnit('meters')}
                      className={`px-2 py-0.5 rounded font-mono ${
                        cableUnit === 'meters'
                          ? 'bg-sky-500/25 text-sky-300 font-semibold'
                          : 'text-slate-400'
                      }`}
                    >
                      Meters (m)
                    </button>
                    <button
                      onClick={() => setCableUnit('feet')}
                      className={`px-2 py-0.5 rounded font-mono ${
                        cableUnit === 'feet'
                          ? 'bg-sky-500/25 text-sky-300 font-semibold'
                          : 'text-slate-400'
                      }`}
                    >
                      Feet (ft)
                    </button>
                  </div>
                </div>
              </div>

              <div className="bg-slate-900 p-3 rounded border border-slate-800/80 flex items-center justify-between p-3">
                <div>
                  <span className="text-[10px] text-slate-400 block uppercase font-mono">
                    Standard Spools
                  </span>
                  <strong className="text-sm text-slate-100 font-mono">
                    ~{Math.ceil(totalCableFeet / 1000)}x 1,000ft Boxes
                  </strong>
                  <span className="text-[10px] text-slate-400 block">
                    Estimated bulk stock to order
                  </span>
                </div>
                <button
                  onClick={handleExportCsv}
                  className="px-3 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded text-xs font-medium flex items-center gap-1.5 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export CSV</span>
                </button>
              </div>
            </>
          )}
        </div>

        {/* Inventory / Cable Takeoff Table */}
        <div className="flex-1 overflow-y-auto">
          {activeTab === 'equipment' ? (
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-950 sticky top-0 border-b border-slate-800 text-[11px] text-slate-400 uppercase tracking-wider font-semibold">
                <tr>
                  <th className="py-2.5 px-3">Item #</th>
                  <th className="py-2.5 px-3">Model / Part Number</th>
                  <th className="py-2.5 px-3">Manufacturer</th>
                  <th className="py-2.5 px-3">Category</th>
                  <th className="py-2.5 px-3">RU Form Factor</th>
                  <th className="py-2.5 px-3 text-right">Qty</th>
                  <th className="py-2.5 px-3 text-right">Total Power</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-850">
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      No hardware placed on schematic yet.
                    </td>
                  </tr>
                ) : (
                  items.map((item, idx) => (
                    <tr key={idx} className="hover:bg-slate-850/60 transition-colors">
                      <td className="py-2.5 px-3 font-mono text-slate-400">
                        {String(idx + 1).padStart(2, '0')}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-100">{item.model}</div>
                        {item.locations.length > 0 && (
                          <div className="text-[10px] text-amber-400 font-mono mt-0.5">
                            📍 {item.locations.join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-300">{item.manufacturer}</td>
                      <td className="py-2.5 px-3 uppercase text-[10px] font-mono text-slate-400">
                        {item.category}
                      </td>
                      <td className="py-2.5 px-3 text-slate-300">
                        {item.rackUnits ? `${item.rackUnits} RU` : 'Surface'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-sky-400">
                        {item.qty}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-300">
                        {item.powerWatts * item.qty} W
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-950 sticky top-0 border-b border-slate-800 text-[11px] text-slate-400 uppercase tracking-wider font-semibold">
                <tr>
                  <th className="py-2.5 px-3">Item #</th>
                  <th className="py-2.5 px-3">Cable Model / Specification</th>
                  <th className="py-2.5 px-3">Manufacturer</th>
                  <th className="py-2.5 px-3">Signal</th>
                  <th className="py-2.5 px-3 text-right">Run Count</th>
                  <th className="py-2.5 px-3 text-right">
                    Total Pull ({cableUnit === 'meters' ? 'm' : 'ft'})
                  </th>
                  <th className="py-2.5 px-3 text-right">Est. Spools (1k ft)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-850">
                {cableItems.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      No cables placed on schematic yet.
                    </td>
                  </tr>
                ) : (
                  cableItems.map((c, idx) => (
                    <tr key={idx} className="hover:bg-slate-850/60 transition-colors">
                      <td className="py-2.5 px-3 font-mono text-slate-400">
                        {String(idx + 1).padStart(2, '0')}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-100 font-mono">
                          {c.modelName}
                        </div>
                        {c.partNumber && (
                          <div className="text-[10px] text-slate-500 font-mono">
                            PN: {c.partNumber}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-300">{c.manufacturer}</td>
                      <td className="py-2.5 px-3 uppercase text-[10px] font-mono text-slate-400">
                        {c.signalCategory}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-sky-400">
                        {c.count} runs
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-200">
                        {cableUnit === 'meters'
                          ? `${Math.round(c.totalMeters)} m`
                          : `${c.totalFeet} ft`}
                        <span className="text-[10px] text-slate-500 block">
                          {cableUnit === 'meters' ? `(${c.totalFeet} ft)` : `(${Math.round(c.totalMeters)} m)`}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-amber-400">
                        {Math.max(1, Math.ceil(c.totalFeet / 1000))} spool(s)
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400 bg-slate-950/60">
          <span>
            {activeTab === 'equipment'
              ? `Showing ${items.length} unique equipment models`
              : `Showing ${cableItems.length} unique cable types / models`}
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
