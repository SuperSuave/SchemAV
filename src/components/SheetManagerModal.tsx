import React, { useState, useEffect } from 'react';
import { CanvasSheet } from '../types/cad';
import {
  Layers,
  Trash2,
  Copy,
  Plus,
  ArrowUp,
  ArrowDown,
  Check,
  ExternalLink,
} from 'lucide-react';
import {
  Alert,
  Button,
  Card,
  Chip,
  Input,
  Label,
  TextArea,
} from '@heroui/react';
import { AppModal } from './ui/HeroHelpers';
import { ESCAPE_PRIORITY, useEscapeDismiss } from '../hooks/useEscapeDismiss';
import {
  DEFAULT_PDF_PAGE_CONFIG,
  WorkspaceSheetGeometry,
  computeWorkspaceSheetGeometry,
} from '../utils/pdfPageSizes';
import { getDeviceLayout } from '../utils/cadLayout';
import { buildWiredPortMap } from '../utils/euroblock';
import { EuroblockDisplayMode } from '../types/cad';

interface SheetManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  sheets: CanvasSheet[];
  activeSheetId: string;
  onSelectSheet: (id: string) => void;
  onUpdateSheets: (sheets: CanvasSheet[]) => void;
  onAddSheet: () => void;
  sheetGeometry?: WorkspaceSheetGeometry;
  euroblockMode?: EuroblockDisplayMode;
}

export const SheetManagerModal: React.FC<SheetManagerModalProps> = ({
  isOpen,
  onClose,
  sheets,
  activeSheetId,
  onSelectSheet,
  onUpdateSheets,
  sheetGeometry: sheetGeometryProp,
  euroblockMode = 'wired',
}) => {
  const sheetGeometry =
    sheetGeometryProp ?? computeWorkspaceSheetGeometry(DEFAULT_PDF_PAGE_CONFIG);
  const getSheetOobDeviceCount = (sheet: CanvasSheet): number => {
    const wiredMap = buildWiredPortMap(sheet.cables);
    let oob = 0;
    for (const d of sheet.devices) {
      const lay = getDeviceLayout(d, { wiredPortIds: wiredMap.get(d.id), euroblockMode });
      if (
        d.x - lay.maxLeftOutset < sheetGeometry.safeBounds.minX ||
        d.x + lay.deviceWidth + lay.maxRightOutset > sheetGeometry.safeBounds.maxX ||
        d.y < sheetGeometry.safeBounds.minY ||
        d.y + lay.totalHeight > sheetGeometry.safeBounds.maxY
      ) {
        oob++;
      }
    }
    return oob;
  };
  const [localSheets, setLocalSheets] = useState<CanvasSheet[]>(() =>
    sheets.map((s) => ({ ...s }))
  );
  const [selectedEditId, setSelectedEditId] = useState<string>(activeSheetId);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setLocalSheets(sheets.map((s) => ({ ...s })));
      setSelectedEditId(activeSheetId);
      setDeleteConfirmId(null);
    }
  }, [isOpen, sheets, activeSheetId]);

  useEscapeDismiss(
    isOpen && deleteConfirmId !== null,
    () => setDeleteConfirmId(null),
    ESCAPE_PRIORITY.INLINE_CANCEL
  );

  const selectedSheet =
    localSheets.find((s) => s.id === selectedEditId) || localSheets[0];

  const handleUpdateField = (field: keyof CanvasSheet, value: string) => {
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
    const stamp = Date.now();
    const deviceIdMap = new Map<string, string>();
    const duplicatedDevices = sheet.devices.map((d, idx) => {
      const newId = `${d.id}-dup-${stamp}-${idx}`;
      deviceIdMap.set(d.id, newId);
      return {
        ...d,
        id: newId,
        x: d.x + 40,
        y: d.y + 40,
      };
    });

    const duplicatedCables = sheet.cables
      .filter((c) => !c.isCrossSheet && deviceIdMap.has(c.fromDeviceId) && deviceIdMap.has(c.toDeviceId))
      .map((c, idx) => ({
        ...c,
        id: `cbl-${stamp}-${idx}`,
        fromDeviceId: deviceIdMap.get(c.fromDeviceId)!,
        toDeviceId: deviceIdMap.get(c.toDeviceId)!,
        isCrossSheet: false,
        fromSheetId: undefined,
        toSheetId: undefined,
      }));

    const newSheet: CanvasSheet = {
      ...sheet,
      id: `sheet-${stamp}`,
      name: `${sheet.name} (Copy)`,
      sheetNumber: nextNum,
      devices: duplicatedDevices,
      cables: duplicatedCables,
      annotations: [],
    };
    const nextSheets = [...localSheets, newSheet];
    setLocalSheets(nextSheets);
    setSelectedEditId(newSheet.id);
  };

  const handleDeleteSheet = (id: string) => {
    if (localSheets.length <= 1) return;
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
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title={
        <span className="inline-flex items-center gap-2">
          <span>Manage &amp; Edit Drawing Sheets</span>
          <Chip size="sm" variant="soft" className="font-mono text-[10px] h-5 px-2">
            {localSheets.length} {localSheets.length === 1 ? 'Sheet' : 'Sheets'}
          </Chip>
        </span>
      }
      subtitle="Rename, reorder, duplicate, or configure drawing sheet numbers and properties"
      icon={<Layers className="w-4 h-4" />}
      maxWidthClass="max-w-3xl"
      bodyClassName="p-0 flex-1 overflow-hidden grid grid-cols-1 md:grid-cols-5 divide-y md:divide-y-0 md:divide-x divide-separator"
      footer={
        <>
          <span className="text-xs text-muted">
            Total Sheets: <span className="font-mono text-foreground">{localSheets.length}</span>
            <span className="mx-2 text-border">·</span>
            Print Size: <span className="font-mono text-sky-300">{sheetGeometry.titleBlockLabel}</span>
          </span>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" onPress={onClose}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" onPress={handleSaveAndApply} className="gap-1.5">
              <Check className="w-3.5 h-3.5" />
              <span>Apply Changes</span>
            </Button>
          </div>
        </>
      }
    >
      {/* Left Column: Sheet List */}
      <div className="md:col-span-2 p-4 bg-background/50 flex flex-col overflow-hidden">
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-semibold text-muted uppercase tracking-wider font-mono">
            Drawing Sheets
          </span>
          <Button size="sm" variant="secondary" onPress={handleAddNew} className="h-7 px-2 text-xs gap-1 text-sky-300">
            <Plus className="w-3.5 h-3.5" />
            <span>Add Sheet</span>
          </Button>
        </div>

        <div className="space-y-1.5 overflow-y-auto flex-1 pr-1">
          {localSheets.map((sheet, index) => {
            const isSelected = sheet.id === selectedEditId;
            const isCurrentlyActive = sheet.id === activeSheetId;

            return (
              <Card
                key={sheet.id}
                variant="secondary"
                onClick={() => setSelectedEditId(sheet.id)}
                className={`p-2.5 rounded-lg border text-left cursor-pointer transition-all flex-row items-center justify-between group shadow-none ${
                  isSelected
                    ? 'bg-accent/15 border-accent/50'
                    : 'bg-surface border-border hover:border-muted/50'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 mb-0.5">
                    <span className="font-mono text-xs font-bold text-sky-400">
                      {sheet.sheetNumber}
                    </span>
                    {isCurrentlyActive && (
                      <Chip size="sm" color="success" variant="soft" className="text-[9px] h-4 px-1.5">
                        Active
                      </Chip>
                    )}
                  </div>
                  <div className="text-xs text-foreground truncate font-medium">{sheet.name}</div>
                  <div className="text-[10px] text-muted flex items-center gap-2 mt-0.5 font-mono tabular-nums">
                    <span>{sheet.devices.length} devs</span>
                    <span>•</span>
                    <span>{sheet.cables.length} cables</span>
                    {(() => {
                      const oob = getSheetOobDeviceCount(sheet);
                      if (oob === 0) return null;
                      return (
                        <span className="text-amber-300">• {oob} outside margin</span>
                      );
                    })()}
                  </div>
                </div>

                <div
                  className="flex flex-col gap-0.5 ml-2 opacity-70 group-hover:opacity-100 transition-opacity"
                  onClick={(e) => e.stopPropagation()}
                >
                  <Button
                    isIconOnly
                    size="sm"
                    variant="ghost"
                    isDisabled={index === 0}
                    onPress={() => handleMoveSheet(index, 'up')}
                    aria-label="Move Sheet Up"
                    className="h-6 w-6 min-w-6 text-muted hover:text-foreground"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </Button>
                  <Button
                    isIconOnly
                    size="sm"
                    variant="ghost"
                    isDisabled={index === localSheets.length - 1}
                    onPress={() => handleMoveSheet(index, 'down')}
                    aria-label="Move Sheet Down"
                    className="h-6 w-6 min-w-6 text-muted hover:text-foreground"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      </div>

      {/* Right Column: Selected Sheet Editor */}
      <div className="md:col-span-3 p-5 overflow-y-auto space-y-4 flex flex-col justify-between">
        {selectedSheet ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-separator">
              <div>
                <span className="text-xs font-mono text-sky-400 font-bold">
                  {selectedSheet.sheetNumber}
                </span>
                <h3 className="text-sm font-semibold text-foreground">Edit Sheet Properties</h3>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={() => handleDuplicateSheet(selectedSheet)}
                  className="h-7 px-2.5 text-xs gap-1"
                >
                  <Copy className="w-3.5 h-3.5 text-sky-400" />
                  <span>Duplicate</span>
                </Button>
                {localSheets.length > 1 && (
                  <Button
                    size="sm"
                    variant="danger-soft"
                    onPress={() => setDeleteConfirmId(selectedSheet.id)}
                    className="h-7 px-2.5 text-xs gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </Button>
                )}
              </div>
            </div>

            {deleteConfirmId === selectedSheet.id && (
              <Alert status="danger" className="p-3 rounded-lg text-xs">
                <Alert.Indicator />
                <Alert.Content className="space-y-2 flex-1">
                  <Alert.Title className="text-xs font-semibold">
                    Delete {selectedSheet.sheetNumber} ({selectedSheet.name})?
                  </Alert.Title>
                  <Alert.Description className="text-[11px] block">
                    This will remove all {selectedSheet.devices.length} placed equipment and{' '}
                    {selectedSheet.cables.length} cables on this sheet.
                  </Alert.Description>
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <Button
                      size="sm"
                      variant="secondary"
                      onPress={() => setDeleteConfirmId(null)}
                      className="h-7 px-2.5 text-xs"
                    >
                      Cancel
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onPress={() => handleDeleteSheet(selectedSheet.id)}
                      className="h-7 px-3 text-xs font-semibold"
                    >
                      Yes, Delete Sheet
                    </Button>
                  </div>
                </Alert.Content>
              </Alert>
            )}

            <div className="space-y-1">
              <Label className="text-xs font-medium text-foreground/90">
                Drawing Sheet Number (Dwg No.)
              </Label>
              <Input
                type="text"
                fullWidth
                value={selectedSheet.sheetNumber}
                onChange={(e) => handleUpdateField('sheetNumber', e.target.value)}
                placeholder="e.g. AV-101 or AUD-01"
                className="h-9 px-3 text-sm font-mono"
              />
              <span className="text-[10px] text-muted block">
                Used for cross-sheet references, destination chevrons, and PDF sheet index
              </span>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-medium text-foreground/90">
                Sheet Title / System Name
              </Label>
              <Input
                type="text"
                fullWidth
                value={selectedSheet.name}
                onChange={(e) => handleUpdateField('name', e.target.value)}
                placeholder="e.g. Video & MTR Ingest Distribution"
                className="h-9 px-3 text-sm"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-medium text-foreground/90">
                Description &amp; Scope
              </Label>
              <TextArea
                fullWidth
                rows={3}
                value={selectedSheet.description || ''}
                onChange={(e) => handleUpdateField('description', e.target.value)}
                placeholder="Brief description of the subsystem schematic displayed on this sheet..."
                className="p-2.5 text-xs"
              />
            </div>

            <Card variant="secondary" className="p-3 bg-background/80 rounded-xl border border-border text-xs shadow-none">
              <div className="font-medium text-foreground/90 mb-2 flex items-center justify-between">
                <span>Sheet Schematic Inventory</span>
                <span className="font-mono text-sky-400 text-[11px]">
                  {selectedSheet.id === activeSheetId ? 'Currently Open' : 'Background Sheet'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 font-mono text-[11px] tabular-nums">
                <div className="p-2 bg-surface rounded-lg border border-border">
                  <div className="text-muted text-[9px] uppercase">Devices</div>
                  <div className="text-base font-bold text-foreground">
                    {selectedSheet.devices.length}
                  </div>
                </div>
                <div className="p-2 bg-surface rounded-lg border border-border">
                  <div className="text-muted text-[9px] uppercase">Cables</div>
                  <div className="text-base font-bold text-foreground">
                    {selectedSheet.cables.length}
                  </div>
                </div>
                <div className="p-2 bg-surface rounded-lg border border-border">
                  <div className="text-muted text-[9px] uppercase">Notes</div>
                  <div className="text-base font-bold text-foreground">
                    {selectedSheet.annotations.length}
                  </div>
                </div>
              </div>
            </Card>
          </div>
        ) : (
          <div className="text-center py-12 text-muted text-xs">
            Select a sheet to edit its properties
          </div>
        )}

        {selectedSheet && selectedSheet.id !== activeSheetId && (
          <Button
            fullWidth
            size="sm"
            variant="secondary"
            onPress={() => {
              onUpdateSheets(localSheets);
              onSelectSheet(selectedSheet.id);
              onClose();
            }}
            className="mt-3 gap-1.5 text-sky-300"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Switch Workspace to Sheet {selectedSheet.sheetNumber}</span>
          </Button>
        )}
      </div>
    </AppModal>
  );
};
