import React, { useState } from 'react';
import { CanvasSheet, CableConnection } from '../types/cad';
import {
  Download,
  FileSpreadsheet,
  Ruler,
  Cable as CableIcon,
  MapPin,
  Tag,
} from 'lucide-react';
import {
  Button,
  Chip,
  SearchField,
  ToggleButton,
  ToggleButtonGroup,
} from '@heroui/react';
import { METERS_TO_FEET } from '../data/cableLibrary';
import { LengthInput } from './LengthInput';
import { CableModelLibraryModal } from './CableModelLibraryModal';
import { useMeasurementSystem } from '../utils/measurementUnits';
import { AppModal, AppSelect } from './ui/HeroHelpers';

interface CableScheduleModalProps {
  isOpen: boolean;
  onClose: () => void;
  sheets: CanvasSheet[];
  activeSheetId: string;
  onUpdateCable?: (cableId: string, updates: Partial<CableConnection>) => void;
  onOpenWireLabelStudio?: () => void;
}

const SIGNAL_OPTIONS = [
  { value: 'all', label: 'All Signals' },
  { value: 'video', label: 'Video' },
  { value: 'network', label: 'Network' },
  { value: 'audio-line', label: 'Line Audio' },
  { value: 'audio-mic', label: 'Microphone' },
  { value: 'audio-speaker', label: 'Speaker' },
  { value: 'dante', label: 'Dante' },
  { value: 'control', label: 'Control' },
  { value: 'usb', label: 'USB' },
  { value: 'power', label: 'Power' },
];

export const CableScheduleModal: React.FC<CableScheduleModalProps> = ({
  isOpen,
  onClose,
  sheets,
  activeSheetId,
  onUpdateCable,
  onOpenWireLabelStudio,
}) => {
  const [filterScope, setFilterScope] = useState<'current' | 'all'>('all');
  const [search, setSearch] = useState('');
  const [signalFilter, setSignalFilter] = useState<string>('all');
  const [measurementSystem, setMeasurementSystem] = useMeasurementSystem();
  const unit: 'meters' | 'feet' = measurementSystem === 'imperial' ? 'feet' : 'meters';
  const [modelPickerTargetCableId, setModelPickerTargetCableId] = useState<string | null>(null);

  const targetSheets =
    filterScope === 'current' ? sheets.filter((s) => s.id === activeSheetId) : sheets;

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
    const q = search.toLowerCase();
    const matchesSearch =
      !q ||
      row.cable.cableIdTag.toLowerCase().includes(q) ||
      row.fromDevName.toLowerCase().includes(q) ||
      row.toDevName.toLowerCase().includes(q) ||
      (row.fromLocation && row.fromLocation.toLowerCase().includes(q)) ||
      (row.toLocation && row.toLocation.toLowerCase().includes(q)) ||
      (row.cable.cableType && row.cable.cableType.toLowerCase().includes(q)) ||
      (row.cable.cableModelName && row.cable.cableModelName.toLowerCase().includes(q)) ||
      (row.cable.cableManufacturer && row.cable.cableManufacturer.toLowerCase().includes(q));

    const matchesSignal = signalFilter === 'all' || row.cable.signalCategory === signalFilter;
    return matchesSearch && matchesSignal;
  });

  const totalLengthMeters = filteredRows.reduce(
    (acc, row) => acc + (row.cable.lengthMeters || 5.0),
    0
  );
  const totalLengthFeet = Math.round(totalLengthMeters * METERS_TO_FEET);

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
      modelTakeoffMap[key].totalFeet = Math.round(
        modelTakeoffMap[key].totalMeters * METERS_TO_FEET
      );
    }
  });

  const takeoffList = Object.values(modelTakeoffMap).sort((a, b) => b.totalMeters - a.totalMeters);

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
    const link = document.createElement('a');
    link.setAttribute('href', encodeURI(csvContent));
    link.setAttribute('download', 'AV_Cable_Schedule_RunList.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <>
      <AppModal
        isOpen={isOpen}
        onClose={onClose}
        title={
          <span className="inline-flex items-center gap-2">
            <span>Cable Schedule &amp; Wire Run List</span>
            <Chip size="sm" variant="soft" className="font-mono text-[10px] h-5 px-2 tabular-nums">
              {filteredRows.length} cables
            </Chip>
          </span>
        }
        subtitle="Inspect point-to-point terminations, assign bulk cable models, edit lengths, and export pull lists"
        icon={<FileSpreadsheet className="w-4 h-4 text-amber-400" />}
        maxWidthClass="max-w-6xl"
        bodyClassName="p-0 flex flex-col overflow-hidden"
        footer={
          <>
            <span className="text-xs text-muted font-mono tabular-nums">
              Showing {filteredRows.length} total cable runs · Total Pull:{' '}
              <strong className="text-foreground">
                {unit === 'meters'
                  ? `${Math.round(totalLengthMeters)} m (${totalLengthFeet} ft)`
                  : `${totalLengthFeet} ft (${Math.round(totalLengthMeters)} m)`}
              </strong>
            </span>
            <div className="flex items-center gap-2">
              {onOpenWireLabelStudio && (
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => {
                    onClose();
                    onOpenWireLabelStudio();
                  }}
                  className="gap-1.5 border border-border whitespace-nowrap"
                >
                  <Tag className="w-3.5 h-3.5 text-sky-400" />
                  <span>Wire Labels</span>
                </Button>
              )}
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
        {/* Filter Controls & Unit Toggle Toolbar */}
        <div className="p-3.5 border-b border-border flex flex-wrap items-center justify-between gap-3 bg-background/50 text-xs shrink-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <ToggleButtonGroup
              aria-label="Sheet Scope"
              selectionMode="single"
              disallowEmptySelection
              size="sm"
              selectedKeys={new Set([filterScope])}
              onSelectionChange={(keys) => {
                const first = Array.from(keys)[0];
                if (first) setFilterScope(first as 'all' | 'current');
              }}
              className="bg-background p-0.5 rounded-lg border border-border"
            >
              <ToggleButton
                id="all"
                className="h-7 px-2.5 text-[11px] rounded-md data-[selected]:bg-surface-tertiary data-[selected]:text-sky-300"
              >
                All Sheets ({sheets.length})
              </ToggleButton>
              <ToggleButton
                id="current"
                className="h-7 px-2.5 text-[11px] rounded-md data-[selected]:bg-surface-tertiary data-[selected]:text-sky-300"
              >
                Current Sheet
              </ToggleButton>
            </ToggleButtonGroup>

            <SearchField
              aria-label="Search cables"
              value={search}
              onChange={setSearch}
              className="w-56"
            >
              <SearchField.Group className="h-8 bg-field-background border border-field-border rounded-lg px-2 gap-1.5">
                <SearchField.SearchIcon className="w-3.5 h-3.5 text-muted shrink-0" />
                <SearchField.Input
                  placeholder="Search tag, device, model..."
                  className="text-xs bg-transparent text-foreground placeholder:text-field-placeholder"
                />
                <SearchField.ClearButton className="w-4 h-4" />
              </SearchField.Group>
            </SearchField>

            <div className="w-36">
              <AppSelect
                ariaLabel="Filter by signal type"
                value={signalFilter}
                onChange={setSignalFilter}
                options={SIGNAL_OPTIONS}
                size="sm"
              />
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="flex items-center gap-1.5">
              <Ruler className="w-3.5 h-3.5 text-sky-400" />
              <ToggleButtonGroup
                aria-label="Measurement Unit"
                selectionMode="single"
                disallowEmptySelection
                size="sm"
                selectedKeys={new Set([unit])}
                onSelectionChange={(keys) => {
                  const first = Array.from(keys)[0];
                  if (first === 'meters' || first === 'feet') {
                    setMeasurementSystem(first === 'feet' ? 'imperial' : 'metric');
                  }
                }}
                className="bg-background p-0.5 rounded-lg border border-border"
              >
                <ToggleButton
                  id="meters"
                  className="h-7 px-2.5 text-[11px] font-mono rounded-md data-[selected]:bg-accent/20 data-[selected]:text-sky-300"
                >
                  Metric (m)
                </ToggleButton>
                <ToggleButton
                  id="feet"
                  className="h-7 px-2.5 text-[11px] font-mono rounded-md data-[selected]:bg-accent/20 data-[selected]:text-sky-300"
                >
                  Imperial (ft)
                </ToggleButton>
              </ToggleButtonGroup>
            </div>
          </div>
        </div>

        {/* Spool Takeoff Summary Strip */}
        {takeoffList.length > 0 && (
          <div className="px-4 py-2 border-b border-border/70 bg-background/30 flex items-center gap-2 overflow-x-auto text-[11px] shrink-0">
            <span className="text-muted shrink-0 font-semibold uppercase tracking-wider text-[10px]">
              Spool Takeoff:
            </span>
            {takeoffList.slice(0, 5).map((item) => (
              <Chip
                key={item.modelName}
                size="sm"
                variant="soft"
                className="shrink-0 font-mono text-[10.5px] h-6 px-2 gap-1.5"
              >
                <span className="font-semibold text-foreground">{item.modelName}</span>
                <span className="text-sky-400 tabular-nums">
                  {unit === 'meters' ? `${Math.round(item.totalMeters)}m` : `${item.totalFeet}ft`}
                </span>
                <span className="text-muted text-[9.5px]">({item.count})</span>
              </Chip>
            ))}
            {takeoffList.length > 5 && (
              <span className="text-muted text-[10px] shrink-0 font-mono">
                +{takeoffList.length - 5} more
              </span>
            )}
          </div>
        )}

        {/* Cable Schedule Table */}
        <div className="flex-1 overflow-y-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-background sticky top-0 border-b border-border text-[11px] text-muted uppercase tracking-wider font-semibold z-10">
              <tr>
                <th className="py-2.5 px-4">Cable ID</th>
                <th className="py-2.5 px-3">Signal</th>
                <th className="py-2.5 px-3">Cable Model</th>
                <th className="py-2.5 px-3">Origin (Device : Port)</th>
                <th className="py-2.5 px-3">Destination (Device : Port)</th>
                <th className="py-2.5 px-3 text-right">Length ({unit === 'meters' ? 'm' : 'ft'})</th>
                <th className="py-2.5 px-4 text-center">Sheet</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-separator">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-muted">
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
                      className="hover:bg-surface-secondary/70 transition-colors group"
                    >
                      <td className="py-2 px-4 font-mono font-semibold text-foreground">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: row.cable.color }}
                          />
                          <span>{row.cable.cableIdTag}</span>
                        </div>
                      </td>

                      <td className="py-2 px-3">
                        <Chip size="sm" variant="soft" className="uppercase text-[10px] font-mono h-5 px-1.5">
                          {row.cable.signalCategory}
                        </Chip>
                      </td>

                      <td className="py-2 px-3">
                        <div className="flex items-center gap-2">
                          <div>
                            <div className="font-semibold text-foreground font-mono text-[11px] flex items-center gap-1.5">
                              <span>
                                {row.cable.cableModelName ||
                                  row.cable.cableType ||
                                  'Category Shielded'}
                              </span>
                              {row.cable.cableManufacturer && (
                                <Chip size="sm" color="accent" variant="soft" className="text-[9px] h-4 px-1.5 font-sans">
                                  {row.cable.cableManufacturer}
                                </Chip>
                              )}
                            </div>
                            {row.cable.cablePartNumber && (
                              <div className="text-[9.5px] font-mono text-muted">
                                PN: {row.cable.cablePartNumber}
                              </div>
                            )}
                          </div>
                          {onUpdateCable && (
                            <Button
                              isIconOnly
                              size="sm"
                              variant="ghost"
                              onPress={() => setModelPickerTargetCableId(row.cable.id)}
                              aria-label="Assign cable model from library"
                              className="h-6 w-6 min-w-6 opacity-0 group-hover:opacity-100 text-muted hover:text-sky-300"
                            >
                              <CableIcon className="w-3 h-3" />
                            </Button>
                          )}
                        </div>
                      </td>

                      <td className="py-2 px-3 text-foreground/90">
                        <div className="font-medium text-foreground">{row.fromDevName}</div>
                        <div className="text-muted font-mono text-[10px] flex items-center gap-1.5 flex-wrap">
                          <span>[{row.fromPortName}]</span>
                          {row.fromLocation && (
                            <span className="text-amber-400 text-[9.5px] inline-flex items-center gap-0.5">
                              <MapPin className="w-2.5 h-2.5" />
                              {row.fromLocation}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-2 px-3 text-foreground/90">
                        <div className="font-medium text-foreground">{row.toDevName}</div>
                        <div className="text-muted font-mono text-[10px] flex items-center gap-1.5 flex-wrap">
                          <span>[{row.toPortName}]</span>
                          {row.toLocation && (
                            <span className="text-amber-400 text-[9.5px] inline-flex items-center gap-0.5">
                              <MapPin className="w-2.5 h-2.5" />
                              {row.toLocation}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-2 px-3 text-right font-mono tabular-nums">
                        {onUpdateCable ? (
                          <div className="inline-flex items-center justify-end gap-1">
                            <LengthInput
                              key={row.cable.id}
                              ariaLabel={`Length for ${row.cable.cableIdTag}`}
                              valueMeters={row.cable.lengthMeters ?? 5.0}
                              system={measurementSystem}
                              minMeters={0.5}
                              step={unit === 'meters' ? 0.5 : 1}
                              fixedDecimals
                              onCommitMeters={(meters) =>
                                onUpdateCable(row.cable.id, {
                                  lengthMeters: meters,
                                  lengthSource: 'manual',
                                  lengthEstimate: undefined,
                                })
                              }
                              className="w-16 h-7 text-right font-mono text-xs px-1.5"
                            />
                            <span className="text-[10px] text-muted uppercase w-4">
                              {unit === 'meters' ? 'm' : 'ft'}
                            </span>
                          </div>
                        ) : (
                          <span className="text-foreground font-medium">
                            {displayLength} {unit === 'meters' ? 'm' : 'ft'}
                          </span>
                        )}
                        <div className="text-[9.5px] text-muted text-right">
                          {unit === 'meters' ? `(${ft} ft)` : `(${m.toFixed(1)} m)`}
                        </div>
                      </td>

                      <td className="py-2 px-4 text-center font-mono text-[11px] text-sky-400">
                        {row.sheetNumber}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </AppModal>

      {modelPickerTargetCableId && (() => {
        const targetCable = sheets
          .flatMap((s) => s.cables)
          .find((c) => c.id === modelPickerTargetCableId);
        return (
          <CableModelLibraryModal
            isOpen={Boolean(modelPickerTargetCableId)}
            onClose={() => setModelPickerTargetCableId(null)}
            initialCategory={targetCable?.signalCategory}
            selectedModelId={targetCable?.cableModelId}
            onSelectModel={(model) => {
              if (modelPickerTargetCableId && onUpdateCable) {
                const updates: Partial<CableConnection> = {
                  cableModelId: model.id,
                  cableModelName: model.model,
                  cableManufacturer: model.manufacturer,
                  cablePartNumber: model.partNumber,
                  cableType: model.fullName,
                };
                if (model.defaultColorHex) {
                  updates.color = model.defaultColorHex;
                }
                onUpdateCable(modelPickerTargetCableId, updates);
              }
              setModelPickerTargetCableId(null);
            }}
          />
        );
      })()}
    </>
  );
};
