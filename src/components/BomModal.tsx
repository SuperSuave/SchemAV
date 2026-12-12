import React, { useState } from 'react';
import { CanvasSheet, PlacedDevice } from '../types/cad';
import {
  Download,
  SlidersHorizontal,
  Zap,
  Server,
  Cable as CableIcon,
  MapPin,
} from 'lucide-react';
import {
  Button,
  Card,
  Chip,
  Tabs,
  ToggleButton,
  ToggleButtonGroup,
} from '@heroui/react';
import { METERS_TO_FEET } from '../data/cableLibrary';
import { DEFAULT_DEVICE_TEMPLATES } from '../data/defaultComponents';
import { AppModal } from './ui/HeroHelpers';

interface BomModalProps {
  isOpen: boolean;
  onClose: () => void;
  sheets: CanvasSheet[];
}

export const BomModal: React.FC<BomModalProps> = ({ isOpen, onClose, sheets }) => {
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
        const matchedTemplate = DEFAULT_DEVICE_TEMPLATES.find(
          (t) =>
            t.id === dev.templateId ||
            (t.manufacturer === dev.manufacturer && t.model === dev.model)
        );
        const resolvedPowerWatts =
          typeof dev.powerConsumptionWatts === 'number'
            ? dev.powerConsumptionWatts
            : typeof matchedTemplate?.powerConsumptionWatts === 'number'
            ? matchedTemplate.powerConsumptionWatts
            : dev.category === 'speaker'
            ? 0
            : 45;
        deviceGroups[key] = {
          model: dev.productName ? `${dev.productName} (${dev.modelNumber || dev.model})` : dev.model,
          rawModel: dev.modelNumber || dev.model,
          manufacturer: dev.manufacturer,
          category: dev.category,
          rackUnits: dev.rackUnits || 0,
          qty: 1,
          powerWatts: resolvedPowerWatts,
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
  const totalBtu = Math.round(totalWatts * 3.41214);

  // Aggregate cables across all sheets
  const allCables = sheets.flatMap((s) => s.cables);
  const seenCableIds = new Set<string>();
  const uniqueCables = allCables.filter((c) => {
    if (seenCableIds.has(c.id)) return false;
    seenCableIds.add(c.id);
    return true;
  });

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
      const link = document.createElement('a');
      link.setAttribute('href', encodeURI(csvContent));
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
      const link = document.createElement('a');
      link.setAttribute('href', encodeURI(csvContent));
      link.setAttribute('download', 'AV_Cable_Material_Takeoff.csv');
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
  };

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title="Bill of Materials & Procurement Takeoff"
      subtitle="Aggregated hardware schedule, rack space, thermal load, and bulk cable pull estimate"
      icon={<SlidersHorizontal className="w-4 h-4" />}
      maxWidthClass="max-w-5xl"
      bodyClassName="p-0 flex flex-col overflow-hidden"
      headerExtra={
        <Tabs
          selectedKey={activeTab}
          onSelectionChange={(k) => setActiveTab(String(k) as 'equipment' | 'cables')}
          variant="primary"
        >
          <Tabs.ListContainer>
            <Tabs.List
              aria-label="BOM View"
              className="bg-background p-0.5 rounded-lg border border-border flex"
            >
              <Tabs.Tab
                id="equipment"
                className="text-xs px-3 py-1 rounded-md text-muted data-[selected=true]:text-sky-300 flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Server className="w-3.5 h-3.5 shrink-0" />
                <span>Equipment ({items.length})</span>
                <Tabs.Indicator className="bg-surface-tertiary rounded-md" />
              </Tabs.Tab>
              <Tabs.Tab
                id="cables"
                className="text-xs px-3 py-1 rounded-md text-muted data-[selected=true]:text-sky-300 flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <CableIcon className="w-3.5 h-3.5" />
                <span>Bulk Cables ({cableItems.length})</span>
                <Tabs.Indicator className="bg-surface-tertiary rounded-md" />
              </Tabs.Tab>
            </Tabs.List>
          </Tabs.ListContainer>
        </Tabs>
      }
      footer={
        <>
          <span className="text-xs text-muted">
            {activeTab === 'equipment'
              ? `Showing ${items.length} unique equipment models`
              : `Showing ${cableItems.length} unique cable types / models`}
          </span>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="primary" onPress={handleExportCsv} className="gap-1.5">
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </Button>
            <Button size="sm" variant="secondary" onPress={onClose}>
              Close
            </Button>
          </div>
        </>
      }
    >
      {/* Summary Stats Row */}
      <div className="p-4 border-b border-border grid grid-cols-1 md:grid-cols-3 gap-3 bg-background/50 shrink-0">
        {activeTab === 'equipment' ? (
          <>
            <Card variant="default" className="p-3 border border-border rounded-lg flex-row items-center gap-3 shadow-none">
              <Server className="w-5 h-5 text-sky-400 shrink-0" />
              <div>
                <span className="text-[10px] text-muted block uppercase font-mono">
                  Rack Space Required
                </span>
                <strong className="text-sm text-foreground font-mono tabular-nums">{totalRu} RU</strong>
                <span className="text-[10px] text-muted block">
                  ~{Math.max(1, Math.ceil(totalRu / 44))}× 44U Racks
                </span>
              </div>
            </Card>

            <Card variant="default" className="p-3 border border-border rounded-lg flex-row items-center gap-3 shadow-none">
              <Zap className="w-5 h-5 text-amber-400 shrink-0" />
              <div>
                <span className="text-[10px] text-muted block uppercase font-mono">
                  Total Power Budget
                </span>
                <strong className="text-sm text-foreground font-mono tabular-nums">{totalWatts} Watts</strong>
                <span className="text-[10px] text-muted block tabular-nums">
                  {(totalWatts / 120).toFixed(1)}A @ 120V AC Load
                </span>
              </div>
            </Card>

            <Card variant="default" className="p-3 border border-border rounded-lg flex-row items-center justify-between shadow-none">
              <div>
                <span className="text-[10px] text-muted block uppercase font-mono">
                  Thermal Dissipation
                </span>
                <strong className="text-sm text-foreground font-mono tabular-nums">
                  {totalBtu.toLocaleString()} BTU/hr
                </strong>
                <span className="text-[10px] text-muted block">HVAC Cooling Load</span>
              </div>
              <Chip size="sm" color="accent" variant="soft" className="font-mono text-[10px]">
                AVIXA Spec
              </Chip>
            </Card>
          </>
        ) : (
          <>
            <Card variant="default" className="p-3 border border-border rounded-lg flex-row items-center gap-3 shadow-none">
              <CableIcon className="w-5 h-5 text-sky-400 shrink-0" />
              <div>
                <span className="text-[10px] text-muted block uppercase font-mono">
                  Total Cable Pull
                </span>
                <strong className="text-sm text-foreground font-mono tabular-nums">
                  {cableUnit === 'meters'
                    ? `${Math.round(totalCableMeters)} m (${totalCableFeet} ft)`
                    : `${totalCableFeet} ft (${Math.round(totalCableMeters)} m)`}
                </strong>
                <span className="text-[10px] text-muted block">
                  {uniqueCables.length} distinct cable runs
                </span>
              </div>
            </Card>

            <Card variant="default" className="p-3 border border-border rounded-lg flex-row items-center justify-between shadow-none">
              <div>
                <span className="text-[10px] text-muted block uppercase font-mono mb-1">
                  Display Unit
                </span>
                <ToggleButtonGroup
                  aria-label="Cable length unit"
                  selectionMode="single"
                  disallowEmptySelection
                  size="sm"
                  selectedKeys={new Set([cableUnit])}
                  onSelectionChange={(keys) => {
                    const first = Array.from(keys)[0];
                    if (first) setCableUnit(first as 'meters' | 'feet');
                  }}
                  className="bg-background p-0.5 rounded-lg border border-border"
                >
                  <ToggleButton
                    id="meters"
                    className="h-6 px-2.5 text-[11px] font-mono rounded-md data-[selected]:bg-accent/20 data-[selected]:text-sky-300"
                  >
                    Meters (m)
                  </ToggleButton>
                  <ToggleButton
                    id="feet"
                    className="h-6 px-2.5 text-[11px] font-mono rounded-md data-[selected]:bg-accent/20 data-[selected]:text-sky-300"
                  >
                    Feet (ft)
                  </ToggleButton>
                </ToggleButtonGroup>
              </div>
            </Card>

            <Card variant="default" className="p-3 border border-border rounded-lg flex-row items-center justify-between shadow-none">
              <div>
                <span className="text-[10px] text-muted block uppercase font-mono">
                  Standard Spools
                </span>
                <strong className="text-sm text-foreground font-mono tabular-nums">
                  ~{Math.max(1, Math.ceil(totalCableFeet / 1000))}× 1,000ft Boxes
                </strong>
                <span className="text-[10px] text-muted block">Estimated bulk stock to order</span>
              </div>
            </Card>
          </>
        )}
      </div>

      {/* Inventory / Cable Takeoff Table */}
      <div className="flex-1 overflow-y-auto">
        {activeTab === 'equipment' ? (
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-background sticky top-0 border-b border-border text-[11px] text-muted uppercase tracking-wider font-semibold">
              <tr>
                <th className="py-2.5 px-4">Item #</th>
                <th className="py-2.5 px-3">Model / Part Number</th>
                <th className="py-2.5 px-3">Manufacturer</th>
                <th className="py-2.5 px-3">Category</th>
                <th className="py-2.5 px-3">Form Factor</th>
                <th className="py-2.5 px-3 text-right">Qty</th>
                <th className="py-2.5 px-4 text-right">Total Power</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-separator">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-muted">
                    No hardware placed on schematic yet.
                  </td>
                </tr>
              ) : (
                items.map((item, idx) => (
                  <tr key={idx} className="hover:bg-surface-secondary/70 transition-colors">
                    <td className="py-2.5 px-4 font-mono text-muted tabular-nums">
                      {String(idx + 1).padStart(2, '0')}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-foreground">{item.model}</div>
                      {item.locations.length > 0 && (
                        <div className="text-[10px] text-amber-400 font-mono mt-0.5 flex items-center gap-1">
                          <MapPin className="w-2.5 h-2.5 shrink-0" />
                          <span>{item.locations.join(', ')}</span>
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-foreground/85">{item.manufacturer}</td>
                    <td className="py-2.5 px-3">
                      <Chip size="sm" variant="soft" className="uppercase text-[10px] font-mono h-5 px-1.5">
                        {item.category}
                      </Chip>
                    </td>
                    <td className="py-2.5 px-3 text-foreground/85 font-mono tabular-nums">
                      {item.rackUnits ? `${item.rackUnits} RU` : 'Surface'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-sky-400 tabular-nums">
                      {item.qty}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-foreground/90 tabular-nums">
                      {item.powerWatts * item.qty} W
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-background sticky top-0 border-b border-border text-[11px] text-muted uppercase tracking-wider font-semibold">
              <tr>
                <th className="py-2.5 px-4">Item #</th>
                <th className="py-2.5 px-3">Cable Model / Specification</th>
                <th className="py-2.5 px-3">Manufacturer</th>
                <th className="py-2.5 px-3">Signal</th>
                <th className="py-2.5 px-3 text-right">Run Count</th>
                <th className="py-2.5 px-3 text-right">
                  Total Pull ({cableUnit === 'meters' ? 'm' : 'ft'})
                </th>
                <th className="py-2.5 px-4 text-right">Est. Spools (1k ft)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-separator">
              {cableItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-muted">
                    No cables placed on schematic yet.
                  </td>
                </tr>
              ) : (
                cableItems.map((c, idx) => (
                  <tr key={idx} className="hover:bg-surface-secondary/70 transition-colors">
                    <td className="py-2.5 px-4 font-mono text-muted tabular-nums">
                      {String(idx + 1).padStart(2, '0')}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-foreground font-mono">
                        {c.modelName}
                      </div>
                      {c.partNumber && (
                        <div className="text-[10px] text-muted font-mono">
                          PN: {c.partNumber}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-foreground/85">{c.manufacturer}</td>
                    <td className="py-2.5 px-3">
                      <Chip size="sm" variant="soft" className="uppercase text-[10px] font-mono h-5 px-1.5">
                        {c.signalCategory}
                      </Chip>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-sky-400 tabular-nums">
                      {c.count} runs
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-foreground tabular-nums">
                      {cableUnit === 'meters'
                        ? `${Math.round(c.totalMeters)} m`
                        : `${c.totalFeet} ft`}
                      <span className="text-[10px] text-muted block">
                        {cableUnit === 'meters'
                          ? `(${c.totalFeet} ft)`
                          : `(${Math.round(c.totalMeters)} m)`}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-amber-400 tabular-nums">
                      {Math.max(1, Math.ceil(c.totalFeet / 1000))} spool(s)
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}
      </div>
    </AppModal>
  );
};
