/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  CanvasSheet,
  ProjectMetadata,
  PlacedDevice,
  CableConnection,
  AnnotationPin,
  DeviceTemplate,
  SignalCategory,
} from './types/cad';
import {
  PROJECT_TEMPLATES,
  ProjectTemplate,
} from './data/templates';
import {
  DEFAULT_DEVICE_TEMPLATES,
  CABLE_COLOR_STANDARDS,
} from './data/defaultComponents';
import {
  validateAllCables,
  traceSignalPath,
} from './utils/validation';
import { calculateDeviceHeight, autoSpaceSheetDevices, getDeviceLayout, constrainDevicePosition } from './utils/cadLayout';

import { Header } from './components/Header';
import { Toolbar, ToolMode } from './components/Toolbar';
import { LibrarySidebar } from './components/LibrarySidebar';
import { Canvas } from './components/Canvas';
import { SignalValidationPanel } from './components/SignalValidationPanel';
import { CustomDeviceModal } from './components/CustomDeviceModal';
import { CableScheduleModal } from './components/CableScheduleModal';
import { SmartTapCalculatorModal } from './components/SmartTapCalculatorModal';
import { BomModal } from './components/BomModal';
import { RackElevationModal } from './components/RackElevationModal';
import { TemplatesModal } from './components/TemplatesModal';
import { PdfExportModal } from './components/PdfExportModal';
import { CollaborationModal } from './components/CollaborationModal';
import { ProjectMetadataModal } from './components/ProjectMetadataModal';
import { SheetManagerModal } from './components/SheetManagerModal';
import { findConstantVoltageZones, optimizeZoneTaps } from './utils/constantVoltage';

export default function App() {
  // --- PROJECT STATE ---
  const initialProject = PROJECT_TEMPLATES[0]; // Executive Boardroom
  const [metadata, setMetadata] = useState<ProjectMetadata>(initialProject.metadata);
  const [sheets, setSheets] = useState<CanvasSheet[]>(initialProject.sheets);
  const [activeSheetId, setActiveSheetId] = useState<string>(initialProject.sheets[0].id);

  // Editable standard and custom equipment libraries
  const [standardTemplates, setStandardTemplates] = useState<DeviceTemplate[]>(() => {
    try {
      const saved = localStorage.getItem('av_editable_standard_templates');
      return saved ? JSON.parse(saved) : DEFAULT_DEVICE_TEMPLATES;
    } catch {
      return DEFAULT_DEVICE_TEMPLATES;
    }
  });

  const [customTemplates, setCustomTemplates] = useState<DeviceTemplate[]>(() => {
    try {
      const saved = localStorage.getItem('av_custom_templates');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [editingTemplate, setEditingTemplate] = useState<DeviceTemplate | null>(null);

  const handleEditTemplate = (template: DeviceTemplate) => {
    setEditingTemplate(template);
    setIsCustomDeviceModalOpen(true);
  };

  const handleSaveTemplate = (savedTemplate: DeviceTemplate) => {
    const isCustom = customTemplates.some((t) => t.id === savedTemplate.id) || savedTemplate.id.startsWith('custom-');

    if (isCustom) {
      setCustomTemplates((prev) => {
        const exists = prev.some((t) => t.id === savedTemplate.id);
        const next = exists
          ? prev.map((t) => (t.id === savedTemplate.id ? savedTemplate : t))
          : [...prev, savedTemplate];
        localStorage.setItem('av_custom_templates', JSON.stringify(next));
        return next;
      });
    } else {
      setStandardTemplates((prev) => {
        const exists = prev.some((t) => t.id === savedTemplate.id);
        const next = exists
          ? prev.map((t) => (t.id === savedTemplate.id ? savedTemplate : t))
          : [...prev, savedTemplate];
        localStorage.setItem('av_editable_standard_templates', JSON.stringify(next));
        return next;
      });
    }
  };

  // Active Tool & Settings
  const [currentTool, setCurrentTool] = useState<ToolMode>('select');
  const [routingStyle, setRoutingStyle] = useState<'orthogonal' | 'curved' | 'direct' | 'wireless'>('orthogonal');
  const [selectedColorStandardId, setSelectedColorStandardId] = useState<string>('avixa-standard');
  const [isSimulatingSignal, setIsSimulatingSignal] = useState(false);
  const [snapToGrid, setSnapToGrid] = useState(true);

  // Canvas Viewport Transforms
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });

  // Selection
  const [selectedDeviceIds, setSelectedDeviceIds] = useState<Set<string>>(new Set());
  const [selectedCableId, setSelectedCableId] = useState<string | null>(null);

  const selectedDeviceId = useMemo(() => {
    return selectedDeviceIds.values().next().value || null;
  }, [selectedDeviceIds]);

  const setSelectedDeviceId = useCallback((id: string | null) => {
    setSelectedDeviceIds(id ? new Set([id]) : new Set());
  }, []);

  // Modals Visibility
  const [isValidationDrawerOpen, setIsValidationDrawerOpen] = useState(false);
  const [isCustomDeviceModalOpen, setIsCustomDeviceModalOpen] = useState(false);
  const [isCableScheduleOpen, setIsCableScheduleOpen] = useState(false);
  const [isSmartTapOpen, setIsSmartTapOpen] = useState(false);
  const [isBomOpen, setIsBomOpen] = useState(false);
  const [isRackOpen, setIsRackOpen] = useState(false);
  const [isTemplatesModalOpen, setIsTemplatesModalOpen] = useState(false);
  const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);
  const [isCollabOpen, setIsCollabOpen] = useState(false);
  const [isProjectMetadataOpen, setIsProjectMetadataOpen] = useState(false);
  const [isSheetManagerOpen, setIsSheetManagerOpen] = useState(false);

  // Persist custom templates
  useEffect(() => {
    localStorage.setItem('av_custom_templates', JSON.stringify(customTemplates));
  }, [customTemplates]);

  // Current Active Sheet
  const currentSheet = useMemo(() => {
    return sheets.find((s) => s.id === activeSheetId) || sheets[0];
  }, [sheets, activeSheetId]);

  // Active Color Standard Mapping
  const activeColorStandard = useMemo(() => {
    const std = CABLE_COLOR_STANDARDS.find((s) => s.id === selectedColorStandardId);
    return std ? std.mapping : CABLE_COLOR_STANDARDS[0].mapping;
  }, [selectedColorStandardId]);

  // Real-time Signal Validation (checks all project devices so cross-sheet links validate cleanly)
  const validationIssues = useMemo(() => {
    if (!currentSheet) return [];
    const allDevices = sheets.flatMap((s) => s.devices);
    return validateAllCables(allDevices, currentSheet.cables);
  }, [currentSheet, sheets]);

  // Live Path Tracer Computation - Only active when Tracer tool is explicitly chosen
  const { tracedDeviceIds, tracedCableIds } = useMemo(() => {
    if (!currentSheet || currentTool !== 'tracer') {
      return { tracedDeviceIds: new Set<string>(), tracedCableIds: new Set<string>() };
    }

    let targetDevId: string | null = null;
    if (selectedDeviceId) {
      targetDevId = selectedDeviceId;
    } else if (currentSheet.devices.length > 0) {
      // Trace first source by default in tracer mode
      targetDevId = currentSheet.devices[0].id;
    }

    if (targetDevId) {
      const trace = traceSignalPath(targetDevId, null, currentSheet.devices, currentSheet.cables);
      return { tracedDeviceIds: trace.deviceIds, tracedCableIds: trace.cableIds };
    }

    return { tracedDeviceIds: new Set<string>(), tracedCableIds: new Set<string>() };
  }, [currentSheet, selectedDeviceId, currentTool]);

  // Update devices on active sheet
  const handleUpdateDevices = useCallback(
    (newDevices: PlacedDevice[]) => {
      setSheets((prev) =>
        prev.map((s) => (s.id === activeSheetId ? { ...s, devices: newDevices } : s))
      );
    },
    [activeSheetId]
  );

  // Update a single device across whichever sheet contains it (for rack elevation & global updates)
  const handleUpdateDeviceAcrossSheets = useCallback((updatedDev: PlacedDevice) => {
    setSheets((prev) =>
      prev.map((s) => ({
        ...s,
        devices: s.devices.map((d) => (d.id === updatedDev.id ? updatedDev : d)),
      }))
    );
  }, []);

  // Update cables on active sheet and synchronize cross-sheet cables across sheets
  const handleUpdateCables = useCallback(
    (newCables: CableConnection[]) => {
      setSheets((prev) => {
        const curSheet = prev.find((s) => s.id === activeSheetId);
        const prevCables = curSheet ? curSheet.cables : [];
        const newCableIds = new Set(newCables.map((c) => c.id));
        const deletedIds = new Set(
          prevCables.filter((c) => !newCableIds.has(c.id)).map((c) => c.id)
        );

        return prev.map((s) => {
          if (s.id === activeSheetId) {
            return { ...s, cables: newCables };
          }
          // On other sheets, remove deleted cross-sheet cables, and update modified ones
          let otherCables = s.cables.filter((c) => !deletedIds.has(c.id));
          otherCables = otherCables.map((c) => {
            const matchingUpdated = newCables.find((nc) => nc.id === c.id);
            return matchingUpdated || c;
          });
          return { ...s, cables: otherCables };
        });
      });
    },
    [activeSheetId]
  );

  // Update a single cable property across whichever sheets contain it
  const handleUpdateCable = useCallback((cableId: string, updates: Partial<CableConnection>) => {
    setSheets((prev) =>
      prev.map((s) => ({
        ...s,
        cables: s.cables.map((c) => (c.id === cableId ? { ...c, ...updates } : c)),
      }))
    );
  }, []);

  // Create a new Cross-Sheet Cable connecting devices on two different sheets
  const handleCreateCrossSheetCable = useCallback(
    (
      targetSheetId: string,
      targetDeviceId: string,
      targetPortId: string,
      sourceDeviceId: string,
      sourcePortId: string,
      cableTag: string,
      cableType: string,
      signalCategory: SignalCategory
    ) => {
      const allDevs = sheets.flatMap((s) => s.devices);
      const srcDev = allDevs.find((d) => d.id === sourceDeviceId);
      const srcPort = srcDev
        ? [...srcDev.inputs, ...srcDev.outputs].find((p) => p.id === sourcePortId)
        : null;
      const isSourceOutput = srcPort ? srcPort.direction === 'output' : true;

      const fromDevId = isSourceOutput ? sourceDeviceId : targetDeviceId;
      const fromPId = isSourceOutput ? sourcePortId : targetPortId;
      const toDevId = isSourceOutput ? targetDeviceId : sourceDeviceId;
      const toPId = isSourceOutput ? targetPortId : sourcePortId;
      const fromSId = isSourceOutput ? activeSheetId : targetSheetId;
      const toSId = isSourceOutput ? targetSheetId : activeSheetId;

      const newCable: CableConnection = {
        id: `cable-cross-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        cableIdTag: cableTag,
        fromDeviceId: fromDevId,
        fromPortId: fromPId,
        toDeviceId: toDevId,
        toPortId: toPId,
        fromSheetId: fromSId,
        toSheetId: toSId,
        isCrossSheet: true,
        color: activeColorStandard[signalCategory] || '#38bdf8',
        signalCategory,
        cableType,
        lineStyle: 'orthogonal',
        lengthMeters: 15.0,
      };

      setSheets((prev) =>
        prev.map((s) => {
          if (s.id === fromSId || s.id === toSId) {
            const exists = s.cables.some((c) => c.id === newCable.id);
            return exists ? s : { ...s, cables: [...s.cables, newCable] };
          }
          return s;
        })
      );
    },
    [activeSheetId, activeColorStandard, sheets]
  );

  // Update annotations on active sheet
  const handleUpdateAnnotations = useCallback(
    (newAnnotations: AnnotationPin[]) => {
      setSheets((prev) =>
        prev.map((s) => (s.id === activeSheetId ? { ...s, annotations: newAnnotations } : s))
      );
    },
    [activeSheetId]
  );

  // Add device from template
  const handleAddDeviceFromTemplate = useCallback(
    (template: DeviceTemplate, x: number, y: number) => {
      const snapX = Math.round(x / 20) * 20;
      const snapY = Math.round(y / 20) * 20;
      const snapW = Math.round((template.width || 260) / 20) * 20;
      const calcH = calculateDeviceHeight({ inputs: template.inputs, outputs: template.outputs });

      let finalX = snapX;
      let finalY = snapY;
      if (currentSheet && currentSheet.devices.length > 0) {
        const tempLayout = getDeviceLayout({ inputs: template.inputs, outputs: template.outputs, width: snapW });
        const constrained = constrainDevicePosition(
          'new-device-placeholder',
          snapX,
          snapY,
          tempLayout,
          currentSheet.devices,
          currentSheet.cables
        );
        finalX = constrained.x;
        finalY = constrained.y;
      }

      const newDev: PlacedDevice = {
        id: `dev-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        templateId: template.id,
        model: template.model,
        productName: template.productName,
        modelNumber: template.modelNumber,
        manufacturer: template.manufacturer,
        category: template.category,
        rackUnits: template.rackUnits,
        x: finalX,
        y: finalY,
        width: snapW,
        height: calcH,
        inputs: template.inputs.map((p) => ({ ...p })),
        outputs: template.outputs.map((p) => ({ ...p })),
        hostname: template.hostname,
        ipAddress: template.ipAddress,
        location: template.location,
        rackWidth: template.rackWidth || 'full',
        rackHorizontalPosition: template.rackHorizontalPosition || 0,
        speakerTapWatts: template.speakerTapWatts,
        speakerVoltageMode: template.speakerVoltageMode || '70v',
        availableTaps: template.availableTaps ? [...template.availableTaps] : undefined,
        notes: template.notes,
      };

      if (currentSheet) {
        handleUpdateDevices([...currentSheet.devices, newDev]);
        setSelectedDeviceId(newDev.id);
        setSelectedCableId(null);
      }
    },
    [currentSheet, handleUpdateDevices]
  );

  // Auto-space current sheet devices maintaining 20px vertical space minimum and cable-type-aware horizontal raceways
  const handleAutoSpaceCurrentSheet = useCallback(() => {
    if (!currentSheet) return;
    const spaced = autoSpaceSheetDevices(currentSheet.devices, currentSheet.cables);
    handleUpdateDevices(spaced);
  }, [currentSheet, handleUpdateDevices]);

  // Add new sheet
  const handleAddSheet = () => {
    const nextNum = sheets.length + 1;
    const newSheet: CanvasSheet = {
      id: `sheet-${Date.now()}`,
      name: `System Subsystem ${nextNum}`,
      sheetNumber: `AV-10${nextNum}`,
      description: 'System single-line signal diagram',
      devices: [],
      cables: [],
      annotations: [],
    };
    setSheets([...sheets, newSheet]);
    setActiveSheetId(newSheet.id);
  };

  // Selection handler supporting single and multi-selection
  const handleSelectElement = (
    type: 'device' | 'cable' | null,
    id: string | null,
    isMulti: boolean = false
  ) => {
    if (type === 'device') {
      if (!id) {
        setSelectedDeviceIds(new Set());
      } else if (isMulti) {
        setSelectedDeviceIds((prev) => {
          const next = new Set(prev);
          if (next.has(id)) {
            next.delete(id);
          } else {
            next.add(id);
          }
          return next;
        });
      } else {
        setSelectedDeviceIds(new Set([id]));
      }
      setSelectedCableId(null);
    } else if (type === 'cable') {
      setSelectedCableId(id);
      setSelectedDeviceIds(new Set());
    } else {
      setSelectedDeviceIds(new Set());
      setSelectedCableId(null);
    }
  };

  const handleSelectMultipleDevices = useCallback((ids: string[], isAppend: boolean = false) => {
    setSelectedDeviceIds((prev) => {
      const next = isAppend ? new Set(prev) : new Set<string>();
      ids.forEach((id) => next.add(id));
      return next;
    });
    setSelectedCableId(null);
  }, []);

  // Delete selected item or items
  const handleDeleteSelected = () => {
    if (!currentSheet) return;

    if (selectedDeviceIds.size > 0) {
      handleUpdateDevices(currentSheet.devices.filter((d) => !selectedDeviceIds.has(d.id)));
      handleUpdateCables(
        currentSheet.cables.filter(
          (c) => !selectedDeviceIds.has(c.fromDeviceId) && !selectedDeviceIds.has(c.toDeviceId)
        )
      );
      setSelectedDeviceIds(new Set());
    } else if (selectedCableId) {
      handleUpdateCables(currentSheet.cables.filter((c) => c.id !== selectedCableId));
      setSelectedCableId(null);
    }
  };

  // Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore if typing in form controls or when a dialog is open
      const target = e.target as HTMLElement | null;
      if (
        !target ||
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
        target.isContentEditable ||
        document.querySelector('[role="dialog"]')
      ) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A')) {
        e.preventDefault();
        if (currentSheet) {
          handleSelectMultipleDevices(currentSheet.devices.map((d) => d.id));
        }
        return;
      }

      if (e.key === 'v' || e.key === 'V') setCurrentTool('select');
      if (e.key === 'w' || e.key === 'W') setCurrentTool('wire');
      if (e.key === 't' || e.key === 'T') setCurrentTool('tracer');
      if (e.key === 'c' || e.key === 'C') setCurrentTool('annotate');
      if (e.key === 'Delete' || e.key === 'Backspace') {
        handleDeleteSelected();
      }
      if (e.key === 'Escape') {
        setSelectedDeviceIds(new Set());
        setSelectedCableId(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  // Calculate live 70V / 100V overload status across project sheets
  const has70vOverload = useMemo(() => {
    const allDevs = sheets.flatMap((s) => s.devices);
    const allCabs = sheets.flatMap((s) => s.cables);
    const zones = findConstantVoltageZones(allDevs, allCabs);
    return zones.some((z) => z.isOverloaded);
  }, [sheets]);

  // Handle one-click automatic smart tap optimization for a specific 70V zone
  const handleAutoOptimizeZone = useCallback(
    (zoneId: string) => {
      const allDevs = sheets.flatMap((s) => s.devices);
      const allCabs = sheets.flatMap((s) => s.cables);
      const zones = findConstantVoltageZones(allDevs, allCabs);
      const targetZone = zones.find((z) => z.id === zoneId);
      if (!targetZone) return;

      const optimizations = optimizeZoneTaps(targetZone);
      const optMap = new Map(optimizations.map((o) => [o.speakerId, o.newTapWatts]));

      setSheets((prevSheets) =>
        prevSheets.map((sh) => ({
          ...sh,
          devices: sh.devices.map((d) =>
            optMap.has(d.id) ? { ...d, speakerTapWatts: optMap.get(d.id) } : d
          ),
        }))
      );
    },
    [sheets]
  );

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-background font-sans text-foreground antialiased select-none">
      {/* 3-Zone Clean Top Bar Contract */}
      <Header
        metadata={metadata}
        sheets={sheets}
        activeSheetId={activeSheetId}
        onSelectSheet={setActiveSheetId}
        onAddSheet={handleAddSheet}
        onOpenSheetManager={() => setIsSheetManagerOpen(true)}
        onOpenProjectMetadata={() => setIsProjectMetadataOpen(true)}
        validationIssues={validationIssues}
        onOpenPdfModal={() => setIsPdfModalOpen(true)}
        onOpenTemplatesModal={() => setIsTemplatesModalOpen(true)}
        onOpenCableSchedule={() => setIsCableScheduleOpen(true)}
        onOpenSmartTap={() => setIsSmartTapOpen(true)}
        has70vOverload={has70vOverload}
        onOpenBom={() => setIsBomOpen(true)}
        onOpenRack={() => setIsRackOpen(true)}
        onOpenCollab={() => setIsCollabOpen(true)}
        onToggleValidationDrawer={() => setIsValidationDrawerOpen(!isValidationDrawerOpen)}
        isValidationDrawerOpen={isValidationDrawerOpen}
      />

      {/* Primary CAD Toolbar */}
      <Toolbar
        currentTool={currentTool}
        onSelectTool={setCurrentTool}
        routingStyle={routingStyle}
        onChangeRoutingStyle={setRoutingStyle}
        selectedColorStandardId={selectedColorStandardId}
        onChangeColorStandard={setSelectedColorStandardId}
        isSimulatingSignal={isSimulatingSignal}
        onToggleSignalSimulation={() => setIsSimulatingSignal(!isSimulatingSignal)}
        zoom={zoom}
        onZoomIn={() => setZoom((z) => Math.min(2.5, z + 0.15))}
        onZoomOut={() => setZoom((z) => Math.max(0.3, z - 0.15))}
        onZoomReset={() => {
          setZoom(1);
          setPan({ x: 0, y: 0 });
        }}
        snapToGrid={snapToGrid}
        onToggleSnapToGrid={() => setSnapToGrid(!snapToGrid)}
        selectedElementCount={selectedDeviceIds.size > 0 ? selectedDeviceIds.size : selectedCableId ? 1 : 0}
        onDeleteSelected={handleDeleteSelected}
        onClearSheet={() => {
          handleUpdateDevices([]);
          handleUpdateCables([]);
        }}
        onAutoSpaceLayout={handleAutoSpaceCurrentSheet}
      />

      {/* Main Workspace: Sidebar + CAD Canvas */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Equipment Library Sidebar */}
        <LibrarySidebar
          templates={standardTemplates}
          customTemplates={customTemplates}
          onAddDeviceToCanvas={(template) => {
            // Place near center of visible viewport
            const canvasX = Math.round((-pan.x + 300) / zoom / 20) * 20;
            const canvasY = Math.round((-pan.y + 200) / zoom / 20) * 20;
            handleAddDeviceFromTemplate(template, Math.max(50, canvasX), Math.max(50, canvasY));
          }}
          onOpenCustomDeviceModal={() => {
            setEditingTemplate(null);
            setIsCustomDeviceModalOpen(true);
          }}
          onEditTemplate={handleEditTemplate}
        />

        {/* Interactive Schematic Drawing Canvas */}
        <div className="flex-1 flex flex-col overflow-hidden relative">
          <Canvas
            devices={currentSheet?.devices || []}
            cables={currentSheet?.cables || []}
            annotations={currentSheet?.annotations || []}
            currentTool={currentTool}
            routingStyle={routingStyle}
            activeColorStandard={activeColorStandard}
            isSimulatingSignal={isSimulatingSignal}
            tracedDeviceIds={tracedDeviceIds}
            tracedCableIds={tracedCableIds}
            validationIssues={validationIssues}
            zoom={zoom}
            pan={pan}
            snapToGrid={snapToGrid}
            onUpdateDevices={handleUpdateDevices}
            onUpdateCables={handleUpdateCables}
            onUpdateAnnotations={handleUpdateAnnotations}
            onPanChange={setPan}
            onSelectElement={handleSelectElement}
            selectedDeviceId={selectedDeviceId}
            selectedDeviceIds={selectedDeviceIds}
            onSelectMultipleDevices={handleSelectMultipleDevices}
            selectedCableId={selectedCableId}
            onAddDeviceFromTemplate={handleAddDeviceFromTemplate}
            sheets={sheets}
            currentSheetId={activeSheetId}
            onNavigateToSheet={(sheetId) => setActiveSheetId(sheetId)}
            onCreateCrossSheetCable={handleCreateCrossSheetCable}
            onOpenSmartTap={() => setIsSmartTapOpen(true)}
            onZoomChange={(newZoom, newPan) => {
              setZoom(newZoom);
              if (newPan) setPan(newPan);
            }}
            metadata={metadata}
            onOpenProjectMetadata={() => setIsProjectMetadataOpen(true)}
            onOpenSheetManager={() => setIsSheetManagerOpen(true)}
          />

          {/* Automatic Signal Flow Validation Inspector Drawer */}
          <SignalValidationPanel
            isOpen={isValidationDrawerOpen}
            onClose={() => setIsValidationDrawerOpen(false)}
            issues={validationIssues}
            totalCablesCount={currentSheet?.cables.length || 0}
            onSelectCable={(cableId) => {
              handleSelectElement('cable', cableId);
            }}
            onOpenSmartTap={() => setIsSmartTapOpen(true)}
            onAutoOptimizeZone={handleAutoOptimizeZone}
          />
        </div>
      </div>

      {/* Modals */}
      <CustomDeviceModal
        isOpen={isCustomDeviceModalOpen}
        onClose={() => {
          setIsCustomDeviceModalOpen(false);
          setEditingTemplate(null);
        }}
        onSaveTemplate={handleSaveTemplate}
        editingTemplate={editingTemplate}
      />

      <CableScheduleModal
        isOpen={isCableScheduleOpen}
        onClose={() => setIsCableScheduleOpen(false)}
        sheets={sheets}
        activeSheetId={activeSheetId}
        onUpdateCable={handleUpdateCable}
      />

      <SmartTapCalculatorModal
        isOpen={isSmartTapOpen}
        onClose={() => setIsSmartTapOpen(false)}
        sheets={sheets}
        activeSheetId={activeSheetId}
        onUpdateDevices={handleUpdateDevices}
        onUpdateDeviceAcrossSheets={handleUpdateDeviceAcrossSheets}
      />

      <BomModal
        isOpen={isBomOpen}
        onClose={() => setIsBomOpen(false)}
        sheets={sheets}
      />

      <RackElevationModal
        isOpen={isRackOpen}
        onClose={() => setIsRackOpen(false)}
        sheets={sheets}
        activeSheetId={activeSheetId}
        onUpdateDevices={handleUpdateDevices}
        onUpdateDeviceAcrossSheets={handleUpdateDeviceAcrossSheets}
      />

      <TemplatesModal
        isOpen={isTemplatesModalOpen}
        onClose={() => setIsTemplatesModalOpen(false)}
        onSelectTemplate={(template) => {
          setMetadata(template.metadata);
          setSheets(template.sheets);
          setActiveSheetId(template.sheets[0].id);
          setSelectedDeviceId(null);
          setSelectedCableId(null);
        }}
      />

      <PdfExportModal
        isOpen={isPdfModalOpen}
        onClose={() => setIsPdfModalOpen(false)}
        sheets={sheets}
        metadata={metadata}
        onUpdateMetadata={setMetadata}
      />

      <CollaborationModal
        isOpen={isCollabOpen}
        onClose={() => setIsCollabOpen(false)}
        sheets={sheets}
        metadata={metadata}
        onImportProject={(importedSheets, importedMeta) => {
          setSheets(importedSheets);
          setMetadata(importedMeta);
          setActiveSheetId(importedSheets[0]?.id || '');
          setSelectedDeviceId(null);
          setSelectedCableId(null);
        }}
        onResolveAnnotation={(pinId) => {
          setSheets((prev) =>
            prev.map((s) => ({
              ...s,
              annotations: s.annotations.map((a) =>
                a.id === pinId ? { ...a, status: 'resolved' } : a
              ),
            }))
          );
        }}
      />

      {/* Project Information & Revision History Modal */}
      <ProjectMetadataModal
        isOpen={isProjectMetadataOpen}
        onClose={() => setIsProjectMetadataOpen(false)}
        metadata={metadata}
        onUpdateMetadata={setMetadata}
      />

      {/* Drawing Sheet Management & Editing Modal */}
      <SheetManagerModal
        isOpen={isSheetManagerOpen}
        onClose={() => setIsSheetManagerOpen(false)}
        sheets={sheets}
        activeSheetId={activeSheetId}
        onSelectSheet={setActiveSheetId}
        onUpdateSheets={setSheets}
        onAddSheet={handleAddSheet}
      />
    </div>
  );
}
