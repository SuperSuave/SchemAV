/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  CanvasSheet,
  ProjectMetadata,
  PlacedDevice,
  CableConnection,
  AnnotationPin,
  AnnotationStatus,
  AnnotationTargetType,
  CanvasSymbol,
  LocationGroup,
  DeviceTemplate,
  SignalCategory,
  EuroblockDisplayMode,
  WorkspaceMode,
  CableCommissioningRecord,
  DeviceCommissioningRecord,
  MeasurementSystem,
  PhysicalLayout,
  PreflightRuleId,
  FieldTestPlan,
  FieldTestTarget,
  InstalledVendorPack,
  TeamLibrarySnapshot,
  VerifiedVendorPack,
} from './types/cad';
import {
  computeCommissioningStats,
  getCableCommissioningStatus,
  getUniqueProjectCables,
  loadPersistedProject,
  mergeCableCommissioning,
  savePersistedProject,
} from './utils/commissioning';
import {
  cloneTemplateAsNewProject,
  createProjectSnapshotHash,
  deleteSavedProject,
  duplicateSavedProject,
  loadSavedProjects,
  persistSavedProjects,
  ProjectStatePayload,
  SavedProjectRecord,
  saveProjectAsCopy,
  upsertSavedProject,
} from './utils/projectLibrary';
import { SYMBOL_PRESETS, SymbolPreset, createSymbolFromPreset } from './utils/cableSymbols';
import {
  PROJECT_TEMPLATES,
} from './data/templates';
import {
  DEFAULT_DEVICE_TEMPLATES,
  CABLE_COLOR_STANDARDS,
} from './data/defaultComponents';
import { VERIFIED_VENDOR_PACKS } from './data/vendorPacks';
import {
  CUSTOM_TEMPLATES_STORAGE_KEY,
  INSTALLED_PACKS_STORAGE_KEY,
  LIBRARY_UPDATED_AT_STORAGE_KEY,
  STANDARD_TEMPLATES_STORAGE_KEY,
  findTemplateDuplicates,
  getTemplateVersion,
  installVendorPack,
  mergeLibrarySnapshots,
  prepareTemplateForSave,
  restoreTemplateVersion,
  upsertInstalledPack,
} from './utils/deviceLibrary';
import {
  validateAllCables,
  traceSignalPath,
} from './utils/validation';
import {
  buildLayoutFixPlan,
  buildValidationFixPlan,
  planAutoWireChain,
} from './utils/validationFixes';
import type { IssueFixPlan, ValidationFixAction } from './utils/validationFixes';
import {
  PREFLIGHT_RULES,
  clearPreflightRuleDisabled,
  getDisabledPreflightRuleIds,
  runPreflightChecks,
  setPreflightRuleDisabled,
} from './utils/preflight';
import {
  calculateDeviceHeight,
  autoSpaceSheetDevices,
  getDeviceLayout,
  getDevicePortLocalY,
  constrainDevicePosition,
} from './utils/cadLayout';
import {
  PdfPageConfig,
  computeWorkspaceSheetGeometry,
  loadSavedPdfPageConfig,
  savePdfPageConfig,
} from './utils/pdfPageSizes';
import {
  arrangeDevicesByLocation,
  expandZonesToFitDevices,
  findBestEnclosingZone,
  generateLocationGroupsFromSheet,
  mergeLocationWithRackSuffix,
} from './utils/locationGroups';
import {
  autoCleanSheetLayout,
  computeSheetLayoutReport,
} from './utils/layoutHealth';

import { Header } from './components/Header';
import { Toolbar, ToolMode } from './components/Toolbar';
import { SheetBar } from './components/SheetBar';
import { CanvasZoomControl } from './components/CanvasZoomControl';
import { LibrarySidebar } from './components/LibrarySidebar';
import { SharedLibraryModal } from './components/SharedLibraryModal';
import { Canvas } from './components/Canvas';
import { SignalValidationPanel } from './components/SignalValidationPanel';
import { CustomDeviceModal } from './components/CustomDeviceModal';
import { VssxDuplicatePolicy, VssxImportModal } from './components/VssxImportModal';
import { findExistingTemplateDuplicate } from './utils/vssxParser';
import { CableScheduleModal } from './components/CableScheduleModal';
import { SmartTapCalculatorModal } from './components/SmartTapCalculatorModal';
import { PlaceMultipleSpeakersModal } from './components/PlaceMultipleSpeakersModal';
import {
  buildSpeakerBatchPlacement,
  SpeakerBatchConfig,
} from './utils/speakerBatchPlacement';
import { BomModal } from './components/BomModal';
import { RackElevationModal } from './components/RackElevationModal';
import { TemplatesModal } from './components/TemplatesModal';
import { PdfExportModal } from './components/PdfExportModal';
import { CollaborationModal } from './components/CollaborationModal';
import { ReviewModal } from './components/ReviewModal';
import { FieldTestPlanModal } from './components/FieldTestPlanModal';
import { ProjectMetadataModal } from './components/ProjectMetadataModal';
import { SheetManagerModal } from './components/SheetManagerModal';
import { QuickFindModal } from './components/QuickFindModal';
import { getCachedProjectSearchIndex } from './utils/projectSearch';
import type { ProjectSearchIndexCache, ProjectSearchResult } from './utils/projectSearch';
import { NewProjectModal } from './components/NewProjectModal';
import { OpenProjectModal } from './components/OpenProjectModal';
import { SaveProjectAsModal } from './components/SaveProjectAsModal';
import { CloseAppModal } from './components/CloseAppModal';
import {
  getDesktopBridge,
  isElectronDesktop,
  requestCloseWindow,
  requestMinimizeWindow,
  requestToggleMaximizeWindow,
  resolveWindowCloseAction,
} from './utils/desktopWindow';
import {
  CommissioningSidebar,
  CommissioningEntityTab,
} from './components/CommissioningSidebar';
import { CommissioningInspectorDrawer } from './components/CommissioningInspectorDrawer';
import { CommissioningImportModal } from './components/CommissioningImportModal';
import { applyCommissioningImport } from './utils/commissioningImport';
import type { CommissioningImportResult } from './utils/commissioningImport';
import { WireLabelStudioModal } from './components/WireLabelStudioModal';
import { AsBuiltReportModal } from './components/AsBuiltReportModal';
import {
  TerminationContextCable,
  TerminationLibraryModal,
} from './components/TerminationLibraryModal';
import { MobileFieldView } from './components/mobile/MobileFieldView';
import { LocationMapModal } from './components/LocationMapModal';
import { PreflightRulesModal } from './components/PreflightRulesModal';
import { CheckpointsModal } from './components/CheckpointsModal';
import { RevisionCompareModal } from './components/RevisionCompareModal';
import { TeamWorkspaceModal } from './components/TeamWorkspaceModal';
import { QrFieldLabelsModal } from './components/QrFieldLabelsModal';
import { DeviceImportModal, DeviceImportTarget } from './components/DeviceImportModal';
import { SpecSheetDraftModal } from './components/SpecSheetDraftModal';
import { BrowserCaptureModal } from './components/BrowserCaptureModal';
import {
  SpecCapturePayload,
  decodeSpecCaptureToken,
  extractSpecCaptureToken,
  hasSpecCaptureToken,
  stripSpecCaptureFromUrl,
} from './utils/specCapture';
import { FieldQrTarget, parseFieldQrLink } from './utils/fieldQr';
import { exportProjectToDxf } from './utils/dxf';
import { useProjectHistory } from './hooks/useProjectHistory';
import { useTeamWorkspace } from './hooks/useTeamWorkspace';
import {
  TeamProjectStatePayload,
  canRoleEditProject,
  canRolePushState,
  mergeTeamProjectState,
} from './utils/teamWorkspace';
import {
  dbApplyProjectChanges,
  dbSaveActiveProject,
  hydrateWorkspaceFromDb,
} from './utils/workspaceDb';
import { ProjectSnapshot } from './utils/projectHistory';
import { buildHandoverPackage, triggerBlobDownload } from './utils/handoverPackage';
import {
  CableLengthUpdate,
  applyCableLengthUpdates,
} from './utils/physicalLayout';
import { findConstantVoltageZones, optimizeZoneTaps } from './utils/constantVoltage';
import { getCableLengthUnit, getMeasurementSystem } from './utils/measurementUnits';
import { useViewportMode } from './utils/mobileField';
import { buildWiredPortMap, isEuroblockPort, shouldExpandEuroblock } from './utils/euroblock';
import {
  appendAnnotationReply,
  applyAnnotationStatus,
  createAnnotationReply,
  createReviewAnnotation,
  getTargetAnchor,
  isReviewReadyForApproval,
  summarizeReview,
} from './utils/review';
import {
  getAcceptanceReadiness,
  getFieldTestPlanSummary,
  isAcceptedWithOpenWork,
  resolveFieldTargetSheet,
} from './utils/fieldTestPlan';
import {
  computeFitToContentViewport,
  zoomAroundAnchor,
} from './utils/canvasNavigation';
import { ESCAPE_PRIORITY, useEscapeDismiss } from './hooks/useEscapeDismiss';

export default function App() {
  // --- PROJECT STATE (auto-persisted to localStorage) ---
  const initialProjectState = useMemo(() => {
    const persisted = loadPersistedProject();
    if (persisted) return persisted;
    const fallback = PROJECT_TEMPLATES[0];
    return {
      metadata: fallback.metadata,
      sheets: fallback.sheets,
      activeSheetId: fallback.sheets[0].id,
    };
  }, []);

  const [metadata, setMetadataBase] = useState<ProjectMetadata>(initialProjectState.metadata);
  const [sheets, setSheetsBase] = useState<CanvasSheet[]>(initialProjectState.sheets);
  const [activeSheetId, setActiveSheetId] = useState<string>(initialProjectState.activeSheetId);

  // Shared PDF / Workspace Sheet Page Size (keeps Canvas, Auto-Layout, Checks & PDF Export in 1:1 parity)
  const [pdfPageConfig, setPdfPageConfig] = useState<PdfPageConfig>(loadSavedPdfPageConfig);
  const sheetGeometry = useMemo(
    () => computeWorkspaceSheetGeometry(pdfPageConfig),
    [pdfPageConfig]
  );
  const handleChangePdfPageConfig = useCallback((nextConfig: PdfPageConfig) => {
    setPdfPageConfig(nextConfig);
    savePdfPageConfig(nextConfig);
  }, []);

  // Workspace Mode: Design vs. Live Field Commissioning
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>('design');
  const [commissioningEntityTab, setCommissioningEntityTab] =
    useState<CommissioningEntityTab>('cables');

  // Responsive Handheld / Field View Mode (handles high-DPI portrait + coarse-pointer landscape phones)
  const { isFieldViewActive, openFieldView, openCanvasView } = useViewportMode();

  // Left Sidebar Visibility (Equipment Library defaults to collapsed for maximum canvas room)
  const [isLibraryOpen, setIsLibraryOpen] = useState(false);
  const [isCommissionSidebarOpen, setIsCommissionSidebarOpen] = useState(true);
  const isSidebarOpen =
    workspaceMode === 'commission' ? isCommissionSidebarOpen : isLibraryOpen;

  const handleToggleSidebar = useCallback(() => {
    if (workspaceMode === 'commission') {
      setIsCommissionSidebarOpen((prev) => !prev);
    } else {
      setIsLibraryOpen((prev) => !prev);
    }
  }, [workspaceMode]);

  // Editable standard and custom equipment libraries
  const [standardTemplates, setStandardTemplates] = useState<DeviceTemplate[]>(() => {
    try {
      const saved = localStorage.getItem(STANDARD_TEMPLATES_STORAGE_KEY);
      return saved ? JSON.parse(saved) : DEFAULT_DEVICE_TEMPLATES;
    } catch {
      return DEFAULT_DEVICE_TEMPLATES;
    }
  });

  const [customTemplates, setCustomTemplates] = useState<DeviceTemplate[]>(() => {
    try {
      const saved = localStorage.getItem(CUSTOM_TEMPLATES_STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [installedPacks, setInstalledPacks] = useState<InstalledVendorPack[]>(() => {
    try {
      const saved = localStorage.getItem(INSTALLED_PACKS_STORAGE_KEY);
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [libraryUpdatedAt, setLibraryUpdatedAt] = useState<string>(() => {
    try {
      return localStorage.getItem(LIBRARY_UPDATED_AT_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [lastLibrarySyncedAt, setLastLibrarySyncedAt] = useState<string | null>(null);

  // Refs let early handlers call edit guards and stamp the current team author safely.
  const guardEditRef = useRef<() => boolean>(() => true);
  const teamAuthorRef = useRef('Team Member');
  const guardLibraryEdit = useCallback((): boolean => guardEditRef.current(), []);

  const markLibraryChanged = useCallback((now: string = new Date().toISOString()) => {
    setLibraryUpdatedAt(now);
    try {
      localStorage.setItem(LIBRARY_UPDATED_AT_STORAGE_KEY, now);
    } catch {
      // Ignore storage quota errors for the timestamp; the library still updates in memory.
    }
    return now;
  }, []);

  const [editingTemplate, setEditingTemplate] = useState<DeviceTemplate | null>(null);

  const handleEditTemplate = (template: DeviceTemplate) => {
    if (!guardLibraryEdit()) return;
    setEditingTemplate(template);
    setIsCustomDeviceModalOpen(true);
  };

  const handleSaveTemplate = (savedTemplate: DeviceTemplate) => {
    if (!guardLibraryEdit()) return;
    const now = new Date().toISOString();
    const author = teamAuthorRef.current;
    const isCustom =
      customTemplates.some((t) => t.id === savedTemplate.id) ||
      savedTemplate.id.startsWith('custom-') ||
      savedTemplate.id.startsWith('vssx-');

    if (isCustom) {
      const existing = customTemplates.find((t) => t.id === savedTemplate.id);
      const prepared = prepareTemplateForSave(existing, savedTemplate, author, now);
      const duplicates = existing
        ? []
        : findTemplateDuplicates(prepared, standardTemplates, customTemplates);
      const next = existing
        ? customTemplates.map((t) => (t.id === prepared.id ? prepared : t))
        : [...customTemplates, prepared];
      setCustomTemplates(next);
      localStorage.setItem(CUSTOM_TEMPLATES_STORAGE_KEY, JSON.stringify(next));
      markLibraryChanged(now);
      if (duplicates.length > 0) {
        const match = duplicates[0];
        setZoneNotice({
          message: `Saved "${prepared.productName || prepared.model}" in Custom Library. Duplicate warning: it matches "${match.template.productName || match.template.model}" in the ${
            match.source === 'custom' ? 'custom' : 'gear'
          } library. Open Shared device library to resolve duplicates.`,
        });
      }
    } else {
      const existing = standardTemplates.find((t) => t.id === savedTemplate.id);
      const prepared = prepareTemplateForSave(existing, savedTemplate, author, now);
      const duplicates = existing
        ? []
        : findTemplateDuplicates(prepared, standardTemplates, customTemplates);
      const next = existing
        ? standardTemplates.map((t) => (t.id === prepared.id ? prepared : t))
        : [...standardTemplates, prepared];
      setStandardTemplates(next);
      localStorage.setItem(STANDARD_TEMPLATES_STORAGE_KEY, JSON.stringify(next));
      markLibraryChanged(now);
      if (duplicates.length > 0) {
        const match = duplicates[0];
        setZoneNotice({
          message: `Saved "${prepared.productName || prepared.model}" in the gear library. Duplicate warning: it matches "${match.template.productName || match.template.model}" in the ${
            match.source === 'custom' ? 'custom' : 'gear'
          } library. Open Shared device library to resolve duplicates.`,
        });
      }
    }
  };

  const handleImportVssxTemplates = (
    importedTemplates: DeviceTemplate[],
    duplicatePolicy: VssxDuplicatePolicy
  ) => {
    if (!guardLibraryEdit()) return;
    if (importedTemplates.length === 0) return;

    const now = new Date().toISOString();
    const author = teamAuthorRef.current;
    let addedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;

    const next = [...customTemplates];
    const existingIds = new Set(next.map((t) => t.id));

    for (const incoming of importedTemplates) {
      const match = findExistingTemplateDuplicate(incoming, next, []);

      if (match && match.source === 'custom') {
        if (duplicatePolicy === 'skip') {
          skippedCount += 1;
          continue;
        }
        if (duplicatePolicy === 'replace') {
          const idx = next.findIndex((t) => t.id === match.template.id);
          if (idx >= 0) {
            next[idx] = prepareTemplateForSave(
              next[idx],
              { ...incoming, id: match.template.id },
              author,
              now
            );
            updatedCount += 1;
            continue;
          }
        }
        // keep-both: generate unique ID
        let uniqueId = `${incoming.id}-${Date.now()}`;
        let suffix = 2;
        while (existingIds.has(uniqueId)) {
          uniqueId = `${incoming.id}-${Date.now()}-${suffix++}`;
        }
        existingIds.add(uniqueId);
        next.push(prepareTemplateForSave(undefined, { ...incoming, id: uniqueId }, author, now));
        addedCount += 1;
      } else {
        let finalId = incoming.id;
        let suffix = 2;
        while (existingIds.has(finalId)) {
          finalId = `${incoming.id}-${suffix++}`;
        }
        existingIds.add(finalId);
        next.push(
          prepareTemplateForSave(undefined, { ...incoming, id: finalId }, author, now)
        );
        addedCount += 1;
      }
    }

    localStorage.setItem(CUSTOM_TEMPLATES_STORAGE_KEY, JSON.stringify(next));
    setCustomTemplates(next);
    markLibraryChanged(now);
    setWorkspaceMode('design');
    setIsLibraryOpen(true);
    setCustomTabFocusSignal((c) => c + 1);

    const summaryParts: string[] = [];
    if (addedCount > 0) summaryParts.push(`${addedCount} added`);
    if (updatedCount > 0) summaryParts.push(`${updatedCount} updated`);
    if (skippedCount > 0) summaryParts.push(`${skippedCount} skipped`);

    setZoneNotice({
      message: `Visio stencil import complete (${summaryParts.join(', ') || '0 changes'}) in Custom Library.`,
    });
  };

  const handleDeleteCustomTemplate = (templateId: string) => {
    if (!guardLibraryEdit()) return;
    const removed = customTemplates.find((t) => t.id === templateId);
    const next = customTemplates.filter((t) => t.id !== templateId);
    localStorage.setItem(CUSTOM_TEMPLATES_STORAGE_KEY, JSON.stringify(next));
    setCustomTemplates(next);
    markLibraryChanged();
    if (removed) {
      setZoneNotice({
        message: `Removed "${removed.productName || removed.model}" from the Custom Library.`,
      });
    }
  };

  const handleInstallVendorPack = (pack: VerifiedVendorPack) => {
    if (!guardLibraryEdit()) return;
    const now = new Date().toISOString();
    const result = installVendorPack(standardTemplates, pack, now);
    const nextPacks = upsertInstalledPack(installedPacks, result.installed);
    setStandardTemplates(result.standardTemplates);
    localStorage.setItem(STANDARD_TEMPLATES_STORAGE_KEY, JSON.stringify(result.standardTemplates));
    setInstalledPacks(nextPacks);
    localStorage.setItem(INSTALLED_PACKS_STORAGE_KEY, JSON.stringify(nextPacks));
    markLibraryChanged(now);
    setZoneNotice({
      message: `Applied verified pack "${pack.name}" v${pack.version}: ${result.addedCount} added, ${result.updatedCount} updated, ${result.unchangedCount} unchanged.`,
    });
  };

  const handleRestoreTemplateVersion = (
    templateId: string,
    source: 'standard' | 'custom',
    version: number
  ) => {
    if (!guardLibraryEdit()) return;
    const now = new Date().toISOString();
    const author = teamAuthorRef.current;
    const list = source === 'custom' ? customTemplates : standardTemplates;
    const existing = list.find((template) => template.id === templateId);
    if (!existing) return;
    const restored = restoreTemplateVersion(existing, version, author, now);
    if (!restored) {
      setZoneNotice({ message: `Version ${version} is not available for this template.` });
      return;
    }
    const next = list.map((template) => (template.id === templateId ? restored : template));
    if (source === 'custom') {
      setCustomTemplates(next);
      localStorage.setItem(CUSTOM_TEMPLATES_STORAGE_KEY, JSON.stringify(next));
    } else {
      setStandardTemplates(next);
      localStorage.setItem(STANDARD_TEMPLATES_STORAGE_KEY, JSON.stringify(next));
    }
    markLibraryChanged(now);
    setZoneNotice({
      message: `Restored "${restored.productName || restored.model}" from version ${version} as v${getTemplateVersion(restored)}.`,
    });
  };

  // Active Tool & Settings
  const [currentTool, setCurrentTool] = useState<ToolMode>('select');
  const [routingStyle, setRoutingStyle] = useState<'orthogonal' | 'curved' | 'direct' | 'wireless'>('orthogonal');
  const [euroblockMode, setEuroblockMode] = useState<EuroblockDisplayMode>('wired');
  const [selectedColorStandardId, setSelectedColorStandardId] = useState<string>('avixa-standard');
  const [isSimulatingSignal, setIsSimulatingSignal] = useState(false);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [showLocationZones, setShowLocationZones] = useState(true);
  const [zoneNotice, setZoneNotice] = useState<{
    message: string;
    suggestArrange?: boolean;
  } | null>(null);

  useEffect(() => {
    if (!zoneNotice) return;
    const timer = window.setTimeout(() => setZoneNotice(null), 5500);
    return () => window.clearTimeout(timer);
  }, [zoneNotice]);

  // --- TEAM WORKSPACE (local-first presence, roles, optional cloud relay) ---
  const activeSheetLabel = useMemo(() => {
    const sheet = sheets.find((s) => s.id === activeSheetId) || sheets[0];
    if (!sheet) return 'No sheet';
    return sheet.sheetNumber ? `${sheet.sheetNumber} · ${sheet.name}` : sheet.name;
  }, [sheets, activeSheetId]);

  const librarySnapshot = useMemo<TeamLibrarySnapshot>(
    () => ({
      templates: customTemplates,
      standardTemplates,
      installedPacks,
      updatedAt: libraryUpdatedAt,
    }),
    [customTemplates, standardTemplates, installedPacks, libraryUpdatedAt]
  );

  const latestProjectRef = useRef({ metadata, sheets, activeSheetId });
  latestProjectRef.current = { metadata, sheets, activeSheetId };
  const latestLibraryRef = useRef(librarySnapshot);
  latestLibraryRef.current = librarySnapshot;
  const resetHistoryRef = useRef<((nextSnapshot?: ProjectSnapshot) => void) | null>(null);

  const handleTeamRemoteMerge = useCallback((remote: TeamProjectStatePayload): boolean => {
    const latest = latestProjectRef.current;
    if (remote.projectId && remote.projectId !== latest.metadata.id) return false;
    const result = mergeTeamProjectState(
      latest.sheets,
      latest.metadata,
      remote.sheets,
      remote.metadata
    );

    let libraryChanged = false;
    if (remote.library) {
      const latestLibrary = latestLibraryRef.current;
      const mergedLibrary = mergeLibrarySnapshots(latestLibrary, remote.library);
      if (mergedLibrary.changed) {
        libraryChanged = true;
        const nextCustom = mergedLibrary.library.templates;
        let nextStandard =
          mergedLibrary.library.standardTemplates ?? latestLibrary.standardTemplates ?? [];

        // Legacy peers may send an installed-pack record without verified gear templates.
        // Apply those packs so gear templates carry the same verified metadata.
        for (const pack of VERIFIED_VENDOR_PACKS) {
          if (!mergedLibrary.changedPackIds.includes(pack.id)) continue;
          const record = mergedLibrary.library.installedPacks.find(
            (entry) => entry.packId === pack.id
          );
          if (!record) continue;
          const packResult = installVendorPack(
            nextStandard,
            pack,
            record.installedAt || new Date().toISOString()
          );
          if (packResult.addedCount > 0 || packResult.updatedCount > 0) {
            nextStandard = packResult.standardTemplates;
          }
        }

        setCustomTemplates(nextCustom);
        localStorage.setItem(CUSTOM_TEMPLATES_STORAGE_KEY, JSON.stringify(nextCustom));
        setStandardTemplates(nextStandard);
        localStorage.setItem(STANDARD_TEMPLATES_STORAGE_KEY, JSON.stringify(nextStandard));
        setInstalledPacks(mergedLibrary.library.installedPacks);
        localStorage.setItem(
          INSTALLED_PACKS_STORAGE_KEY,
          JSON.stringify(mergedLibrary.library.installedPacks)
        );
        setLibraryUpdatedAt(mergedLibrary.library.updatedAt);
        if (mergedLibrary.library.updatedAt) {
          localStorage.setItem(
            LIBRARY_UPDATED_AT_STORAGE_KEY,
            mergedLibrary.library.updatedAt
          );
        }
        setLastLibrarySyncedAt(new Date().toISOString());
      }
    }

    if (!result.changed && !libraryChanged) return false;

    if (result.changed) {
      // Absorb teammate changes into the history baseline so Undo cannot revert
      // merged remote work and auto-sync cannot push that reversion back.
      resetHistoryRef.current?.({
        metadata: result.metadata,
        sheets: result.sheets,
        activeSheetId: latest.activeSheetId,
      });
      setMetadataBase(result.metadata);
      setSheetsBase(result.sheets);
      setSelectedDeviceIds(new Set());
      setSelectedCableId(null);
      setSelectedSymbolId(null);
      setSelectedLocationGroupId(null);
      setLastImportUndo(null);
    }
    return true;
  }, []);

  const team = useTeamWorkspace({
    projectName: metadata.name,
    activeSheetId,
    activeSheetLabel,
    metadata,
    sheets,
    library: librarySnapshot,
    onRemoteMerge: handleTeamRemoteMerge,
  });
  teamAuthorRef.current = team.identity.name;
  const isViewerRole = !canRoleEditProject(team.identity.role);
  const canEditRef = useRef(!isViewerRole);
  canEditRef.current = !isViewerRole;

  const showViewerReadOnlyNotice = useCallback(() => {
    setZoneNotice({
      message: 'Viewer mode is read-only. Open Team Workspace to switch to Editor or Owner.',
    });
  }, []);

  const guardEdit = useCallback((): boolean => {
    if (canEditRef.current) return true;
    showViewerReadOnlyNotice();
    return false;
  }, [showViewerReadOnlyNotice]);
  guardEditRef.current = guardEdit;

  // All normal edit handlers go through these guarded setters; internal loads and
  // remote merges use the raw setters so Viewers can still open and receive projects.
  const setMetadata = useCallback<React.Dispatch<React.SetStateAction<ProjectMetadata>>>(
    (action) => {
      if (!canEditRef.current) {
        showViewerReadOnlyNotice();
        return;
      }
      setMetadataBase((prev) => {
        const next = typeof action === 'function' ? action(prev) : action;
        if (next === prev) return prev;
        // Stamp title-block edits so team sync can pick the newer metadata.
        const titleChanged = (
          ['name', 'client', 'location', 'engineer', 'company', 'revision', 'notes'] as const
        ).some((field) => (prev[field] ?? '') !== (next[field] ?? ''));
        return titleChanged ? { ...next, metadataUpdatedAt: new Date().toISOString() } : next;
      });
    },
    [showViewerReadOnlyNotice]
  );

  const setSheets = useCallback<React.Dispatch<React.SetStateAction<CanvasSheet[]>>>(
    (action) => {
      if (!canEditRef.current) {
        showViewerReadOnlyNotice();
        return;
      }
      setSheetsBase(action);
    },
    [showViewerReadOnlyNotice]
  );

  // Canvas Viewport Transforms (framed for the default Extron IN1608 xi MA 70 schematic)
  const [zoom, setZoom] = useState(0.65);
  const [pan, setPan] = useState({ x: 12, y: 12 });

  // Selection
  const [selectedDeviceIds, setSelectedDeviceIds] = useState<Set<string>>(new Set());
  const [selectedCableId, setSelectedCableId] = useState<string | null>(null);
  const [selectedSymbolId, setSelectedSymbolId] = useState<string | null>(null);
  const [selectedLocationGroupId, setSelectedLocationGroupId] = useState<string | null>(null);
  const [activeSymbolPreset, setActiveSymbolPreset] = useState<SymbolPreset>(SYMBOL_PRESETS[0]);

  const selectedDeviceId = useMemo(() => {
    return selectedDeviceIds.values().next().value || null;
  }, [selectedDeviceIds]);

  const setSelectedDeviceId = useCallback((id: string | null) => {
    setSelectedDeviceIds(id ? new Set([id]) : new Set());
  }, []);

  // Undo/redo history and named project checkpoints
  const applyHistorySnapshot = useCallback((snapshot: ProjectSnapshot) => {
    setMetadata(snapshot.metadata);
    setSheets(snapshot.sheets);
    const validSheetId = snapshot.sheets.some((s) => s.id === snapshot.activeSheetId)
      ? snapshot.activeSheetId
      : snapshot.sheets[0]?.id || '';
    if (validSheetId) setActiveSheetId(validSheetId);
    setSelectedDeviceIds(new Set());
    setSelectedCableId(null);
    setSelectedSymbolId(null);
    setSelectedLocationGroupId(null);
  }, []);

  const {
    canUndo,
    canRedo,
    undo: handleUndo,
    redo: handleRedo,
    resetHistory,
    checkpoints,
    saveCheckpoint,
    restoreCheckpoint,
    deleteCheckpoint,
  } = useProjectHistory({
    metadata,
    sheets,
    activeSheetId,
    applySnapshot: applyHistorySnapshot,
  });
  resetHistoryRef.current = resetHistory;

  const requestUndo = useCallback(() => {
    if (!guardEdit()) return;
    handleUndo();
  }, [guardEdit, handleUndo]);

  const requestRedo = useCallback(() => {
    if (!guardEdit()) return;
    handleRedo();
  }, [guardEdit, handleRedo]);

  // Modals Visibility
  const [isValidationDrawerOpen, setIsValidationDrawerOpen] = useState(false);
  const [isCustomDeviceModalOpen, setIsCustomDeviceModalOpen] = useState(false);
  const [isSharedLibraryOpen, setIsSharedLibraryOpen] = useState(false);
  const [isVssxImportModalOpen, setIsVssxImportModalOpen] = useState(false);
  const [customTabFocusSignal, setCustomTabFocusSignal] = useState(0);
  const [isCableScheduleOpen, setIsCableScheduleOpen] = useState(false);
  const [isSmartTapOpen, setIsSmartTapOpen] = useState(false);
  const [bulkSpeakerTemplate, setBulkSpeakerTemplate] = useState<DeviceTemplate | null>(null);
  const [isBomOpen, setIsBomOpen] = useState(false);
  const [isRackOpen, setIsRackOpen] = useState(false);
  const [isTemplatesModalOpen, setIsTemplatesModalOpen] = useState(false);
  const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);
  const [isCollabOpen, setIsCollabOpen] = useState(false);
  const [isReviewOpen, setIsReviewOpen] = useState(false);
  const [lastImportUndo, setLastImportUndo] = useState<{
    sheets: CanvasSheet[];
    metadata: ProjectMetadata;
    activeSheetId: string;
    summaryText: string;
  } | null>(null);
  const [isProjectMetadataOpen, setIsProjectMetadataOpen] = useState(false);
  const [isSheetManagerOpen, setIsSheetManagerOpen] = useState(false);
  const [isNewProjectModalOpen, setIsNewProjectModalOpen] = useState(false);
  const [isOpenProjectModalOpen, setIsOpenProjectModalOpen] = useState(false);
  const [isSaveAsModalOpen, setIsSaveAsModalOpen] = useState(false);
  const [isCloseAppModalOpen, setIsCloseAppModalOpen] = useState(false);
  const [isWindowMaximized, setIsWindowMaximized] = useState(false);
  const isElectron = useMemo(() => isElectronDesktop(), []);
  const [isWireLabelStudioOpen, setIsWireLabelStudioOpen] = useState(false);
  const [wireLabelFocusCableId, setWireLabelFocusCableId] = useState<string | null>(null);
  const [isAsBuiltReportOpen, setIsAsBuiltReportOpen] = useState(false);
  const [isFieldTestPlanOpen, setIsFieldTestPlanOpen] = useState(false);
  const [isCommissioningImportOpen, setIsCommissioningImportOpen] = useState(false);
  const [isTerminationLibraryOpen, setIsTerminationLibraryOpen] = useState(false);
  const [isLocationMapOpen, setIsLocationMapOpen] = useState(false);
  const [isPreflightRulesOpen, setIsPreflightRulesOpen] = useState(false);
  const [isCheckpointsOpen, setIsCheckpointsOpen] = useState(false);
  const [compareCheckpointId, setCompareCheckpointId] = useState<string | null>(null);
  const [isTeamWorkspaceOpen, setIsTeamWorkspaceOpen] = useState(false);
  const [isQrLabelsOpen, setIsQrLabelsOpen] = useState(false);
  const [isImportDevicesOpen, setIsImportDevicesOpen] = useState(false);
  const [isSpecDraftOpen, setIsSpecDraftOpen] = useState(false);
  const [isBrowserCaptureOpen, setIsBrowserCaptureOpen] = useState(false);
  const [isQuickFindOpen, setIsQuickFindOpen] = useState(false);
  const [searchPortFocus, setSearchPortFocus] = useState<{
    deviceId: string;
    portId: string;
  } | null>(null);
  const [specCapture, setSpecCapture] = useState<SpecCapturePayload | null>(null);
  const [specCaptureError, setSpecCaptureError] = useState('');
  const lastHandledCaptureUrlRef = useRef('');
  const [fieldScanFocus, setFieldScanFocus] = useState<{
    deviceId?: string;
    cableId?: string;
    nonce: number;
  } | null>(null);
  const [startupFieldTarget] = useState<FieldQrTarget | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      return parseFieldQrLink(window.location.href);
    } catch {
      return null;
    }
  });
  const startupFieldHandledRef = useRef(false);
  const [isBuildingHandoverPackage, setIsBuildingHandoverPackage] = useState(false);
  const [terminationInitialDetailId, setTerminationInitialDetailId] = useState<string | undefined>(
    undefined
  );
  const [terminationContextCable, setTerminationContextCable] =
    useState<TerminationContextCable | null>(null);

  // Saved Projects Library (IndexedDB primary with localStorage backup/migration)
  const [savedProjects, setSavedProjects] = useState<SavedProjectRecord[]>(() =>
    loadSavedProjects()
  );
  const [workspaceHydrated, setWorkspaceHydrated] = useState(false);
  const [workspaceStorage, setWorkspaceStorage] = useState<{
    available: boolean;
    error: string | null;
    migrated: boolean;
  }>({ available: true, error: null, migrated: false });
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const savedFeedbackTimerRef = useRef<number | null>(null);

  const flashSavedIndicator = useCallback(() => {
    setJustSaved(true);
    if (savedFeedbackTimerRef.current !== null) {
      window.clearTimeout(savedFeedbackTimerRef.current);
    }
    savedFeedbackTimerRef.current = window.setTimeout(() => {
      setJustSaved(false);
      savedFeedbackTimerRef.current = null;
    }, 2400);
  }, []);

  useEffect(() => {
    return () => {
      if (savedFeedbackTimerRef.current !== null) {
        window.clearTimeout(savedFeedbackTimerRef.current);
      }
    };
  }, []);

  // Keep Maximize / Restore window icon synced with Electron or browser fullscreen state
  useEffect(() => {
    const bridge = getDesktopBridge();
    if (bridge?.isElectron) {
      let active = true;
      bridge
        .isWindowMaximized?.()
        .then((maximized) => {
          if (active) setIsWindowMaximized(Boolean(maximized));
        })
        .catch(() => {});
      const unsubscribe = bridge.onMaximizedChange?.((maximized) => {
        setIsWindowMaximized(Boolean(maximized));
      });
      return () => {
        active = false;
        unsubscribe?.();
      };
    }

    const handleFullscreenChange = () => {
      setIsWindowMaximized(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, []);

  // Track whether active project differs from its saved library entry
  const currentSnapshotHash = useMemo(
    () => createProjectSnapshotHash(metadata, sheets),
    [metadata, sheets]
  );

  const savedRecordForCurrent = useMemo(
    () => savedProjects.find((p) => p.id === metadata.id) || null,
    [savedProjects, metadata.id]
  );

  const savedRecordHash = useMemo(
    () =>
      savedRecordForCurrent
        ? createProjectSnapshotHash(savedRecordForCurrent.metadata, savedRecordForCurrent.sheets)
        : null,
    [savedRecordForCurrent]
  );

  const hasUnsavedChanges = savedRecordHash === null || savedRecordHash !== currentSnapshotHash;

  // Auto-persist active project to IndexedDB first when hydrated, with localStorage kept in sync.
  // Debounced so dragging devices/cables on large projects does not serialize the whole project on every pointer move.
  const latestProjectForPersistRef = useRef({
    metadata,
    sheets,
    activeSheetId,
    hydrated: workspaceHydrated,
    storageAvailable: workspaceStorage.available,
  });
  latestProjectForPersistRef.current = {
    metadata,
    sheets,
    activeSheetId,
    hydrated: workspaceHydrated,
    storageAvailable: workspaceStorage.available,
  };
  const persistTimerRef = useRef<number | null>(null);

  const persistProjectNow = useCallback(() => {
    const payload = latestProjectForPersistRef.current;
    if (!payload.hydrated) return;
    savePersistedProject(payload.metadata, payload.sheets, payload.activeSheetId);
    setLastSavedAt(new Date().toISOString());
    if (payload.storageAvailable) {
      dbSaveActiveProject({
        metadata: payload.metadata,
        sheets: payload.sheets,
        activeSheetId: payload.activeSheetId,
      }).catch((error) => {
        setWorkspaceStorage((prev) => ({
          ...prev,
          error: `IndexedDB write failed; localStorage backup kept (${
            error instanceof Error ? error.message : 'unknown error'
          }).`,
        }));
      });
    }
  }, []);

  useEffect(() => {
    if (!workspaceHydrated) return;
    const itemCount = sheets.reduce((sum, sheet) => sum + sheet.devices.length + sheet.cables.length, 0);
    const persistDelay = itemCount > 120 ? 400 : 150;
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current);
    }
    persistTimerRef.current = window.setTimeout(() => {
      persistTimerRef.current = null;
      persistProjectNow();
    }, persistDelay);
    // The next effect run (or the unmount flush below) clears any still-pending timer.
  }, [metadata, sheets, activeSheetId, workspaceHydrated, workspaceStorage.available, persistProjectNow]);

  // Flush a pending debounced save before the page closes or the app unmounts.
  useEffect(() => {
    const flushPendingPersist = () => {
      if (persistTimerRef.current !== null) {
        window.clearTimeout(persistTimerRef.current);
        persistTimerRef.current = null;
        persistProjectNow();
      }
    };
    window.addEventListener('pagehide', flushPendingPersist);
    window.addEventListener('beforeunload', flushPendingPersist);
    return () => {
      window.removeEventListener('pagehide', flushPendingPersist);
      window.removeEventListener('beforeunload', flushPendingPersist);
      flushPendingPersist();
    };
  }, [persistProjectNow]);

  // Persist saved project library to IndexedDB when hydrated. Only local changes
  // are written so another tab's saved projects are not overwritten.
  const lastPersistedProjectsRef = useRef<SavedProjectRecord[] | null>(null);
  useEffect(() => {
    if (!workspaceHydrated || !workspaceStorage.available) return;
    const previous = lastPersistedProjectsRef.current;
    lastPersistedProjectsRef.current = savedProjects;
    let cancelled = false;
    let upserts: SavedProjectRecord[];
    let deleteIds: string[] = [];
    if (previous === null) {
      upserts = savedProjects;
    } else {
      const previousById = new Map(previous.map((record) => [record.id, record]));
      const nextIds = new Set(savedProjects.map((record) => record.id));
      upserts = savedProjects.filter((record) => previousById.get(record.id) !== record);
      deleteIds = previous
        .filter((record) => !nextIds.has(record.id))
        .map((record) => record.id);
    }
    dbApplyProjectChanges({ upserts, deleteIds }).catch((error) => {
      if (cancelled) return;
      setWorkspaceStorage((prev) => ({
        ...prev,
        error: `IndexedDB library write failed; localStorage backup kept (${
          error instanceof Error ? error.message : 'unknown error'
        }).`,
      }));
    });
    return () => {
      cancelled = true;
    };
  }, [savedProjects, workspaceHydrated, workspaceStorage.available]);

  // Persist custom templates
  useEffect(() => {
    localStorage.setItem(CUSTOM_TEMPLATES_STORAGE_KEY, JSON.stringify(customTemplates));
  }, [customTemplates]);

  // Persist installed verified vendor packs and library timestamp
  useEffect(() => {
    try {
      localStorage.setItem(INSTALLED_PACKS_STORAGE_KEY, JSON.stringify(installedPacks));
    } catch {
      // Ignore storage quota errors.
    }
  }, [installedPacks]);

  useEffect(() => {
    try {
      if (libraryUpdatedAt) {
        localStorage.setItem(LIBRARY_UPDATED_AT_STORAGE_KEY, libraryUpdatedAt);
      }
    } catch {
      // Ignore storage quota errors.
    }
  }, [libraryUpdatedAt]);

  const applyLoadedProjectPayload = useCallback((payload: ProjectStatePayload) => {
    const nextActiveSheetId = payload.activeSheetId || payload.sheets[0]?.id || '';
    resetHistory({
      metadata: payload.metadata,
      sheets: payload.sheets,
      activeSheetId: nextActiveSheetId,
    });
    setMetadataBase(payload.metadata);
    setSheetsBase(payload.sheets);
    setActiveSheetId(nextActiveSheetId);
    setSelectedDeviceIds(new Set());
    setSelectedCableId(null);
    setSelectedSymbolId(null);
    setSelectedLocationGroupId(null);
    setLastImportUndo(null);
    const firstSheet =
      payload.sheets.find((s) => s.id === payload.activeSheetId) || payload.sheets[0];
    if (firstSheet && firstSheet.devices.length === 0) {
      setZoom(0.85);
      setPan({ x: 56, y: 40 });
    } else {
      setZoom(0.65);
      setPan({ x: 48, y: 36 });
    }
  }, [resetHistory]);

  // Hydrate the local-first workspace from IndexedDB and migrate legacy localStorage data
  useEffect(() => {
    let cancelled = false;
    hydrateWorkspaceFromDb()
      .then((result) => {
        if (cancelled) return;
        setWorkspaceStorage({
          available: result.available,
          error: result.error || null,
          migrated: result.migrated,
        });
        if (result.projects.length > 0) {
          setSavedProjects(result.projects);
        }
        if (result.activeProject) {
          applyLoadedProjectPayload({
            metadata: result.activeProject.metadata,
            sheets: result.activeProject.sheets,
            activeSheetId: result.activeProject.activeSheetId,
          });
        }
        if (result.migrated) {
          setZoneNotice({
            message: 'Existing projects migrated into the local browser database (IndexedDB).',
          });
        }
        setWorkspaceHydrated(true);
      })
      .catch((error) => {
        if (cancelled) return;
        setWorkspaceStorage({
          available: false,
          error: error instanceof Error ? error.message : 'IndexedDB unavailable',
          migrated: false,
        });
        setWorkspaceHydrated(true);
      });
    return () => {
      cancelled = true;
    };
  }, [applyLoadedProjectPayload]);

  useEffect(() => {
    if (!team.syncNotice) return;
    setZoneNotice({ message: team.syncNotice });
  }, [team.syncNotice]);

  const handleSaveCurrentProject = useCallback(() => {
    if (!guardEdit()) return;
    let savedId = metadata.id;
    setSavedProjects((prev) => {
      const result = upsertSavedProject(prev, {
        id: metadata.id,
        metadata,
        sheets,
        activeSheetId,
      });
      savedId = result.savedRecord.id;
      persistSavedProjects(result.projects);
      return result.projects;
    });
    if (savedId && savedId !== metadata.id) {
      setMetadata((prev) => ({ ...prev, id: savedId }));
    }
    flashSavedIndicator();
  }, [metadata, sheets, activeSheetId, flashSavedIndicator, guardEdit]);

  const handleSaveProjectAsCopy = useCallback(
    (newName: string, newRevision: string) => {
      if (!guardEdit()) return;
      let nextRecord: SavedProjectRecord | null = null;
      setSavedProjects((prev) => {
        const result = saveProjectAsCopy(prev, {
          newName,
          newRevision,
          metadata,
          sheets,
          activeSheetId,
        });
        nextRecord = result.savedRecord;
        persistSavedProjects(result.projects);
        return result.projects;
      });
      if (nextRecord) {
        const created = nextRecord as SavedProjectRecord;
        setMetadata(created.metadata);
      }
      flashSavedIndicator();
    },
    [metadata, sheets, activeSheetId, flashSavedIndicator, guardEdit]
  );

  const handleCreateNewProject = useCallback(
    (payload: ProjectStatePayload, options: { saveCurrentFirst: boolean }) => {
      if (!guardEdit()) return;
      setSavedProjects((prev) => {
        let nextList = prev;
        if (options.saveCurrentFirst) {
          nextList = upsertSavedProject(nextList, {
            id: metadata.id,
            metadata,
            sheets,
            activeSheetId,
          }).projects;
        }
        nextList = upsertSavedProject(nextList, {
          id: payload.metadata.id,
          metadata: payload.metadata,
          sheets: payload.sheets,
          activeSheetId: payload.activeSheetId,
        }).projects;
        persistSavedProjects(nextList);
        return nextList;
      });
      applyLoadedProjectPayload(payload);
    },
    [metadata, sheets, activeSheetId, applyLoadedProjectPayload, guardEdit]
  );

  const handleOpenSavedProject = useCallback(
    (record: SavedProjectRecord, options: { saveCurrentFirst: boolean }) => {
      if (options.saveCurrentFirst && canEditRef.current) {
        setSavedProjects((prev) => {
          const next = upsertSavedProject(prev, {
            id: metadata.id,
            metadata,
            sheets,
            activeSheetId,
          }).projects;
          persistSavedProjects(next);
          return next;
        });
      }
      const cloned: ProjectStatePayload = {
        metadata: JSON.parse(JSON.stringify(record.metadata)),
        sheets: JSON.parse(JSON.stringify(record.sheets)),
        activeSheetId: record.activeSheetId,
      };
      applyLoadedProjectPayload(cloned);
    },
    [metadata, sheets, activeSheetId, applyLoadedProjectPayload]
  );

  const handleOpenProjectFromFile = useCallback(
    (
      payload: ProjectStatePayload,
      options: { saveCurrentFirst: boolean; saveOpenedToLibrary: boolean }
    ) => {
      setSavedProjects((prev) => {
        let nextList = prev;
        if (options.saveCurrentFirst && canEditRef.current) {
          nextList = upsertSavedProject(nextList, {
            id: metadata.id,
            metadata,
            sheets,
            activeSheetId,
          }).projects;
        }
        if (options.saveOpenedToLibrary) {
          nextList = upsertSavedProject(nextList, {
            id: payload.metadata.id,
            metadata: payload.metadata,
            sheets: payload.sheets,
            activeSheetId: payload.activeSheetId,
          }).projects;
        }
        persistSavedProjects(nextList);
        return nextList;
      });
      applyLoadedProjectPayload(payload);
    },
    [metadata, sheets, activeSheetId, applyLoadedProjectPayload]
  );

  const handleDuplicateSavedProject = useCallback((projectId: string) => {
    if (!guardEdit()) return;
    setSavedProjects((prev) => {
      const { projects } = duplicateSavedProject(prev, projectId);
      persistSavedProjects(projects);
      return projects;
    });
  }, [guardEdit]);

  const handleDeleteSavedProject = useCallback((projectId: string) => {
    if (!guardEdit()) return;
    setSavedProjects((prev) => {
      const next = deleteSavedProject(prev, projectId);
      persistSavedProjects(next);
      return next;
    });
  }, [guardEdit]);

  const handleChangeWorkspaceMode = useCallback((mode: WorkspaceMode) => {
    setWorkspaceMode(mode);
    if (mode === 'commission') {
      setCurrentTool((prev) =>
        prev === 'wire' ||
        prev === 'symbol' ||
        prev === 'zone' ||
        prev === 'annotate' ||
        prev === 'redline'
          ? 'select'
          : prev
      );
      setSelectedSymbolId(null);
      setSelectedLocationGroupId(null);
      setSelectedDeviceIds((prev) => {
        if (prev.size <= 1) return prev;
        const first = prev.values().next().value;
        return first ? new Set([first]) : new Set();
      });
    }
  }, []);

  const handleOpenWireLabelStudio = useCallback((focusCableId?: string) => {
    setWireLabelFocusCableId(focusCableId || null);
    setIsWireLabelStudioOpen(true);
  }, []);

  const handleOpenTerminationLibrary = useCallback(
    (detailId?: string, context?: TerminationContextCable) => {
      setTerminationInitialDetailId(detailId);
      setTerminationContextCable(context || null);
      setIsTerminationLibraryOpen(true);
    },
    []
  );

  const handleUpdatePhysicalLayout = useCallback((physicalLayout: PhysicalLayout) => {
    setMetadata((prev) => ({
      ...prev,
      physicalLayout: { ...physicalLayout, updatedAt: new Date().toISOString() },
    }));
  }, []);

  const handleApplyEstimatedCableLengths = useCallback(
    (updates: CableLengthUpdate[], system: MeasurementSystem) => {
      setSheets((prev) => applyCableLengthUpdates(prev, updates, system));
    },
    []
  );

  const handleOpenFieldQrTarget = useCallback(
    (target: FieldQrTarget) => {
      let targetSheets = sheets;
      const isCurrentProject = target.projectId === metadata.id;
      if (!isCurrentProject) {
        const record = savedProjects.find((project) => project.id === target.projectId);
        if (!record) {
          setZoneNotice({
            message:
              'That QR label belongs to a project that is not in this library. Open the project first, then scan again.',
          });
          return;
        }
        const cloned: ProjectStatePayload = JSON.parse(JSON.stringify({
          metadata: record.metadata,
          sheets: record.sheets,
          activeSheetId: record.activeSheetId,
        }));
        applyLoadedProjectPayload(cloned);
        targetSheets = cloned.sheets;
      }

      const uniqueCables = getUniqueProjectCables(targetSheets);
      const cableEntry = target.cableId
        ? uniqueCables.find((entry) => entry.cable.id === target.cableId)
        : undefined;
      const deviceSheet = target.deviceId
        ? targetSheets.find((sheet) => sheet.devices.some((device) => device.id === target.deviceId))
        : undefined;
      const deviceExists = Boolean(deviceSheet);

      let targetSheetId =
        cableEntry?.primarySheetId || deviceSheet?.id || target.sheetId;
      if (!targetSheets.some((sheet) => sheet.id === targetSheetId)) {
        targetSheetId = targetSheets[0]?.id || '';
      }
      if (!targetSheetId) {
        setZoneNotice({ message: 'Could not find the sheet referenced by this QR label.' });
        return;
      }
      if (!cableEntry && !deviceExists) {
        setZoneNotice({
          message: `QR label "${target.tag || 'item'}" was not found in this project. It may have been deleted or renamed.`,
        });
        return;
      }

      setActiveSheetId(targetSheetId);
      setWorkspaceMode('commission');
      setIsCommissionSidebarOpen(true);
      setCurrentTool('select');
      setSelectedSymbolId(null);
      setSelectedLocationGroupId(null);
      if (cableEntry) {
        setSelectedCableId(cableEntry.cable.id);
        setSelectedDeviceIds(new Set());
        setCommissioningEntityTab('cables');
      } else if (deviceExists && target.deviceId) {
        setSelectedCableId(null);
        setSelectedDeviceIds(new Set([target.deviceId]));
        setCommissioningEntityTab('devices');
      } else {
        setSelectedCableId(null);
        setSelectedDeviceIds(new Set());
      }
      setFieldScanFocus({
        deviceId: target.deviceId,
        cableId: target.cableId,
        nonce: Date.now(),
      });
      setZoneNotice({
        message: `Opened ${target.tag || 'field target'} from QR label.`,
      });
    },
    [metadata.id, sheets, savedProjects, applyLoadedProjectPayload]
  );

  useEffect(() => {
    if (!workspaceHydrated || !startupFieldTarget || startupFieldHandledRef.current) return;
    startupFieldHandledRef.current = true;
    handleOpenFieldQrTarget(startupFieldTarget);
    try {
      window.history.replaceState(
        {},
        '',
        `${window.location.pathname}${window.location.hash}`
      );
    } catch {
      // Ignore history errors in restricted webviews.
    }
  }, [workspaceHydrated, startupFieldTarget, handleOpenFieldQrTarget]);

  const openSpecDraft = useCallback(() => {
    setSpecCapture(null);
    setSpecCaptureError('');
    setIsSpecDraftOpen(true);
  }, []);

  const closeSpecDraft = useCallback(() => {
    setIsSpecDraftOpen(false);
    setSpecCapture(null);
    setSpecCaptureError('');
  }, []);

  const openBrowserCapture = useCallback(() => {
    // Keep an open Spec Draft modal mounted underneath. Closing Browser Capture
    // returns to the draft, and a new capture replaces it when it arrives.
    setIsBrowserCaptureOpen(true);
  }, []);

  const handleSpecCaptureUrl = useCallback(async (rawUrl: string): Promise<boolean> => {
    const token = extractSpecCaptureToken(rawUrl);
    if (!token) return false;
    const dedupeKey = rawUrl;
    if (lastHandledCaptureUrlRef.current === dedupeKey) return true;
    lastHandledCaptureUrlRef.current = dedupeKey;
    const payload = await decodeSpecCaptureToken(token);
    if (payload) {
      setSpecCapture(payload);
      setSpecCaptureError('');
    } else {
      setSpecCapture(null);
      setSpecCaptureError(
        'The browser capture link is incomplete or damaged. Capture the product page again, or paste the spec text instead.'
      );
    }
    setIsBrowserCaptureOpen(false);
    setIsSpecDraftOpen(true);
    return true;
  }, []);

  // Browser captures arrive in the URL fragment (bookmarklet/extension) or by
  // the schemav://capture protocol in the desktop app.
  useEffect(() => {
    let cancelled = false;
    const consumeLocationCapture = () => {
      if (typeof window === 'undefined') return;
      const href = window.location.href;
      if (!hasSpecCaptureToken(href)) return;
      const cleaned = stripSpecCaptureFromUrl(href);
      if (cleaned && cleaned !== href) {
        try {
          window.history.replaceState(null, '', cleaned);
        } catch {
          // Ignore history errors in restricted webviews.
        }
      }
      void handleSpecCaptureUrl(href);
    };

    consumeLocationCapture();
    window.addEventListener('hashchange', consumeLocationCapture);
    window.addEventListener('popstate', consumeLocationCapture);

    const bridge = typeof window !== 'undefined' ? window.desktopEnv : undefined;
    const unsubscribe = bridge?.onSpecCapture?.((url) => {
      if (cancelled) return;
      void handleSpecCaptureUrl(url);
      void bridge?.consumePendingSpecCapture?.().catch(() => {});
    });
    if (bridge?.isElectron && typeof bridge.consumePendingSpecCapture === 'function') {
      void bridge
        .consumePendingSpecCapture()
        .then((url) => {
          if (!cancelled && url) void handleSpecCaptureUrl(url);
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
      window.removeEventListener('hashchange', consumeLocationCapture);
      window.removeEventListener('popstate', consumeLocationCapture);
      unsubscribe?.();
    };
  }, [handleSpecCaptureUrl]);

  const handleImportDevices = useCallback(
    (devices: PlacedDevice[], target: DeviceImportTarget) => {
      if (!guardEdit()) return;
      if (devices.length === 0) return;
      if (target.mode === 'active-sheet') {
        setSheets((prev) =>
          prev.map((sheet) =>
            sheet.id === activeSheetId
              ? { ...sheet, devices: [...sheet.devices, ...devices] }
              : sheet
          )
        );
        setSelectedDeviceIds(new Set());
        setSelectedCableId(null);
        setWorkspaceMode('design');
        setCurrentTool('select');
        setZoneNotice({
          message: `Imported ${devices.length} device${devices.length === 1 ? '' : 's'} onto the active sheet.`,
        });
        return;
      }
      const newSheet: CanvasSheet = {
        id: `sheet-import-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: target.sheetName || 'Imported Devices',
        sheetNumber: target.sheetNumber || 'AV-IMPORT',
        description: 'Imported device list',
        devices,
        cables: [],
        annotations: [],
        symbols: [],
      };
      setSheets((prev) => [...prev, newSheet]);
      setActiveSheetId(newSheet.id);
      setSelectedDeviceIds(new Set());
      setSelectedCableId(null);
      setSelectedSymbolId(null);
      setSelectedLocationGroupId(null);
      setWorkspaceMode('design');
      setCurrentTool('select');
      setZoneNotice({
        message: `Imported ${devices.length} device${devices.length === 1 ? '' : 's'} onto new sheet "${newSheet.sheetNumber} ${newSheet.name}".`,
      });
    },
    [activeSheetId, guardEdit]
  );

  const handleExportDxf = useCallback(() => {
    try {
      const dxf = exportProjectToDxf(sheets, metadata);
      const safeName = (metadata.name || 'Project').replace(/[^a-z0-9-_]+/gi, '_').slice(0, 40);
      const rev = (metadata.revision || 'Rev').replace(/[^a-z0-9-_]+/gi, '_');
      triggerBlobDownload(
        new Blob([dxf], { type: 'application/dxf;charset=utf-8' }),
        `SchemAV_${safeName}_${rev}.dxf`
      );
      setZoneNotice({
        message: 'DXF drawing exported with SHEET, DEVICES, CABLES, ZONES, TEXT, SYMBOLS, and REVIEW layers.',
      });
    } catch (error) {
      console.error('DXF export failed', error);
      setZoneNotice({
        message: `Could not export DXF: ${error instanceof Error ? error.message : 'unexpected error'}`,
      });
    }
  }, [sheets, metadata]);

  const handleRestoreCheckpoint = useCallback(
    (checkpointId: string) => {
      if (!guardEdit()) return;
      const target = checkpoints.find((c) => c.id === checkpointId);
      if (!restoreCheckpoint(checkpointId)) return;
      setIsCheckpointsOpen(false);
      setZoneNotice({
        message: `Restored checkpoint "${target?.name || 'checkpoint'}". Press Ctrl+Z to undo.`,
      });
    },
    [checkpoints, restoreCheckpoint, guardEdit]
  );

  const compareCheckpoint = useMemo(
    () => checkpoints.find((checkpoint) => checkpoint.id === compareCheckpointId) || null,
    [checkpoints, compareCheckpointId]
  );

  const compareCurrentSnapshot = useMemo<ProjectSnapshot>(
    () => ({ metadata, sheets, activeSheetId }),
    [metadata, sheets, activeSheetId]
  );

  const handleOpenCompareCheckpoint = useCallback((checkpointId: string) => {
    setCompareCheckpointId(checkpointId);
    setIsCheckpointsOpen(false);
  }, []);

  const handleCloseCompare = useCallback(() => {
    setCompareCheckpointId(null);
  }, []);

  const handleBackToCheckpoints = useCallback(() => {
    setCompareCheckpointId(null);
    setIsCheckpointsOpen(true);
  }, []);

  const handleRestoreFromCompare = useCallback(
    (checkpointId: string) => {
      setCompareCheckpointId(null);
      handleRestoreCheckpoint(checkpointId);
    },
    [handleRestoreCheckpoint]
  );

  const handleBuildHandoverPackage = useCallback(async () => {
    if (isBuildingHandoverPackage) return;
    const faultCount = computeCommissioningStats(sheets).faultItems;
    if (isAcceptedWithOpenWork(metadata, faultCount)) {
      const readiness = getAcceptanceReadiness(metadata.fieldTestPlan, faultCount);
      setZoneNotice({
        message: `Handover package blocked: acceptance is marked Accepted with ${readiness.totalBlockers} open field item${
          readiness.totalBlockers === 1 ? '' : 's'
        }. Resolve them or set acceptance to Conditional / In Progress.`,
      });
      return;
    }
    setIsBuildingHandoverPackage(true);
    setZoneNotice({ message: 'Building handover ZIP package...' });
    try {
      const result = await buildHandoverPackage(
        {
          sheets,
          metadata,
          activeSheetId,
          pageConfig: pdfPageConfig,
          euroblockMode,
        },
        {
          onProgress: (message) => setZoneNotice({ message }),
        }
      );
      triggerBlobDownload(result.blob, result.filename);
      setZoneNotice({
        message: `Handover package ready: ${result.filename} (${result.files.length} files).`,
      });
    } catch (error) {
      console.error('Handover package failed', error);
      setZoneNotice({
        message: `Could not build handover package: ${
          error instanceof Error ? error.message : 'unexpected error'
        }`,
      });
    } finally {
      setIsBuildingHandoverPackage(false);
    }
  }, [isBuildingHandoverPackage, sheets, metadata, activeSheetId, pdfPageConfig, euroblockMode]);

  const handleDisablePreflightRule = useCallback(
    (ruleId: PreflightRuleId, reason: string) => {
      if (!reason.trim()) return;
      setMetadata((prev) => ({
        ...prev,
        preflight: setPreflightRuleDisabled(prev.preflight, ruleId, reason),
      }));
    },
    []
  );

  const handleEnablePreflightRule = useCallback((ruleId: PreflightRuleId) => {
    setMetadata((prev) => ({
      ...prev,
      preflight: clearPreflightRuleDisabled(prev.preflight, ruleId),
    }));
  }, []);

  // Current Active Sheet
  const currentSheet = useMemo(() => {
    return sheets.find((s) => s.id === activeSheetId) || sheets[0];
  }, [sheets, activeSheetId]);

  // Active Color Standard Mapping
  const activeColorStandard = useMemo(() => {
    const std = CABLE_COLOR_STANDARDS.find((s) => s.id === selectedColorStandardId);
    return std ? std.mapping : CABLE_COLOR_STANDARDS[0].mapping;
  }, [selectedColorStandardId]);

  // Project-wide preflight checks (addressing, PoE, video limits, rack power)
  const preflightIssues = useMemo(() => {
    const allDevices = sheets.flatMap((s) => s.devices);
    const uniqueCables = getUniqueProjectCables(sheets).map((entry) => entry.cable);
    const allTemplates = [...DEFAULT_DEVICE_TEMPLATES, ...standardTemplates, ...customTemplates];
    return runPreflightChecks({
      devices: allDevices,
      cables: uniqueCables,
      templates: allTemplates,
    }).issues;
  }, [sheets, standardTemplates, customTemplates]);

  const disabledPreflightRuleIds = useMemo(
    () => getDisabledPreflightRuleIds(metadata.preflight),
    [metadata.preflight]
  );

  const activePreflightIssues = useMemo(
    () =>
      preflightIssues.filter(
        (issue) => !issue.ruleId || !disabledPreflightRuleIds.has(issue.ruleId)
      ),
    [preflightIssues, disabledPreflightRuleIds]
  );

  // Real-time Signal Validation (electrical checks scoped to current sheet + active preflight checks)
  const validationIssues = useMemo(() => {
    if (!currentSheet) return activePreflightIssues;
    const allDevices = sheets.flatMap((s) => s.devices);
    const electrical = validateAllCables(
      allDevices,
      currentSheet.cables,
      currentSheet.devices,
      euroblockMode
    );
    return [...electrical, ...activePreflightIssues];
  }, [currentSheet, sheets, euroblockMode, activePreflightIssues]);

  // Real-time CAD layout checks (margins, zone overlaps, cable collisions, unlike overlaps, crossings)
  const layoutReport = useMemo(() => {
    if (!currentSheet) {
      return {
        outOfBoundsDevices: [],
        outOfBoundsCables: [],
        overlappingZones: [],
        zoneOverlapCables: [],
        unlikeOverlapCables: [],
        deviceCollisionCables: [],
        crossingCount: 0,
        issueCount: 0,
        issues: [],
      };
    }
    return computeSheetLayoutReport(currentSheet, euroblockMode, sheetGeometry.safeBounds);
  }, [currentSheet, euroblockMode, sheetGeometry.safeBounds]);

  // One-click fix plans for validation warnings and simple layout margin fixes
  const validationFixPlans = useMemo(() => {
    const plans = new Map<string, IssueFixPlan>();
    if (!isValidationDrawerOpen) return plans;
    const allDevices = sheets.flatMap((s) => s.devices);
    const allCables = getUniqueProjectCables(sheets).map((entry) => entry.cable);
    const context = {
      devices: allDevices,
      cables: allCables,
      sheetDevices: currentSheet?.devices,
      sheetCables: currentSheet?.cables,
      euroblockMode,
      bounds: sheetGeometry.safeBounds,
    };
    for (const issue of validationIssues) {
      const plan = buildValidationFixPlan(issue, context);
      if (plan) plans.set(issue.id, plan);
    }
    return plans;
  }, [validationIssues, sheets, currentSheet, isValidationDrawerOpen, euroblockMode, sheetGeometry.safeBounds]);

  const layoutFixPlans = useMemo(() => {
    const plans = new Map<string, ValidationFixAction>();
    if (!currentSheet || !isValidationDrawerOpen) return plans;
    const context = {
      devices: currentSheet.devices,
      cables: currentSheet.cables,
      sheetDevices: currentSheet.devices,
      sheetCables: currentSheet.cables,
      euroblockMode,
      bounds: sheetGeometry.safeBounds,
    };
    for (const item of layoutReport.issues) {
      const plan = buildLayoutFixPlan(item, context);
      if (plan) plans.set(item.id, plan);
    }
    return plans;
  }, [layoutReport.issues, currentSheet, isValidationDrawerOpen, euroblockMode, sheetGeometry.safeBounds]);

  const autoWireScopeDeviceIds = useMemo(() => {
    if (!currentSheet || selectedDeviceIds.size < 2) return undefined;
    const sheetIds = new Set(currentSheet.devices.map((device) => device.id));
    const scoped = Array.from(selectedDeviceIds).filter((id) => sheetIds.has(id));
    return scoped.length >= 2 ? scoped : undefined;
  }, [selectedDeviceIds, currentSheet]);

  const autoWirePlan = useMemo(() => {
    if (!currentSheet || !isValidationDrawerOpen || !autoWireScopeDeviceIds) return null;
    return planAutoWireChain({
      devices: currentSheet.devices,
      cables: currentSheet.cables,
      colorForCategory: (category) => activeColorStandard[category] || '#38bdf8',
      lengthUnit: getCableLengthUnit(getMeasurementSystem()),
      lineStyle: routingStyle === 'wireless' ? 'orthogonal' : routingStyle,
      scopeDeviceIds: autoWireScopeDeviceIds,
    });
  }, [currentSheet, isValidationDrawerOpen, activeColorStandard, routingStyle, autoWireScopeDeviceIds]);

  // Switch global CS-X Euroblock display mode and reset manual per-port overrides across sheets
  const handleChangeEuroblockMode = useCallback(
    (mode: EuroblockDisplayMode) => {
      setEuroblockMode(mode);
      setSheets((prev) =>
        prev.map((s) => ({
          ...s,
          devices: s.devices.map((d) => ({
            ...d,
            inputs: d.inputs.map((p) =>
              p.isExpanded !== undefined ? { ...p, isExpanded: undefined } : p
            ),
            outputs: d.outputs.map((p) =>
              p.isExpanded !== undefined ? { ...p, isExpanded: undefined } : p
            ),
          })),
        }))
      );
    },
    []
  );

  // Toggle a single CS-X Euroblock port's pinout expansion on any sheet
  const handleToggleDevicePortExpand = useCallback(
    (deviceId: string, portId: string, isOutput: boolean) => {
      setSheets((prev) =>
        prev.map((sheet) => {
          const hasDev = sheet.devices.some((d) => d.id === deviceId);
          if (!hasDev) return sheet;

          const wiredIds = new Set<string>();
          for (const sh of prev) {
            for (const c of sh.cables) {
              if (c.fromDeviceId === deviceId) wiredIds.add(c.fromPortId);
              if (c.toDeviceId === deviceId) wiredIds.add(c.toPortId);
            }
          }

          return {
            ...sheet,
            devices: sheet.devices.map((d) => {
              if (d.id !== deviceId) return d;
              const updatePort = (p: typeof d.inputs[number]) => {
                if (p.id !== portId) return p;
                const currentlyExpanded = shouldExpandEuroblock(
                  p,
                  wiredIds.has(p.id),
                  euroblockMode
                );
                return { ...p, isExpanded: !currentlyExpanded };
              };
              return {
                ...d,
                inputs: isOutput ? d.inputs : d.inputs.map(updatePort),
                outputs: isOutput ? d.outputs.map(updatePort) : d.outputs,
              };
            }),
          };
        })
      );
    },
    [euroblockMode]
  );

  // Expand or collapse all CS-X Euroblock ports on a single isolated device
  const handleSetAllDeviceCsxExpanded = useCallback((deviceId: string, expanded: boolean) => {
    setSheets((prev) =>
      prev.map((sheet) => ({
        ...sheet,
        devices: sheet.devices.map((d) => {
          if (d.id !== deviceId) return d;
          const apply = (p: typeof d.inputs[number]) =>
            isEuroblockPort(p) ? { ...p, isExpanded: expanded } : p;
          return {
            ...d,
            inputs: d.inputs.map(apply),
            outputs: d.outputs.map(apply),
          };
        }),
      }))
    );
  }, []);

  // Switch cable color standard and recolor all non-custom cables across all sheets
  const handleChangeColorStandard = useCallback((standardId: string) => {
    setSelectedColorStandardId(standardId);
    const std = CABLE_COLOR_STANDARDS.find((s) => s.id === standardId);
    if (!std) return;
    setSheets((prev) =>
      prev.map((sheet) => ({
        ...sheet,
        cables: sheet.cables.map((cable) =>
          cable.isCustomColor
            ? cable
            : {
                ...cable,
                color: std.mapping[cable.signalCategory] || cable.color,
              }
        ),
      }))
    );
  }, []);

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
  const handleUpdateDeviceAcrossSheets = useCallback(
    (updatedDev: PlacedDevice) => {
      setSheets((prev) =>
        prev.map((s) => {
          const contains = s.devices.some((d) => d.id === updatedDev.id);
          if (!contains) return s;
          const nextDevices = s.devices.map((d) => (d.id === updatedDev.id ? updatedDev : d));
          const nextZones =
            s.locationGroups && s.locationGroups.length > 0
              ? expandZonesToFitDevices(
                  s.locationGroups,
                  nextDevices,
                  s.cables,
                  euroblockMode,
                  undefined,
                  sheetGeometry.safeBounds
                )
              : s.locationGroups;
          return {
            ...s,
            devices: nextDevices,
            locationGroups: nextZones,
          };
        })
      );
    },
    [euroblockMode, sheetGeometry.safeBounds]
  );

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
            const nextSymbols = (s.symbols || []).filter(
              (sym) => !sym.attachedCableId || !deletedIds.has(sym.attachedCableId)
            );
            const nextZones =
              s.locationGroups && s.locationGroups.length > 0
                ? expandZonesToFitDevices(
                    s.locationGroups,
                    s.devices,
                    newCables,
                    euroblockMode,
                    undefined,
                    sheetGeometry.safeBounds
                  )
                : s.locationGroups;
            return { ...s, cables: newCables, symbols: nextSymbols, locationGroups: nextZones };
          }
          // On other sheets, remove deleted cross-sheet cables, and update modified ones
          let otherCablesChanged = false;
          let otherCables = s.cables.filter((c) => {
            if (deletedIds.has(c.id)) {
              otherCablesChanged = true;
              return false;
            }
            return true;
          });
          otherCables = otherCables.map((c) => {
            const matchingUpdated = newCables.find((nc) => nc.id === c.id);
            if (matchingUpdated && matchingUpdated !== c) {
              otherCablesChanged = true;
              return matchingUpdated;
            }
            return c;
          });
          const otherSymbols = (s.symbols || []).filter(
            (sym) => !sym.attachedCableId || !deletedIds.has(sym.attachedCableId)
          );
          const otherZones =
            otherCablesChanged && s.locationGroups && s.locationGroups.length > 0
              ? expandZonesToFitDevices(
                  s.locationGroups,
                  s.devices,
                  otherCables,
                  euroblockMode,
                  undefined,
                  sheetGeometry.safeBounds
                )
              : s.locationGroups;
          return { ...s, cables: otherCables, symbols: otherSymbols, locationGroups: otherZones };
        });
      });
    },
    [activeSheetId, euroblockMode, sheetGeometry.safeBounds]
  );

  // Update a single cable property across whichever sheets contain it
  const handleUpdateCable = useCallback(
    (cableId: string, updates: Partial<CableConnection>) => {
      const mayAffectBounds =
        'cableIdTag' in updates ||
        'fromDeviceId' in updates ||
        'fromPortId' in updates ||
        'toDeviceId' in updates ||
        'toPortId' in updates;
      setSheets((prev) =>
        prev.map((s) => {
          if (!s.cables.some((c) => c.id === cableId)) return s;
          const nextCables = s.cables.map((c) => (c.id === cableId ? { ...c, ...updates } : c));
          const nextZones =
            mayAffectBounds && s.locationGroups && s.locationGroups.length > 0
              ? expandZonesToFitDevices(
                  s.locationGroups,
                  s.devices,
                  nextCables,
                  euroblockMode,
                  undefined,
                  sheetGeometry.safeBounds
                )
              : s.locationGroups;
          return {
            ...s,
            cables: nextCables,
            locationGroups: nextZones,
          };
        })
      );
    },
    [euroblockMode, sheetGeometry.safeBounds]
  );

  // Update cable commissioning record (automatically synced across cross-sheet copies)
  const handleUpdateCableCommissioning = useCallback(
    (cableId: string, commissioning: CableCommissioningRecord) => {
      handleUpdateCable(cableId, { commissioning });
    },
    [handleUpdateCable]
  );

  // Assign or reset a specific termination standard detail (#101–132) on a cable end
  const handleAssignCableTerminationDetail = useCallback(
    (cableId: string, direction: 'in' | 'out', detailId: string | undefined) => {
      handleUpdateCable(
        cableId,
        direction === 'out'
          ? { fromTerminationDetailId: detailId }
          : { toTerminationDetailId: detailId }
      );
    },
    [handleUpdateCable]
  );

  // Update device commissioning record across whichever sheet contains it
  const handleUpdateDeviceCommissioning = useCallback(
    (deviceId: string, commissioning: DeviceCommissioningRecord) => {
      setSheets((prev) =>
        prev.map((s) => ({
          ...s,
          devices: s.devices.map((d) =>
            d.id === deviceId ? { ...d, commissioning } : d
          ),
        }))
      );
    },
    []
  );

  // Apply spreadsheet-imported commissioning records across project sheets
  const handleApplyCommissioningImport = useCallback(
    (result: CommissioningImportResult) => {
      const applied = applyCommissioningImport(sheets, result);
      if (applied.updatedCables + applied.updatedDevices === 0) {
        setZoneNotice({
          message: 'No matching commissioning items were found for the spreadsheet updates.',
        });
        return;
      }
      setSheets(() => applied.sheets);
      const parts: string[] = [];
      if (applied.updatedCables > 0) {
        parts.push(`${applied.updatedCables} cable${applied.updatedCables === 1 ? '' : 's'}`);
      }
      if (applied.updatedDevices > 0) {
        parts.push(`${applied.updatedDevices} device${applied.updatedDevices === 1 ? '' : 's'}`);
      }
      setZoneNotice({
        message: `Imported commissioning updates for ${parts.join(' and ')} from spreadsheet.`,
      });
    },
    [sheets, setSheets]
  );

  // Compute visible canvas dimensions (excluding sidebars and chrome)
  const getVisibleCanvasSize = useCallback(() => {
    const sidebarW = isSidebarOpen ? 288 : 0;
    const inspectorW = workspaceMode === 'commission' ? 380 : 0;
    return {
      width: Math.max(400, window.innerWidth - sidebarW - inspectorW),
      height: Math.max(300, window.innerHeight - 124),
    };
  }, [isSidebarOpen, workspaceMode]);

  // Smoothly pan the viewport to center a device or cable (switching sheets if needed)
  const panToWorldPoint = useCallback(
    (worldX: number, worldY: number) => {
      const { width: viewportW, height: viewportH } = getVisibleCanvasSize();
      setPan({
        x: Math.round(viewportW / 2 - worldX * zoom),
        y: Math.round(viewportH / 2 - worldY * zoom),
      });
    },
    [getVisibleCanvasSize, zoom]
  );

  // Zoom around the center of the visible canvas viewport
  const handleZoomByStep = useCallback(
    (delta: number) => {
      const { width, height } = getVisibleCanvasSize();
      const next = zoomAroundAnchor({ zoom, pan }, zoom + delta, width / 2, height / 2);
      setZoom(next.zoom);
      setPan(next.pan);
    },
    [getVisibleCanvasSize, zoom, pan]
  );

  // Frame all placed devices and visible location zones on the active sheet cleanly inside the visible viewport
  const handleFitToView = useCallback(() => {
    const { width, height } = getVisibleCanvasSize();
    const visibleZones = showLocationZones ? currentSheet?.locationGroups || [] : [];
    if (!currentSheet || (currentSheet.devices.length === 0 && visibleZones.length === 0)) {
      const next = computeFitToContentViewport(
        [{ x: -44, y: -28, width: sheetGeometry.widthPx + 44, height: sheetGeometry.heightPx + 28 }],
        width,
        height,
        40
      );
      setZoom(next.zoom);
      setPan(next.pan);
      return;
    }

    const wiredMap = buildWiredPortMap(currentSheet.cables);
    const rects = [
      ...currentSheet.devices.map((d) => {
        const layout = getDeviceLayout(d, {
          wiredPortIds: wiredMap.get(d.id),
          euroblockMode,
        });
        return {
          x: d.x,
          y: d.y,
          width: layout.deviceWidth,
          height: layout.totalHeight,
        };
      }),
      ...visibleZones.map((z) => ({
        x: z.x,
        y: Math.max(0, z.y - 20),
        width: z.width,
        height: z.height + 20,
      })),
    ];

    const next = computeFitToContentViewport(rects, width, height);
    setZoom(next.zoom);
    setPan(next.pan);
  }, [currentSheet, euroblockMode, getVisibleCanvasSize, showLocationZones, sheetGeometry.widthPx, sheetGeometry.heightPx]);

  const handleFocusDevice = useCallback(
    (deviceId: string, sheetId: string) => {
      if (sheetId && sheetId !== activeSheetId) {
        setActiveSheetId(sheetId);
      }
      setSelectedDeviceIds(new Set([deviceId]));
      setSelectedCableId(null);
      setSelectedSymbolId(null);
      setCommissioningEntityTab('devices');

      const targetSheet = sheets.find((s) => s.id === sheetId) || currentSheet;
      const dev = targetSheet?.devices.find((d) => d.id === deviceId);
      if (dev) {
        const w = dev.width || 260;
        const h = dev.height || 160;
        panToWorldPoint(dev.x + w / 2, dev.y + h / 2);
      }
    },
    [activeSheetId, sheets, currentSheet, panToWorldPoint]
  );

  // Cache the project search index by sheets identity; reopen is instant until project data changes.
  const quickFindIndexCacheRef = useRef<ProjectSearchIndexCache>({ sheets: null, index: null });
  const getQuickFindIndex = useCallback(
    () => getCachedProjectSearchIndex(quickFindIndexCacheRef.current, sheets),
    [sheets]
  );

  // Warm the index after edits settle so the next Quick Find open paints immediately.
  useEffect(() => {
    if (!workspaceHydrated) return;
    let cancelled = false;
    let idleId: number | null = null;
    let fallbackTimer: number | null = null;
    const warmIndex = () => {
      if (!cancelled) getQuickFindIndex();
    };
    const delayTimer = window.setTimeout(() => {
      if (cancelled) return;
      if (typeof window.requestIdleCallback === 'function') {
        idleId = window.requestIdleCallback(warmIndex, { timeout: 1500 });
      } else {
        fallbackTimer = window.setTimeout(warmIndex, 0);
      }
    }, 500);
    return () => {
      cancelled = true;
      window.clearTimeout(delayTimer);
      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
      if (idleId !== null && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleId);
      }
    };
  }, [getQuickFindIndex, workspaceHydrated]);

  // Jump from Quick Find to a sheet, device, or port without editing the project (viewer-safe).
  const handleNavigateFromQuickFind = useCallback(
    (result: ProjectSearchResult) => {
      setSearchPortFocus(null);

      if (result.type === 'sheet') {
        setActiveSheetId(result.sheetId);
        setSelectedDeviceIds(new Set());
        setSelectedCableId(null);
        setSelectedSymbolId(null);
        setSelectedLocationGroupId(null);
        return;
      }

      if (!result.deviceId) return;
      const targetSheet = sheets.find((sheet) => sheet.id === result.sheetId);
      const device = targetSheet?.devices.find((item) => item.id === result.deviceId);

      if (result.sheetId && result.sheetId !== activeSheetId) {
        setActiveSheetId(result.sheetId);
      }
      setSelectedDeviceIds(new Set([result.deviceId]));
      setSelectedCableId(null);
      setSelectedSymbolId(null);
      setSelectedLocationGroupId(null);
      setCommissioningEntityTab('devices');
      if (result.portId) {
        setSearchPortFocus({ deviceId: result.deviceId, portId: result.portId });
      }

      if (device) {
        const w = device.width || 260;
        const h = device.height || 160;
        const snappedDevX = Math.round(device.x / 20) * 20;
        const snappedDevY = Math.round(device.y / 20) * 20;
        let targetWorldY = snappedDevY + h / 2;
        if (result.portId && targetSheet) {
          // Center on the target port row so tall/expanded devices still reveal the right port.
          const wiredMap = buildWiredPortMap(targetSheet.cables || []);
          const localY = getDevicePortLocalY(
            device,
            result.portId,
            wiredMap.get(device.id),
            euroblockMode
          );
          targetWorldY = snappedDevY + localY;
        }
        // Keep the current zoom when readable; otherwise move to a comfortable inspection zoom.
        const targetZoom = zoom < 0.65 ? 0.85 : zoom > 1.5 ? 1.1 : zoom;
        const { width: viewportW, height: viewportH } = getVisibleCanvasSize();
        if (targetZoom !== zoom) setZoom(targetZoom);
        setPan({
          x: Math.round(viewportW / 2 - (snappedDevX + w / 2) * targetZoom),
          y: Math.round(viewportH / 2 - targetWorldY * targetZoom),
        });
      }
    },
    [activeSheetId, sheets, zoom, euroblockMode, getVisibleCanvasSize]
  );

  // Clear the transient Quick Find port highlight after a few seconds.
  useEffect(() => {
    if (!searchPortFocus) return;
    const timer = window.setTimeout(() => setSearchPortFocus(null), 6000);
    return () => window.clearTimeout(timer);
  }, [searchPortFocus]);

  const handleFocusCable = useCallback(
    (cableId: string, sheetId: string) => {
      if (sheetId && sheetId !== activeSheetId) {
        setActiveSheetId(sheetId);
      }
      setSelectedCableId(cableId);
      setSelectedDeviceIds(new Set());
      setSelectedSymbolId(null);
      setCommissioningEntityTab('cables');

      const targetSheet = sheets.find((s) => s.id === sheetId) || currentSheet;
      const cable = targetSheet?.cables.find((c) => c.id === cableId);
      if (targetSheet && cable) {
        const fromDev = targetSheet.devices.find((d) => d.id === cable.fromDeviceId);
        const toDev = targetSheet.devices.find((d) => d.id === cable.toDeviceId);
        if (fromDev && toDev) {
          const cx = (fromDev.x + (fromDev.width || 260) + toDev.x) / 2;
          const cy =
            (fromDev.y + (fromDev.height || 140) / 2 + toDev.y + (toDev.height || 140) / 2) / 2;
          panToWorldPoint(cx, cy);
        } else if (fromDev) {
          panToWorldPoint(fromDev.x + (fromDev.width || 260) + 40, fromDev.y + (fromDev.height || 140) / 2);
        } else if (toDev) {
          panToWorldPoint(toDev.x - 40, toDev.y + (toDev.height || 140) / 2);
        }
      }
    },
    [activeSheetId, sheets, currentSheet, panToWorldPoint]
  );

  // Bulk commissioning action: mark all unpulled cables on the active sheet as Pulled (synced cross-sheet)
  const handleMarkCurrentSheetPulled = useCallback(() => {
    if (!currentSheet) return;
    const targetIds = new Set(
      currentSheet.cables
        .filter((c) => getCableCommissioningStatus(c) === 'unpulled')
        .map((c) => c.id)
    );
    if (targetIds.size === 0) return;
    const nowIso = new Date().toISOString();
    setSheets((prev) =>
      prev.map((s) => ({
        ...s,
        cables: s.cables.map((c) =>
          targetIds.has(c.id)
            ? {
                ...c,
                commissioning: mergeCableCommissioning(c.commissioning, {
                  status: 'pulled',
                  updatedAt: nowIso,
                }),
              }
            : c
        ),
      }))
    );
  }, [currentSheet]);

  // Reset all commissioning records across the entire project
  const handleResetCommissioningProgress = useCallback(() => {
    setSheets((prev) =>
      prev.map((s) => ({
        ...s,
        cables: s.cables.map((c) => {
          if (!c.commissioning) return c;
          const { commissioning: _omit, ...rest } = c;
          return rest;
        }),
        devices: s.devices.map((d) => {
          if (!d.commissioning) return d;
          const { commissioning: _omit, ...rest } = d;
          return rest;
        }),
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
      signalCategory: SignalCategory,
      isSourceOutputParam?: boolean
    ) => {
      const allDevs = sheets.flatMap((s) => s.devices);
      const srcDev = allDevs.find((d) => d.id === sourceDeviceId);
      const srcPort = srcDev
        ? [...srcDev.inputs, ...srcDev.outputs].find((p) => p.id === sourcePortId)
        : null;
      const isSourceOutput =
        typeof isSourceOutputParam === 'boolean'
          ? isSourceOutputParam
          : srcPort
          ? srcPort.direction === 'output'
          : true;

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
        lengthUnit: getCableLengthUnit(getMeasurementSystem()),
      };

      setSheets((prev) =>
        prev.map((s) => {
          if (s.id === fromSId || s.id === toSId) {
            const exists = s.cables.some((c) => c.id === newCable.id);
            if (exists) return s;
            const nextCables = [...s.cables, newCable];
            const nextZones =
              s.locationGroups && s.locationGroups.length > 0
                ? expandZonesToFitDevices(
                    s.locationGroups,
                    s.devices,
                    nextCables,
                    euroblockMode,
                    undefined,
                    sheetGeometry.safeBounds
                  )
                : s.locationGroups;
            return { ...s, cables: nextCables, locationGroups: nextZones };
          }
          return s;
        })
      );
    },
    [activeSheetId, activeColorStandard, sheets, euroblockMode, sheetGeometry.safeBounds]
  );

  // --- DESIGN REVIEW: COMMENTS, REDLINES & APPROVALS ---
  const reviewSummary = useMemo(() => summarizeReview(sheets), [sheets]);
  const fieldTestPlanSummary = useMemo(
    () => getFieldTestPlanSummary(metadata.fieldTestPlan),
    [metadata.fieldTestPlan]
  );
  const reviewAuthor = team.identity.name?.trim() || 'Team Member';

  const invalidateApprovalIfNeeded = useCallback(() => {
    setMetadata((prev) =>
      prev.signOff?.signed
        ? {
            ...prev,
            signOff: {
              signed: false,
              signee: '',
              signedAt: undefined,
              updatedAt: new Date().toISOString(),
            },
          }
        : prev
    );
  }, [setMetadata]);

  // Update annotations on active sheet (canvas pins, notes, and redlines)
  const handleUpdateAnnotations = useCallback(
    (newAnnotations: AnnotationPin[]) => {
      if (!guardEdit()) return;
      const previousAnnotations = sheets.find((s) => s.id === activeSheetId)?.annotations || [];
      const hasNewOpenItem = newAnnotations.some(
        (annotation) =>
          annotation.status === 'open' &&
          !previousAnnotations.some((previous) => previous.id === annotation.id)
      );
      setSheets((prev) =>
        prev.map((s) => (s.id === activeSheetId ? { ...s, annotations: newAnnotations } : s))
      );
      if (hasNewOpenItem) invalidateApprovalIfNeeded();
    },
    [activeSheetId, guardEdit, setSheets, sheets, invalidateApprovalIfNeeded]
  );

  const handleAddReviewComment = useCallback(
    (input: {
      sheetId: string;
      targetType: AnnotationTargetType;
      targetId?: string;
      comment: string;
    }) => {
      if (!guardEdit()) return;
      const sheet = sheets.find((s) => s.id === input.sheetId);
      if (!sheet) return;

      let x: number | undefined;
      let y: number | undefined;
      if (input.targetType === 'sheet') {
        const viewport = getVisibleCanvasSize();
        const centerX = (viewport.width / 2 - pan.x) / zoom;
        const centerY = (viewport.height / 2 - pan.y) / zoom;
        const offset = ((sheet.annotations?.length || 0) % 6) * 28;
        const bounds = sheetGeometry.safeBounds;
        const nextX = Math.round((centerX + offset) / 20) * 20;
        const nextY = Math.round((centerY + offset) / 20) * 20;
        x = Math.min(Math.max(nextX, bounds.minX + 40), bounds.maxX - 320);
        y = Math.min(Math.max(nextY, bounds.minY + 40), bounds.maxY - 160);
      } else {
        const anchor = getTargetAnchor(sheet, input.targetType, input.targetId);
        x = anchor.x;
        y = anchor.y;
      }

      const newPin = createReviewAnnotation({
        sheet,
        targetType: input.targetType,
        targetId: input.targetId,
        comment: input.comment,
        author: reviewAuthor,
        x,
        y,
      });
      setSheets((prev) =>
        prev.map((s) =>
          s.id === sheet.id ? { ...s, annotations: [...(s.annotations || []), newPin] } : s
        )
      );
      invalidateApprovalIfNeeded();
    },
    [
      guardEdit,
      sheets,
      getVisibleCanvasSize,
      pan.x,
      pan.y,
      zoom,
      sheetGeometry.safeBounds,
      reviewAuthor,
      invalidateApprovalIfNeeded,
    ]
  );

  const handleAddReviewReply = useCallback(
    (sheetId: string, annotationId: string, comment: string) => {
      if (!guardEdit()) return;
      const reply = createAnnotationReply(reviewAuthor, comment);
      setSheets((prev) =>
        prev.map((s) =>
          s.id === sheetId
            ? {
                ...s,
                annotations: (s.annotations || []).map((pin) =>
                  pin.id === annotationId ? appendAnnotationReply(pin, reply) : pin
                ),
              }
            : s
        )
      );
    },
    [guardEdit, reviewAuthor]
  );

  const handleSetReviewAnnotationStatus = useCallback(
    (sheetId: string, annotationId: string, status: AnnotationStatus) => {
      if (!guardEdit()) return;
      setSheets((prev) =>
        prev.map((s) =>
          s.id === sheetId
            ? {
                ...s,
                annotations: (s.annotations || []).map((pin) =>
                  pin.id === annotationId
                    ? applyAnnotationStatus(pin, status, reviewAuthor)
                    : pin
                ),
              }
            : s
        )
      );
      if (status === 'open') invalidateApprovalIfNeeded();
    },
    [guardEdit, reviewAuthor, invalidateApprovalIfNeeded]
  );

  const handleDeleteReviewAnnotation = useCallback(
    (sheetId: string, annotationId: string) => {
      if (!guardEdit()) return;
      setSheets((prev) =>
        prev.map((s) =>
          s.id === sheetId
            ? {
                ...s,
                annotations: (s.annotations || []).filter((pin) => pin.id !== annotationId),
              }
            : s
        )
      );
    },
    [guardEdit]
  );

  const handleApproveReviewSignOff = useCallback(() => {
    if (!guardEdit()) return;
    if (!isReviewReadyForApproval(sheets)) {
      const latest = summarizeReview(sheets);
      setZoneNotice({
        message: `Resolve ${latest.open} open review item(s) before sign-off approval.`,
      });
      return;
    }
    const now = new Date();
    setMetadata((prev) => ({
      ...prev,
      signOff: {
        signed: true,
        signee: reviewAuthor,
        signedAt: now.toISOString().split('T')[0],
        updatedAt: now.toISOString(),
      },
    }));
    setZoneNotice({ message: 'Design approved for sign-off.' });
  }, [guardEdit, sheets, reviewAuthor, setMetadata]);

  const handleRevokeReviewSignOff = useCallback(() => {
    if (!guardEdit()) return;
    setMetadata((prev) => ({
      ...prev,
      signOff: {
        signed: false,
        signee: '',
        signedAt: undefined,
        updatedAt: new Date().toISOString(),
      },
    }));
    setZoneNotice({ message: 'Sign-off approval revoked.' });
  }, [guardEdit, setMetadata]);

  const handleNavigateReviewTarget = useCallback(
    (sheetId: string, targetType: AnnotationTargetType, targetId?: string) => {
      setIsReviewOpen(false);
      setCurrentTool('select');
      const sheet = sheets.find((s) => s.id === sheetId);
      if (targetType === 'device' && targetId && sheet?.devices.some((d) => d.id === targetId)) {
        handleFocusDevice(targetId, sheetId);
        return;
      }
      if (targetType === 'cable' && targetId && sheet?.cables.some((c) => c.id === targetId)) {
        handleFocusCable(targetId, sheetId);
        return;
      }
      if (sheetId && sheetId !== activeSheetId) setActiveSheetId(sheetId);
      setSelectedDeviceIds(new Set());
      setSelectedCableId(null);
      setSelectedSymbolId(null);
      setSelectedLocationGroupId(null);
      if (targetType !== 'sheet') {
        setZoneNotice({
          message: `The linked ${targetType} is no longer on ${
            sheet?.sheetNumber || 'this sheet'
          }. Showing the sheet instead.`,
        });
      }
    },
    [activeSheetId, handleFocusDevice, handleFocusCable, sheets]
  );

  const handleUpdateFieldTestPlan = useCallback(
    (nextPlan: FieldTestPlan) => {
      if (!guardEdit()) return;
      const stamp = nextPlan.updatedAt || new Date().toISOString();
      const shouldRevokeAcceptance =
        metadata.commissioningSignOff?.acceptanceStatus === 'accepted' &&
        getFieldTestPlanSummary(nextPlan).blockers > 0;
      setMetadata((prev) => ({
        ...prev,
        fieldTestPlan: { ...nextPlan, updatedAt: stamp },
        ...(shouldRevokeAcceptance && prev.commissioningSignOff
          ? {
              commissioningSignOff: {
                ...prev.commissioningSignOff,
                acceptanceStatus: 'conditional' as const,
              },
            }
          : {}),
      }));
      if (shouldRevokeAcceptance) {
        setZoneNotice({
          message:
            'Acceptance status changed to Conditional because open field test or punch items remain.',
        });
      }
    },
    [guardEdit, metadata.commissioningSignOff?.acceptanceStatus, setMetadata]
  );

  const handleNavigateFieldTarget = useCallback(
    (target: FieldTestTarget) => {
      setIsFieldTestPlanOpen(false);
      setCurrentTool('select');
      const sheet = resolveFieldTargetSheet(target, sheets);
      if (!sheet) {
        setZoneNotice({ message: 'The linked field test target sheet no longer exists.' });
        return;
      }
      openCanvasView();
      if (
        (target.targetType === 'device' || target.targetType === 'port') &&
        target.deviceId &&
        sheet.devices.some((device) => device.id === target.deviceId)
      ) {
        setWorkspaceMode('commission');
        handleFocusDevice(target.deviceId, sheet.id);
        return;
      }
      if (
        target.targetType === 'cable' &&
        target.cableId &&
        sheet.cables.some((cable) => cable.id === target.cableId)
      ) {
        setWorkspaceMode('commission');
        handleFocusCable(target.cableId, sheet.id);
        return;
      }
      if (sheet.id !== activeSheetId) setActiveSheetId(sheet.id);
      setSelectedDeviceIds(new Set());
      setSelectedCableId(null);
      setSelectedSymbolId(null);
      setSelectedLocationGroupId(null);
      if (target.targetType !== 'sheet') {
        setZoneNotice({
          message: `The linked ${
            target.targetType === 'port' ? 'device port' : target.targetType
          } is no longer on ${sheet.sheetNumber || 'this sheet'}. Showing the sheet instead.`,
        });
      }
    },
    [
      activeSheetId,
      handleFocusDevice,
      handleFocusCable,
      openCanvasView,
      sheets,
    ]
  );

  const handleStartRedlineFromReview = useCallback(() => {
    if (!guardEdit()) return;
    setIsReviewOpen(false);
    setWorkspaceMode('design');
    setCurrentTool('redline');
    setZoneNotice({
      message: 'Redline tool active. Drag Box, Arrow, or Freehand markup on the sheet, then press Done.',
    });
  }, [guardEdit]);

  // Update cable/canvas symbols (Text Boxes, AVIXA, Page References) on active sheet
  const handleUpdateSymbols = useCallback(
    (newSymbols: CanvasSymbol[]) => {
      setSheets((prev) =>
        prev.map((s) => (s.id === activeSheetId ? { ...s, symbols: newSymbols } : s))
      );
    },
    [activeSheetId]
  );

  // Update AVIXA Location Boundary Zones on active sheet
  const handleUpdateLocationGroups = useCallback(
    (newGroups: LocationGroup[]) => {
      setSheets((prev) =>
        prev.map((s) => (s.id === activeSheetId ? { ...s, locationGroups: newGroups } : s))
      );
    },
    [activeSheetId]
  );

  // Auto-generate Location Boundary Zones from existing device location fields on active sheet
  const handleGenerateLocationZones = useCallback(() => {
    if (!currentSheet || workspaceMode === 'commission') return;
    setShowLocationZones(true);
    const result = generateLocationGroupsFromSheet(
      currentSheet.devices,
      currentSheet.cables,
      currentSheet.locationGroups || [],
      euroblockMode
    );
    if (result.groups.length === 0) {
      setZoneNotice({
        message:
          'No assigned device locations found on this sheet. Assign locations or draw a manual Zone (Z).',
      });
      return;
    }
    handleUpdateLocationGroups(result.groups);
    if (result.scatteredLocations.length > 0) {
      setZoneNotice({
        message: `Generated ${result.groups.length} location zones. ${result.scatteredLocations.join(', ')} has scattered devices.`,
        suggestArrange: true,
      });
    } else {
      const detail =
        result.createdCount > 0
          ? `Created ${result.createdCount} and updated ${result.updatedCount} location zones.`
          : `Updated ${result.updatedCount} location zones from device locations.`;
      setZoneNotice({ message: detail });
    }
  }, [currentSheet, workspaceMode, euroblockMode, handleUpdateLocationGroups]);

  // Cluster co-located devices into clean left-to-right AVIXA Location Boundary Zones preserving signal flow
  const handleArrangeByLocation = useCallback(() => {
    if (!currentSheet || workspaceMode === 'commission') return;
    setShowLocationZones(true);
    const result = arrangeDevicesByLocation(
      currentSheet.devices,
      currentSheet.cables,
      currentSheet.locationGroups || [],
      euroblockMode,
      sheetGeometry.safeBounds
    );
    setSheets((prev) =>
      prev.map((s) =>
        s.id === activeSheetId
          ? {
              ...s,
              devices: result.devices,
              locationGroups: result.locationGroups,
            }
          : s
      )
    );
    setZoneNotice({
      message:
        result.groupCount > 0
          ? `Arranged devices into ${result.groupCount} location ${result.groupCount === 1 ? 'zone' : 'zones'} preserving signal flow.`
          : 'Arranged devices on sheet. Assign device locations to wrap them in zones.',
    });

    // Frame arranged layout cleanly inside the viewport
    const { width, height } = getVisibleCanvasSize();
    const wiredMap = buildWiredPortMap(currentSheet.cables);
    const rects = [
      ...result.devices.map((d) => {
        const layout = getDeviceLayout(d, {
          wiredPortIds: wiredMap.get(d.id),
          euroblockMode,
        });
        return { x: d.x, y: d.y, width: layout.deviceWidth, height: layout.totalHeight };
      }),
      ...result.locationGroups.map((z) => ({
        x: z.x,
        y: Math.max(0, z.y - 20),
        width: z.width,
        height: z.height + 20,
      })),
    ];
    if (rects.length > 0) {
      const nextVp = computeFitToContentViewport(rects, width, height);
      setZoom(nextVp.zoom);
      setPan(nextVp.pan);
    }
  }, [currentSheet, workspaceMode, euroblockMode, activeSheetId, getVisibleCanvasSize, sheetGeometry.safeBounds]);

  // One-click Auto-Clean Layout: organizes signal flow + non-overlapping zones + reports before/after improvements
  const handleAutoCleanLayout = useCallback(() => {
    if (!currentSheet || workspaceMode === 'commission' || currentSheet.devices.length === 0) return;
    const cleaned = autoCleanSheetLayout(currentSheet, euroblockMode, sheetGeometry.safeBounds);
    if (cleaned.modeUsed === 'by-location' && cleaned.locationGroups.length > 0) {
      setShowLocationZones(true);
    }
    setSheets((prev) =>
      prev.map((s) =>
        s.id === activeSheetId
          ? {
              ...s,
              devices: cleaned.devices,
              locationGroups: cleaned.locationGroups,
              cables: cleaned.cables,
            }
          : s
      )
    );
    const { beforeReport, afterReport } = cleaned;
    setZoneNotice({
      message: `Auto-cleaned layout: ${afterReport.issueCount} layout ${afterReport.issueCount === 1 ? 'issue' : 'issues'} (was ${beforeReport.issueCount}), ${afterReport.crossingCount} ${afterReport.crossingCount === 1 ? 'crossing' : 'crossings'} (was ${beforeReport.crossingCount}).`,
    });

    const { width, height } = getVisibleCanvasSize();
    const wiredMap = buildWiredPortMap(cleaned.cables);
    const rects = [
      ...cleaned.devices.map((d) => {
        const layout = getDeviceLayout(d, {
          wiredPortIds: wiredMap.get(d.id),
          euroblockMode,
        });
        return { x: d.x, y: d.y, width: layout.deviceWidth, height: layout.totalHeight };
      }),
      ...cleaned.locationGroups.map((z) => ({
        x: z.x,
        y: Math.max(0, z.y - 20),
        width: z.width,
        height: z.height + 20,
      })),
    ];
    if (rects.length > 0) {
      const nextVp = computeFitToContentViewport(rects, width, height);
      setZoom(nextVp.zoom);
      setPan(nextVp.pan);
    }
  }, [currentSheet, workspaceMode, euroblockMode, activeSheetId, getVisibleCanvasSize, sheetGeometry.safeBounds]);

  // Apply a one-click validation/layout fix across all sheets (undoable like any canvas edit)
  const handleApplyValidationFix = useCallback(
    (fix: ValidationFixAction) => {
      if (workspaceMode === 'commission') {
        setZoneNotice({
          message: 'Validation fixes are read-only in Commission mode. Switch to Design mode to edit the schematic.',
        });
        return;
      }
      if (!guardEdit()) return;
      if (fix.cableUpdates.length === 0 && fix.deviceUpdates.length === 0) return;

      const cableUpdateMap = new Map<string, Partial<CableConnection>>();
      for (const update of fix.cableUpdates) {
        const existing = cableUpdateMap.get(update.cableId);
        cableUpdateMap.set(
          update.cableId,
          existing ? { ...existing, ...update.updates } : { ...update.updates }
        );
      }
      const deviceUpdateMap = new Map<string, Partial<PlacedDevice>>();
      for (const update of fix.deviceUpdates) {
        const existing = deviceUpdateMap.get(update.deviceId);
        deviceUpdateMap.set(
          update.deviceId,
          existing ? { ...existing, ...update.updates } : { ...update.updates }
        );
      }

      setSheets((prev) =>
        prev.map((sheet) => {
          let changed = false;
          let mayAffectBounds = false;
          const nextCables = sheet.cables.map((cable) => {
            const updates = cableUpdateMap.get(cable.id);
            if (!updates) return cable;
            changed = true;
            if (
              'fromDeviceId' in updates ||
              'fromPortId' in updates ||
              'toDeviceId' in updates ||
              'toPortId' in updates
            ) {
              mayAffectBounds = true;
            }
            const merged: CableConnection = { ...cable, ...updates };
            if (
              updates.signalCategory &&
              updates.signalCategory !== cable.signalCategory &&
              !('color' in updates)
            ) {
              merged.color = activeColorStandard[updates.signalCategory] || merged.color;
            }
            return merged;
          });
          const nextDevices = sheet.devices.map((device) => {
            const updates = deviceUpdateMap.get(device.id);
            if (!updates) return device;
            changed = true;
            if ('x' in updates || 'y' in updates) mayAffectBounds = true;
            return { ...device, ...updates };
          });
          if (!changed) return sheet;
          const nextZones =
            mayAffectBounds && sheet.locationGroups && sheet.locationGroups.length > 0
              ? expandZonesToFitDevices(
                  sheet.locationGroups,
                  nextDevices,
                  nextCables,
                  euroblockMode,
                  undefined,
                  sheetGeometry.safeBounds
                )
              : sheet.locationGroups;
          return {
            ...sheet,
            cables: nextCables,
            devices: nextDevices,
            locationGroups: nextZones,
          };
        })
      );

      const firstCableId = fix.cableUpdates[0]?.cableId;
      const firstDeviceId = fix.deviceUpdates[0]?.deviceId;
      if (firstCableId && currentSheet?.cables.some((cable) => cable.id === firstCableId)) {
        setSelectedCableId(firstCableId);
        setSelectedDeviceIds(new Set());
        setSelectedSymbolId(null);
        setSelectedLocationGroupId(null);
      } else if (firstDeviceId && currentSheet?.devices.some((device) => device.id === firstDeviceId)) {
        setSelectedCableId(null);
        setSelectedDeviceIds(new Set([firstDeviceId]));
        setSelectedSymbolId(null);
        setSelectedLocationGroupId(null);
      }
      setZoneNotice({ message: fix.summary });
    },
    [guardEdit, workspaceMode, setSheets, activeColorStandard, euroblockMode, sheetGeometry.safeBounds, currentSheet]
  );

  // Auto-Wire Chain: connect compatible open output -> input ports on the active sheet (or selection)
  const handleAutoWireChain = useCallback(() => {
    if (workspaceMode === 'commission') {
      setZoneNotice({
        message: 'Auto-Wire Chain is read-only in Commission mode. Switch to Design mode to add cables.',
      });
      return;
    }
    if (!guardEdit()) return;
    if (!currentSheet || !autoWireScopeDeviceIds || !autoWirePlan) {
      setZoneNotice({
        message:
          'Select two or more devices on this sheet, then use Auto-Wire Chain to connect compatible open output and input ports in left-to-right order.',
      });
      return;
    }
    const additions = autoWirePlan.additions;
    if (additions.length === 0) {
      setZoneNotice({
        message:
          'Auto-Wire Chain found no compatible open output/input pairs between the selected devices. Free a used port or add a matching device.',
      });
      return;
    }

    setSheets((prev) =>
      prev.map((sheet) => {
        if (sheet.id !== activeSheetId) return sheet;
        const existingIds = new Set(sheet.cables.map((cable) => cable.id));
        const freshCables = additions.filter((cable) => !existingIds.has(cable.id));
        if (freshCables.length === 0) return sheet;
        const nextCables = [...sheet.cables, ...freshCables];
        const nextZones =
          sheet.locationGroups && sheet.locationGroups.length > 0
            ? expandZonesToFitDevices(
                sheet.locationGroups,
                sheet.devices,
                nextCables,
                euroblockMode,
                undefined,
                sheetGeometry.safeBounds
              )
            : sheet.locationGroups;
        return { ...sheet, cables: nextCables, locationGroups: nextZones };
      })
    );

    const tags = additions.map((cable) => cable.cableIdTag);
    const tagSummary =
      tags.length <= 3
        ? tags.join(', ')
        : `${tags.slice(0, 3).join(', ')} +${tags.length - 3} more`;
    if (additions[0]) {
      setSelectedCableId(additions[0].id);
      setSelectedDeviceIds(new Set());
      setSelectedSymbolId(null);
      setSelectedLocationGroupId(null);
    }
    setZoneNotice({
      message: `Auto-wired ${additions.length} connection${additions.length === 1 ? '' : 's'} between selected devices: ${tagSummary}.`,
    });
  }, [
    guardEdit,
    workspaceMode,
    currentSheet,
    autoWirePlan,
    autoWireScopeDeviceIds,
    setSheets,
    activeSheetId,
    euroblockMode,
    sheetGeometry.safeBounds,
  ]);

  // Add a symbol from sidebar preset (attaches to selected cable if one is selected, otherwise places cleanly)
  const handleAddSymbolFromSidebar = useCallback(
    (preset: SymbolPreset) => {
      if (!currentSheet) return;
      const fallbackSheet = sheets.find((s) => s.id !== activeSheetId) || sheets[0];
      const targetCableId =
        selectedCableId ||
        (currentSheet.cables.length > 0 && preset.category !== 'textbox'
          ? currentSheet.cables[0].id
          : null);

      const canvasX = Math.round((-pan.x + 360) / zoom / 20) * 20;
      const canvasY = Math.round((-pan.y + 220) / zoom / 20) * 20;

      const existingOnCable = targetCableId
        ? (currentSheet.symbols || []).filter((s) => s.attachedCableId === targetCableId).length
        : 0;
      const staggeredT = Math.min(0.82, Math.max(0.18, 0.5 + (existingOnCable % 2 === 0 ? 1 : -1) * Math.ceil(existingOnCable / 2) * 0.14));

      const newSym = createSymbolFromPreset(preset, {
        x: Math.max(120, canvasX),
        y: Math.max(100, canvasY),
        attachedCableId: targetCableId,
        cablePositionT: staggeredT,
        targetSheetNumber: fallbackSheet?.sheetNumber,
        targetSheetId: fallbackSheet && fallbackSheet.id !== activeSheetId ? fallbackSheet.id : undefined,
      });

      handleUpdateSymbols([...(currentSheet.symbols || []), newSym]);
      setSelectedSymbolId(newSym.id);
      setSelectedCableId(null);
      setSelectedDeviceIds(new Set());
    },
    [currentSheet, sheets, activeSheetId, selectedCableId, pan, zoom, handleUpdateSymbols]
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
          currentSheet.cables,
          undefined,
          sheetGeometry.safeBounds
        );
        finalX = constrained.x;
        finalY = constrained.y;
      }

      const newDev: PlacedDevice = {
        id: `dev-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        templateId: template.id,
        deviceTag: template.deviceTag,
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
        rackDepthInches: template.rackDepthInches,
        rackHorizontalPosition: template.rackHorizontalPosition || 0,
        rackScrewCount: template.rackScrewCount,
        speakerTapWatts: template.speakerTapWatts,
        speakerVoltageMode: template.speakerVoltageMode || '70v',
        availableTaps: template.availableTaps ? [...template.availableTaps] : undefined,
        amplifierChannelWatts: template.amplifierChannelWatts,
        poeBudgetWatts: template.poeBudgetWatts,
        powerConsumptionWatts: template.powerConsumptionWatts,
        notes: template.notes,
      };

      if (currentSheet) {
        // Auto-assign location if dropped inside a visible Location Boundary Zone
        const allZones = currentSheet.locationGroups || [];
        const activeZones = showLocationZones ? allZones : [];
        let dropZoneId: string | null = null;
        if (activeZones.length > 0) {
          const dropZone = findBestEnclosingZone(newDev, activeZones, undefined, euroblockMode);
          if (dropZone && dropZone.autoAssignOnDrop !== false) {
            newDev.location = mergeLocationWithRackSuffix(dropZone.name, newDev.location);
            dropZoneId = dropZone.id;
          }
        }
        const nextDevices = [...currentSheet.devices, newDev];
        const extraMap = dropZoneId
          ? new Map<string, Set<string>>([[dropZoneId, new Set([newDev.id])]])
          : undefined;
        const nextZones =
          allZones.length > 0
            ? expandZonesToFitDevices(
                allZones,
                nextDevices,
                currentSheet.cables,
                euroblockMode,
                extraMap,
                sheetGeometry.safeBounds
              )
            : allZones;

        setSheets((prev) =>
          prev.map((s) =>
            s.id === activeSheetId
              ? { ...s, devices: nextDevices, locationGroups: nextZones }
              : s
          )
        );
        setSelectedDeviceId(newDev.id);
        setSelectedCableId(null);
        setSelectedSymbolId(null);
        setSelectedLocationGroupId(null);
      }
    },
    [currentSheet, activeSheetId, showLocationZones, euroblockMode, sheetGeometry.safeBounds]
  );

  // Atomically place multiple speakers with optional daisy-chaining and amplifier wiring
  const handlePlaceMultipleSpeakers = useCallback(
    (config: SpeakerBatchConfig) => {
      if (!currentSheet || !bulkSpeakerTemplate) return;
      const canvasX = Math.max(50, Math.round((-pan.x + 300) / zoom / 20) * 20);
      const canvasY = Math.max(50, Math.round((-pan.y + 200) / zoom / 20) * 20);
      const physicalRoutingStyle = routingStyle === 'wireless' ? 'orthogonal' : routingStyle;

      const result = buildSpeakerBatchPlacement({
        template: bulkSpeakerTemplate,
        config,
        existingDevices: currentSheet.devices,
        existingCables: currentSheet.cables,
        locationGroups: currentSheet.locationGroups || [],
        showLocationZones,
        viewportAnchor: { x: canvasX, y: canvasY },
        activeColorStandard,
        routingStyle: physicalRoutingStyle,
        euroblockMode,
      });

      setSheets((prev) =>
        prev.map((s) => {
          if (s.id !== activeSheetId) return s;
          const nextDevices = [...s.devices, ...result.devices];
          const nextCables = [...s.cables, ...result.cables];
          const nextZones =
            s.locationGroups && s.locationGroups.length > 0
              ? expandZonesToFitDevices(
                  s.locationGroups,
                  nextDevices,
                  nextCables,
                  euroblockMode,
                  undefined,
                  sheetGeometry.safeBounds
                )
              : s.locationGroups;
          return {
            ...s,
            devices: nextDevices,
            cables: nextCables,
            locationGroups: nextZones,
          };
        })
      );

      setSelectedDeviceIds(new Set(result.devices.map((d) => d.id)));
      setSelectedCableId(null);
      setSelectedSymbolId(null);
      setSelectedLocationGroupId(null);

      const cableSummary =
        result.cables.length > 0
          ? ` and auto-wired ${result.cables.length} cable${result.cables.length > 1 ? 's' : ''} (${
              result.cableTags[0] === result.cableTags[result.cableTags.length - 1]
                ? result.cableTags[0]
                : `${result.cableTags[0]} → ${result.cableTags[result.cableTags.length - 1]}`
            })`
          : '';
      setZoneNotice({
        message: `Placed ${result.devices.length} speakers${cableSummary}. Drag to reposition the selected group.`,
      });
    },
    [
      currentSheet,
      bulkSpeakerTemplate,
      pan,
      zoom,
      routingStyle,
      showLocationZones,
      activeColorStandard,
      euroblockMode,
      activeSheetId,
      sheetGeometry.safeBounds,
    ]
  );

  // Auto-space current sheet devices maintaining 20px vertical space minimum and cable-type-aware horizontal raceways
  const handleAutoSpaceCurrentSheet = useCallback(() => {
    if (!currentSheet) return;
    const spaced = autoSpaceSheetDevices(
      currentSheet.devices,
      currentSheet.cables,
      euroblockMode,
      sheetGeometry.safeBounds
    );
    handleUpdateDevices(spaced);
  }, [currentSheet, handleUpdateDevices, euroblockMode, sheetGeometry.safeBounds]);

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
      symbols: [],
      locationGroups: [],
    };
    setSheets([...sheets, newSheet]);
    setActiveSheetId(newSheet.id);
  };

  // Update sheets while pruning orphaned cross-sheet cables and preserving a valid active sheet
  const handleUpdateSheets = useCallback(
    (nextSheets: CanvasSheet[]) => {
      const validDeviceIds = new Set(nextSheets.flatMap((s) => s.devices.map((d) => d.id)));
      const cleanedSheets = nextSheets.map((s) => ({
        ...s,
        cables: s.cables.filter(
          (c) => validDeviceIds.has(c.fromDeviceId) && validDeviceIds.has(c.toDeviceId)
        ),
      }));
      setSheets(cleanedSheets);
      if (cleanedSheets.length > 0 && !cleanedSheets.some((s) => s.id === activeSheetId)) {
        setActiveSheetId(cleanedSheets[0].id);
      }
    },
    [activeSheetId]
  );

  // Selection handler supporting single and multi-selection
  const handleSelectElement = (
    type: 'device' | 'cable' | 'symbol' | 'location' | null,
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
      setSelectedSymbolId(null);
      setSelectedLocationGroupId(null);
    } else if (type === 'cable') {
      setSelectedCableId(id);
      setSelectedDeviceIds(new Set());
      setSelectedSymbolId(null);
      setSelectedLocationGroupId(null);
    } else if (type === 'symbol') {
      setSelectedSymbolId(id);
      setSelectedDeviceIds(new Set());
      setSelectedCableId(null);
      setSelectedLocationGroupId(null);
    } else if (type === 'location') {
      setSelectedLocationGroupId(id);
      setSelectedDeviceIds(new Set());
      setSelectedCableId(null);
      setSelectedSymbolId(null);
    } else {
      setSelectedDeviceIds(new Set());
      setSelectedCableId(null);
      setSelectedSymbolId(null);
      setSelectedLocationGroupId(null);
    }
  };

  const handleSelectMultipleDevices = useCallback((ids: string[], isAppend: boolean = false) => {
    setSelectedDeviceIds((prev) => {
      const next = isAppend ? new Set(prev) : new Set<string>();
      ids.forEach((id) => next.add(id));
      return next;
    });
    setSelectedCableId(null);
    setSelectedSymbolId(null);
    setSelectedLocationGroupId(null);
  }, []);

  // Delete selected item or items (locked in Commission mode)
  const handleDeleteSelected = useCallback(() => {
    if (!currentSheet || workspaceMode === 'commission') return;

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
    } else if (selectedSymbolId) {
      handleUpdateSymbols((currentSheet.symbols || []).filter((s) => s.id !== selectedSymbolId));
      setSelectedSymbolId(null);
    } else if (selectedLocationGroupId) {
      handleUpdateLocationGroups(
        (currentSheet.locationGroups || []).filter((g) => g.id !== selectedLocationGroupId)
      );
      setSelectedLocationGroupId(null);
    }
  }, [
    currentSheet,
    workspaceMode,
    selectedDeviceIds,
    selectedCableId,
    selectedSymbolId,
    selectedLocationGroupId,
    handleUpdateDevices,
    handleUpdateCables,
    handleUpdateSymbols,
    handleUpdateLocationGroups,
  ]);

  // Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const hasModifier = e.ctrlKey || e.metaKey;
      const keyLower = e.key.toLowerCase();

      // Project file shortcuts work anywhere outside open dialogs
      const dialogOpen = Boolean(document.querySelector('[role="dialog"]'));
      if (!dialogOpen) {
        if (hasModifier && keyLower === 's') {
          e.preventDefault();
          if (e.shiftKey) {
            setIsSaveAsModalOpen(true);
          } else {
            handleSaveCurrentProject();
          }
          return;
        }
        if (hasModifier && keyLower === 'o') {
          e.preventDefault();
          setIsOpenProjectModalOpen(true);
          return;
        }
        if (e.altKey && !hasModifier && keyLower === 'n') {
          e.preventDefault();
          setIsNewProjectModalOpen(true);
          return;
        }
        if (hasModifier && !e.altKey && keyLower === 'k') {
          e.preventDefault();
          setIsQuickFindOpen(true);
          return;
        }
      }

      // Ignore canvas shortcuts if typing in form controls or when a dialog is open
      const target = e.target as HTMLElement | null;
      if (
        !target ||
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
        target.isContentEditable ||
        dialogOpen
      ) {
        return;
      }

      if (hasModifier && keyLower === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          requestRedo();
        } else {
          requestUndo();
        }
        return;
      }

      if (hasModifier && keyLower === 'y') {
        e.preventDefault();
        requestRedo();
        return;
      }

      if (hasModifier && keyLower === 'a') {
        if (workspaceMode === 'commission') return;
        e.preventDefault();
        if (currentSheet) {
          handleSelectMultipleDevices(currentSheet.devices.map((d) => d.id));
        }
        return;
      }

      if (!hasModifier && !e.altKey) {
        if (keyLower === '/') {
          e.preventDefault();
          setIsQuickFindOpen(true);
          return;
        }
        if (keyLower === 'v') setCurrentTool('select');
        if (keyLower === 'h') setCurrentTool('pan');
        if (workspaceMode !== 'commission' && keyLower === 'w') setCurrentTool('wire');
        if (workspaceMode !== 'commission' && keyLower === 's') setCurrentTool('symbol');
        if (workspaceMode !== 'commission' && keyLower === 'z') setCurrentTool('zone');
        if (keyLower === 't') setCurrentTool('tracer');
        if (workspaceMode !== 'commission' && keyLower === 'c' && canEditRef.current) {
          setCurrentTool('annotate');
        }
        if (workspaceMode !== 'commission' && keyLower === 'r' && canEditRef.current) {
          setCurrentTool('redline');
        }
      }
      if (e.shiftKey && (e.key === '!' || e.code === 'Digit1')) {
        e.preventDefault();
        handleFitToView();
      }
      if (workspaceMode !== 'commission' && (e.key === 'Delete' || e.key === 'Backspace')) {
        handleDeleteSelected();
      }
      if (e.key === '[') {
        handleToggleSidebar();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    currentSheet,
    workspaceMode,
    handleSelectMultipleDevices,
    handleDeleteSelected,
    handleToggleSidebar,
    handleFitToView,
    handleSaveCurrentProject,
    requestUndo,
    requestRedo,
  ]);

  const hasCanvasSelection =
    selectedDeviceIds.size > 0 ||
    selectedCableId !== null ||
    selectedSymbolId !== null ||
    selectedLocationGroupId !== null;

  // Close floating inspectors / Commissioning drawer / selection on Escape (even while focused in an input)
  useEscapeDismiss(
    hasCanvasSelection,
    () => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      setSelectedDeviceIds(new Set());
      setSelectedCableId(null);
      setSelectedSymbolId(null);
      setSelectedLocationGroupId(null);
    },
    ESCAPE_PRIORITY.PANEL
  );

  // Close Signal Flow Validation Inspector drawer on Escape
  useEscapeDismiss(
    isValidationDrawerOpen,
    () => setIsValidationDrawerOpen(false),
    ESCAPE_PRIORITY.PANEL
  );

  // Exit active canvas tool (closes floating Symbol Stamp / Location Zone HUD bars) on Escape
  useEscapeDismiss(
    currentTool !== 'select',
    () => setCurrentTool('select'),
    ESCAPE_PRIORITY.TOOL
  );

  useEffect(() => {
    if (isViewerRole && (currentTool === 'redline' || currentTool === 'annotate')) {
      setCurrentTool('select');
    }
  }, [isViewerRole, currentTool]);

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
    <div className="flex flex-col h-dvh w-screen overflow-hidden bg-background font-sans text-foreground antialiased select-none">
      {isFieldViewActive ? (
        <MobileFieldView
          metadata={metadata}
          sheets={sheets}
          activeSheetId={activeSheetId}
          euroblockMode={euroblockMode}
          activeColorStandard={activeColorStandard}
          onSelectSheet={setActiveSheetId}
          onChangeEuroblockMode={handleChangeEuroblockMode}
          onTogglePortExpand={handleToggleDevicePortExpand}
          onSetAllDeviceCsxExpanded={handleSetAllDeviceCsxExpanded}
          onUpdateCableCommissioning={handleUpdateCableCommissioning}
          onUpdateDeviceCommissioning={handleUpdateDeviceCommissioning}
          onSwitchToCanvas={openCanvasView}
          onOpenCableSchedule={() => setIsCableScheduleOpen(true)}
          onOpenWireLabelStudio={handleOpenWireLabelStudio}
          onOpenBom={() => setIsBomOpen(true)}
          onOpenRack={() => setIsRackOpen(true)}
          onOpenAsBuiltReport={() => setIsAsBuiltReportOpen(true)}
          onOpenFieldTestPlan={() => setIsFieldTestPlanOpen(true)}
          onOpenTemplatesModal={() => setIsTemplatesModalOpen(true)}
          onOpenTerminationLibrary={handleOpenTerminationLibrary}
          onNewProject={() => setIsNewProjectModalOpen(true)}
          onOpenProject={() => setIsOpenProjectModalOpen(true)}
          onSaveProject={handleSaveCurrentProject}
          justSaved={justSaved}
          onOpenQrLabels={() => setIsQrLabelsOpen(true)}
          onOpenImportDevices={() => setIsImportDevicesOpen(true)}
          scanFocus={fieldScanFocus}
        />
      ) : (
        <>
          {/* 3-Zone Clean PC Top Menu Bar */}
          <Header
            metadata={metadata}
            hasUnsavedChanges={hasUnsavedChanges}
            justSaved={justSaved}
            savedProjectsCount={savedProjects.length}
            isElectron={isElectron}
            isWindowMaximized={isWindowMaximized}
            onMinimizeWindow={() => requestMinimizeWindow()}
            onToggleMaximizeWindow={() => {
              void requestToggleMaximizeWindow();
            }}
            onCloseApp={() => {
              const action = resolveWindowCloseAction({ isElectron, hasUnsavedChanges });
              if (action === 'close-native') {
                requestCloseWindow();
                return;
              }
              if (action === 'browser-close-notice') {
                requestCloseWindow();
                setIsCloseAppModalOpen(true);
                return;
              }
              setIsCloseAppModalOpen(true);
            }}
            onNewProject={() => setIsNewProjectModalOpen(true)}
            onOpenProject={() => setIsOpenProjectModalOpen(true)}
            onSaveProject={handleSaveCurrentProject}
            onSaveProjectAs={() => setIsSaveAsModalOpen(true)}
            onOpenProjectMetadata={() => setIsProjectMetadataOpen(true)}
            onOpenSheetManager={() => setIsSheetManagerOpen(true)}
            onOpenPdfModal={() => setIsPdfModalOpen(true)}
            onOpenAsBuiltReport={() => setIsAsBuiltReportOpen(true)}
            onOpenFieldTestPlan={() => setIsFieldTestPlanOpen(true)}
            onOpenWireLabelStudio={() => handleOpenWireLabelStudio()}
            onOpenTemplatesModal={() => setIsTemplatesModalOpen(true)}
            onOpenCableSchedule={() => setIsCableScheduleOpen(true)}
            onOpenLocationMap={() => setIsLocationMapOpen(true)}
            onOpenPreflightRules={() => setIsPreflightRulesOpen(true)}
            onOpenCheckpoints={() => setIsCheckpointsOpen(true)}
            canUndo={canUndo && !isViewerRole}
            canRedo={canRedo && !isViewerRole}
            onUndo={requestUndo}
            onRedo={requestRedo}
            onBuildHandoverPackage={() => void handleBuildHandoverPackage()}
            isBuildingHandoverPackage={isBuildingHandoverPackage}
            onOpenSmartTap={() => setIsSmartTapOpen(true)}
            has70vOverload={has70vOverload}
            onOpenBom={() => setIsBomOpen(true)}
            onOpenRack={() => setIsRackOpen(true)}
            onOpenCollab={() => setIsCollabOpen(true)}
            onOpenTerminationLibrary={() => handleOpenTerminationLibrary()}
            onOpenVssxImport={() => setIsVssxImportModalOpen(true)}
            onlineCount={team.onlineCount}
            isViewerRole={isViewerRole}
            onOpenTeamWorkspace={() => setIsTeamWorkspaceOpen(true)}
            onOpenQuickFind={() => setIsQuickFindOpen(true)}
            onOpenQrLabels={() => setIsQrLabelsOpen(true)}
            onImportDevices={() => setIsImportDevicesOpen(true)}
            onExportDxf={handleExportDxf}
            onOpenSpecDraft={openSpecDraft}
            onOpenBrowserCapture={openBrowserCapture}
          />

          {isViewerRole && (
            <div
              data-testid="viewer-readonly-banner"
              role="status"
              className="shrink-0 px-3 py-1 bg-amber-500/10 border-b border-amber-500/25 text-[11px] text-amber-200 flex items-center justify-center gap-2"
            >
              <span>Viewer mode is read-only. Editing, undo, and pushing changes are locked.</span>
              <button
                type="button"
                onClick={() => setIsTeamWorkspaceOpen(true)}
                className="underline underline-offset-2 hover:text-amber-100 cursor-pointer"
              >
                Change role
              </button>
            </div>
          )}

          {/* Slim Scrollbar-Free CAD Toolbar */}
          <Toolbar
            workspaceMode={workspaceMode}
            onChangeWorkspaceMode={handleChangeWorkspaceMode}
            isSidebarOpen={isSidebarOpen}
            onToggleSidebar={handleToggleSidebar}
            currentTool={currentTool}
            onSelectTool={setCurrentTool}
            routingStyle={routingStyle}
            onChangeRoutingStyle={setRoutingStyle}
            euroblockMode={euroblockMode}
            onChangeEuroblockMode={handleChangeEuroblockMode}
            selectedColorStandardId={selectedColorStandardId}
            onChangeColorStandard={handleChangeColorStandard}
            isSimulatingSignal={isSimulatingSignal}
            onToggleSignalSimulation={() => setIsSimulatingSignal(!isSimulatingSignal)}
            snapToGrid={snapToGrid}
            onToggleSnapToGrid={() => setSnapToGrid(!snapToGrid)}
            showLocationZones={showLocationZones}
            onToggleShowLocationZones={() => setShowLocationZones((prev) => !prev)}
            onGenerateLocationZones={handleGenerateLocationZones}
            onArrangeByLocation={handleArrangeByLocation}
            selectedElementCount={
              selectedDeviceIds.size > 0
                ? selectedDeviceIds.size
                : selectedCableId || selectedSymbolId || selectedLocationGroupId
                ? 1
                : 0
            }
            onDeleteSelected={handleDeleteSelected}
            onClearSheet={() => {
              if (workspaceMode === 'commission') return;
              handleUpdateDevices([]);
              handleUpdateCables([]);
              handleUpdateSymbols([]);
              handleUpdateLocationGroups([]);
              setSelectedSymbolId(null);
              setSelectedLocationGroupId(null);
            }}
            onAutoSpaceLayout={handleAutoSpaceCurrentSheet}
            onAutoCleanLayout={handleAutoCleanLayout}
            layoutIssueCount={layoutReport.issueCount}
            onOpenFieldView={openFieldView}
            canUndo={canUndo && !isViewerRole}
            canRedo={canRedo && !isViewerRole}
            onUndo={requestUndo}
            onRedo={requestRedo}
            onOpenCheckpoints={() => setIsCheckpointsOpen(true)}
            checkpointCount={checkpoints.length}
            onOpenReview={() => setIsReviewOpen(true)}
            openReviewCount={reviewSummary.open}
            reviewApproved={Boolean(metadata.signOff?.signed)}
            onBuildHandoverPackage={() => void handleBuildHandoverPackage()}
            isBuildingHandoverPackage={isBuildingHandoverPackage}
            onlineCount={team.onlineCount}
            isViewerRole={isViewerRole}
            onOpenTeamWorkspace={() => setIsTeamWorkspaceOpen(true)}
          />

      {/* Main Workspace: Collapsible Left Sidebar + CAD Canvas (+ Docked Right Commissioning Drawer) */}
      <div className="flex-1 flex overflow-hidden relative">
        {isSidebarOpen &&
          (workspaceMode === 'commission' ? (
            <CommissioningSidebar
              sheets={sheets}
              activeSheetId={activeSheetId}
              selectedCableId={selectedCableId}
              selectedDeviceId={selectedDeviceId}
              entityTab={commissioningEntityTab}
              onChangeEntityTab={setCommissioningEntityTab}
              onFocusCable={handleFocusCable}
              onFocusDevice={handleFocusDevice}
              onMarkCurrentSheetPulled={handleMarkCurrentSheetPulled}
              onResetCommissioningProgress={handleResetCommissioningProgress}
              onOpenWireLabelStudio={handleOpenWireLabelStudio}
              onOpenAsBuiltReport={() => setIsAsBuiltReportOpen(true)}
              onOpenFieldTestPlan={() => setIsFieldTestPlanOpen(true)}
              onOpenCommissioningImport={() => {
                if (!guardEdit()) return;
                setIsCommissioningImportOpen(true);
              }}
              fieldTestIssueCount={fieldTestPlanSummary.blockers}
              onCollapse={() => setIsCommissionSidebarOpen(false)}
            />
          ) : (
            <LibrarySidebar
              templates={standardTemplates}
              customTemplates={customTemplates}
              onAddDeviceToCanvas={(template) => {
                // Place near center of visible viewport
                const canvasX = Math.round((-pan.x + 300) / zoom / 20) * 20;
                const canvasY = Math.round((-pan.y + 200) / zoom / 20) * 20;
                handleAddDeviceFromTemplate(
                  template,
                  Math.max(sheetGeometry.safeBounds.minX + 60, canvasX),
                  Math.max(sheetGeometry.safeBounds.minY, canvasY)
                );
              }}
              onOpenPlaceMultipleSpeakers={(template) => setBulkSpeakerTemplate(template)}
              onAddSymbolToCanvas={handleAddSymbolFromSidebar}
              onSelectSymbolPresetForTool={(preset) => {
                setActiveSymbolPreset(preset);
                setCurrentTool('symbol');
              }}
              activeSymbolPresetId={currentTool === 'symbol' ? activeSymbolPreset.id : undefined}
              hasSelectedCable={Boolean(selectedCableId)}
              onOpenCustomDeviceModal={() => {
                if (!guardEdit()) return;
                setEditingTemplate(null);
                setIsCustomDeviceModalOpen(true);
              }}
              onOpenVssxImportModal={() => {
                if (!guardEdit()) return;
                setIsVssxImportModalOpen(true);
              }}
              onOpenSpecDraftModal={openSpecDraft}
              onOpenSharedLibrary={() => setIsSharedLibraryOpen(true)}
              onEditTemplate={handleEditTemplate}
              onDeleteCustomTemplate={handleDeleteCustomTemplate}
              customTabFocusSignal={customTabFocusSignal}
              onCollapse={() => setIsLibraryOpen(false)}
            />
          ))}

        {/* Interactive Schematic Drawing Canvas + Optional Validation Drawer */}
        <div className="flex-1 flex flex-col overflow-hidden relative">
          <div className="flex-1 flex flex-col overflow-hidden relative">
            <Canvas
              workspaceMode={workspaceMode}
              devices={currentSheet?.devices || []}
              cables={currentSheet?.cables || []}
              annotations={currentSheet?.annotations || []}
              symbols={currentSheet?.symbols || []}
              locationGroups={currentSheet?.locationGroups || []}
              showLocationZones={showLocationZones}
              currentTool={currentTool}
              onSelectTool={setCurrentTool}
              activeSymbolPreset={activeSymbolPreset}
              onChangeActiveSymbolPreset={setActiveSymbolPreset}
              routingStyle={routingStyle}
              euroblockMode={euroblockMode}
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
              onUpdateSymbols={handleUpdateSymbols}
              onUpdateLocationGroups={handleUpdateLocationGroups}
              onGenerateLocationZones={handleGenerateLocationZones}
              onArrangeByLocation={handleArrangeByLocation}
              onPanChange={setPan}
              onSelectElement={(type, id, isMulti) => {
                handleSelectElement(type, id, isMulti);
                if (workspaceMode === 'commission') {
                  if (type === 'cable' && id) setCommissioningEntityTab('cables');
                  if (type === 'device' && id) setCommissioningEntityTab('devices');
                }
              }}
              selectedDeviceId={selectedDeviceId}
              selectedDeviceIds={selectedDeviceIds}
              onSelectMultipleDevices={handleSelectMultipleDevices}
              selectedCableId={selectedCableId}
              selectedSymbolId={selectedSymbolId}
              selectedLocationGroupId={selectedLocationGroupId}
              onAddDeviceFromTemplate={handleAddDeviceFromTemplate}
              sheets={sheets}
              currentSheetId={activeSheetId}
              searchPortFocus={searchPortFocus}
              onNavigateToSheet={(sheetId) => setActiveSheetId(sheetId)}
              onCreateCrossSheetCable={handleCreateCrossSheetCable}
              onOpenSmartTap={() => setIsSmartTapOpen(true)}
              onZoomChange={(newZoom, newPan) => {
                setZoom(newZoom);
                if (newPan) setPan(newPan);
              }}
              annotationAuthor={reviewAuthor}
              canEditAnnotations={!isViewerRole}
              metadata={metadata}
              onOpenProjectMetadata={() => setIsProjectMetadataOpen(true)}
              onOpenSheetManager={() => setIsSheetManagerOpen(true)}
              sheetGeometry={sheetGeometry}
            />

            {/* Non-blocking Location Zone Feedback Toast */}
            {zoneNotice && (
              <div
                data-testid="location-zone-toast"
                data-canvas-hud="true"
                className="absolute top-4 left-1/2 -translate-x-1/2 z-45 bg-surface/95 border border-border rounded-xl px-3.5 py-2 shadow-2xl backdrop-blur-md flex items-center gap-3 text-xs text-foreground max-w-[90%]"
              >
                <span className="truncate">{zoneNotice.message}</span>
                {zoneNotice.suggestArrange && (
                  <button
                    type="button"
                    onClick={() => {
                      setZoneNotice(null);
                      handleArrangeByLocation();
                    }}
                    className="px-2.5 py-1 rounded-md bg-accent/20 hover:bg-accent/30 text-sky-300 font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                  >
                    Arrange by Location
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setZoneNotice(null)}
                  className="text-muted hover:text-foreground text-xs whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Floating Bottom-Right Canvas Zoom Control */}
            <CanvasZoomControl
              zoom={zoom}
              onZoomIn={() => handleZoomByStep(0.15)}
              onZoomOut={() => handleZoomByStep(-0.15)}
              onZoomReset={() => {
                setZoom(1);
                setPan({ x: 56, y: 40 });
              }}
              onFitToView={handleFitToView}
            />
          </div>

          {/* Automatic Signal Flow Validation Inspector Drawer */}
          <SignalValidationPanel
            isOpen={isValidationDrawerOpen}
            onClose={() => setIsValidationDrawerOpen(false)}
            issues={validationIssues}
            totalCablesCount={currentSheet?.cables.length || 0}
            onSelectCable={(cableId) => {
              handleSelectElement('cable', cableId);
            }}
            onSelectDevice={(deviceId) => {
              handleSelectElement('device', deviceId);
            }}
            onOpenSmartTap={() => setIsSmartTapOpen(true)}
            onAutoOptimizeZone={handleAutoOptimizeZone}
            layoutIssues={layoutReport.issues}
            crossingCount={layoutReport.crossingCount}
            onAutoCleanLayout={workspaceMode === 'commission' ? undefined : handleAutoCleanLayout}
            onManagePreflightRules={() => setIsPreflightRulesOpen(true)}
            issueFixPlans={validationFixPlans}
            layoutFixPlans={layoutFixPlans}
            onApplyValidationFix={
              workspaceMode === 'commission' ? undefined : handleApplyValidationFix
            }
            onAutoWireChain={workspaceMode === 'commission' ? undefined : handleAutoWireChain}
            autoWireCount={autoWirePlan?.additions.length ?? 0}
            autoWireHasSelection={Boolean(autoWireScopeDeviceIds)}
          />
        </div>

        {/* Docked Right Commissioning Inspector Drawer (380px) */}
        {workspaceMode === 'commission' && (selectedCableId || selectedDeviceId) && (() => {
          const allCables = sheets.flatMap((s) => s.cables);
          const allDevices = sheets.flatMap((s) => s.devices);
          const selectedCable = selectedCableId
            ? currentSheet?.cables.find((c) => c.id === selectedCableId) ||
              allCables.find((c) => c.id === selectedCableId) ||
              null
            : null;
          const selectedDevice =
            !selectedCable && selectedDeviceId
              ? currentSheet?.devices.find((d) => d.id === selectedDeviceId) ||
                allDevices.find((d) => d.id === selectedDeviceId) ||
                null
              : null;

          if (!selectedCable && !selectedDevice) return null;

          return (
            <CommissioningInspectorDrawer
              sheets={sheets}
              selectedCable={selectedCable}
              selectedDevice={selectedDevice}
              onClose={() => {
                setSelectedCableId(null);
                setSelectedDeviceIds(new Set());
              }}
              onUpdateCableCommissioning={handleUpdateCableCommissioning}
              onUpdateDeviceCommissioning={handleUpdateDeviceCommissioning}
              onFocusCable={handleFocusCable}
              onFocusDevice={handleFocusDevice}
              onOpenWireLabelStudio={handleOpenWireLabelStudio}
            />
          );
        })()}
      </div>

      {/* Slim CAD-Style Bottom Drawing Sheet Strip */}
      <SheetBar
        sheets={sheets}
        activeSheetId={activeSheetId}
        onSelectSheet={setActiveSheetId}
        onAddSheet={handleAddSheet}
        onOpenSheetManager={() => setIsSheetManagerOpen(true)}
        activeDeviceCount={currentSheet?.devices.length || 0}
        activeCableCount={currentSheet?.cables.length || 0}
        validationIssues={validationIssues}
        onToggleValidationDrawer={() => setIsValidationDrawerOpen(!isValidationDrawerOpen)}
        isValidationDrawerOpen={isValidationDrawerOpen}
      />
        </>
      )}

      {/* Modals */}
      <CustomDeviceModal
        isOpen={isCustomDeviceModalOpen}
        onClose={() => {
          setIsCustomDeviceModalOpen(false);
          setEditingTemplate(null);
        }}
        onSaveTemplate={handleSaveTemplate}
        editingTemplate={editingTemplate}
        standardTemplates={standardTemplates}
        customTemplates={customTemplates}
      />

      <SharedLibraryModal
        isOpen={isSharedLibraryOpen}
        onClose={() => setIsSharedLibraryOpen(false)}
        standardTemplates={standardTemplates}
        customTemplates={customTemplates}
        installedPacks={installedPacks}
        readOnly={isViewerRole}
        teamSync={{
          onlineCount: team.onlineCount,
          cloudStatus: team.cloudStatus,
          autoSync: team.syncConfig.autoSync,
          canPush: canRolePushState(team.identity.role),
          canPull: Boolean(
            team.syncConfig.serverUrl.trim() && team.syncConfig.roomId.trim()
          ),
          lastSyncedAt: team.lastSyncedAt,
          lastLibrarySyncedAt,
          cloudError: team.cloudError,
          onPushNow: async () => {
            const pushed = await team.pushNow();
            if (pushed) setLastLibrarySyncedAt(new Date().toISOString());
            return pushed;
          },
          onPullNow: team.pullNow,
        }}
        onInstallPack={handleInstallVendorPack}
        onEditTemplate={(template) => {
          setIsSharedLibraryOpen(false);
          handleEditTemplate(template);
        }}
        onDeleteCustomTemplate={handleDeleteCustomTemplate}
        onRestoreTemplateVersion={handleRestoreTemplateVersion}
        onOpenCustomDevice={() => {
          if (!guardEdit()) return;
          setIsSharedLibraryOpen(false);
          setEditingTemplate(null);
          setIsCustomDeviceModalOpen(true);
        }}
        onOpenVssxImport={() => {
          if (!guardEdit()) return;
          setIsSharedLibraryOpen(false);
          setIsVssxImportModalOpen(true);
        }}
      />

      <VssxImportModal
        isOpen={isVssxImportModalOpen}
        onClose={() => setIsVssxImportModalOpen(false)}
        customTemplates={customTemplates}
        standardTemplates={standardTemplates}
        onImportTemplates={handleImportVssxTemplates}
      />

      <CableScheduleModal
        isOpen={isCableScheduleOpen}
        onClose={() => setIsCableScheduleOpen(false)}
        sheets={sheets}
        activeSheetId={activeSheetId}
        onUpdateCable={handleUpdateCable}
        onOpenWireLabelStudio={() => handleOpenWireLabelStudio()}
      />

      <LocationMapModal
        isOpen={isLocationMapOpen}
        onClose={() => setIsLocationMapOpen(false)}
        sheets={sheets}
        metadata={metadata}
        euroblockMode={euroblockMode}
        onUpdatePhysicalLayout={handleUpdatePhysicalLayout}
        onApplyLengthUpdates={handleApplyEstimatedCableLengths}
      />

      <PreflightRulesModal
        isOpen={isPreflightRulesOpen}
        onClose={() => setIsPreflightRulesOpen(false)}
        issues={preflightIssues}
        disabledRules={metadata.preflight?.disabledRules}
        onDisableRule={handleDisablePreflightRule}
        onEnableRule={handleEnablePreflightRule}
      />

      <CheckpointsModal
        isOpen={isCheckpointsOpen}
        onClose={() => setIsCheckpointsOpen(false)}
        checkpoints={checkpoints}
        currentSheetCount={sheets.length}
        currentDeviceCount={sheets.reduce((sum, s) => sum + s.devices.length, 0)}
        currentCableCount={new Set(sheets.flatMap((s) => s.cables.map((c) => c.id))).size}
        onSaveCheckpoint={(name, note) => {
          if (!guardEdit()) {
            return {
              ok: false,
              error: 'Viewer mode is read-only. Switch to Editor or Owner to save checkpoints.',
            };
          }
          return saveCheckpoint(name, note);
        }}
        onCompareCheckpoint={handleOpenCompareCheckpoint}
        onRestoreCheckpoint={handleRestoreCheckpoint}
        onDeleteCheckpoint={(checkpointId) => {
          if (!guardEdit()) return;
          deleteCheckpoint(checkpointId);
        }}
      />

      <RevisionCompareModal
        isOpen={Boolean(compareCheckpoint)}
        checkpoint={compareCheckpoint}
        currentSnapshot={compareCurrentSnapshot}
        currentActiveSheetId={activeSheetId}
        sheetGeometry={sheetGeometry}
        euroblockMode={euroblockMode}
        canRestore={!isViewerRole}
        onClose={handleCloseCompare}
        onBackToCheckpoints={handleBackToCheckpoints}
        onRestoreCheckpoint={handleRestoreFromCompare}
      />

      <QrFieldLabelsModal
        isOpen={isQrLabelsOpen}
        onClose={() => setIsQrLabelsOpen(false)}
        sheets={sheets}
        metadata={metadata}
        onNavigate={handleOpenFieldQrTarget}
      />

      <DeviceImportModal
        isOpen={isImportDevicesOpen}
        onClose={() => setIsImportDevicesOpen(false)}
        sheets={sheets}
        activeSheetId={activeSheetId}
        safeBounds={sheetGeometry.safeBounds}
        onImportDevices={handleImportDevices}
      />

      <SpecSheetDraftModal
        isOpen={isSpecDraftOpen}
        onClose={closeSpecDraft}
        onSaveTemplate={handleSaveTemplate}
        onEditDraft={(template) => {
          closeSpecDraft();
          handleEditTemplate(template);
        }}
        initialCapture={specCapture}
        initialCaptureError={specCaptureError}
        onOpenBrowserCapture={openBrowserCapture}
      />

      <BrowserCaptureModal
        isOpen={isBrowserCaptureOpen}
        onClose={() => setIsBrowserCaptureOpen(false)}
      />

      <TeamWorkspaceModal
        isOpen={isTeamWorkspaceOpen}
        onClose={() => setIsTeamWorkspaceOpen(false)}
        team={team}
        storageAvailable={workspaceStorage.available}
        storageError={workspaceStorage.error}
        savedProjectsCount={savedProjects.length}
        currentSheetCount={sheets.length}
        currentDeviceCount={sheets.reduce((sum, s) => sum + s.devices.length, 0)}
        currentCableCount={new Set(sheets.flatMap((s) => s.cables.map((c) => c.id))).size}
        lastSavedAt={lastSavedAt}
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
        metadata={metadata}
        onUpdateMetadata={setMetadata}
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
          if (!guardEdit()) return;
          const cloned = cloneTemplateAsNewProject(template);
          applyLoadedProjectPayload(cloned);
        }}
      />

      <PdfExportModal
        isOpen={isPdfModalOpen}
        onClose={() => setIsPdfModalOpen(false)}
        sheets={sheets}
        metadata={metadata}
        onUpdateMetadata={setMetadata}
        euroblockMode={euroblockMode}
        pageConfig={pdfPageConfig}
        onPageConfigChange={handleChangePdfPageConfig}
      />

      <ReviewModal
        isOpen={isReviewOpen}
        onClose={() => setIsReviewOpen(false)}
        sheets={sheets}
        activeSheetId={activeSheetId}
        metadata={metadata}
        canEdit={!isViewerRole}
        canDrawRedline={workspaceMode !== 'commission'}
        selectedDeviceId={selectedDeviceId}
        selectedCableId={selectedCableId}
        onAddComment={handleAddReviewComment}
        onAddReply={handleAddReviewReply}
        onSetAnnotationStatus={handleSetReviewAnnotationStatus}
        onDeleteAnnotation={handleDeleteReviewAnnotation}
        onApproveSignOff={handleApproveReviewSignOff}
        onRevokeSignOff={handleRevokeReviewSignOff}
        onNavigateToTarget={handleNavigateReviewTarget}
        onStartRedline={handleStartRedlineFromReview}
      />

      <CollaborationModal
        isOpen={isCollabOpen}
        onClose={() => setIsCollabOpen(false)}
        sheets={sheets}
        metadata={metadata}
        canEdit={!isViewerRole}
        onUpdateMetadata={setMetadata}
        onImportProject={(importedSheets, importedMeta, options) => {
          setLastImportUndo({
            sheets: JSON.parse(JSON.stringify(sheets)),
            metadata: JSON.parse(JSON.stringify(metadata)),
            activeSheetId,
            summaryText:
              options?.summaryText ||
              `Imported ${importedSheets.length} sheet(s) from "${importedMeta.name}".`,
          });
          setSheets(importedSheets);
          setMetadata(importedMeta);
          const stillHasActiveSheet =
            options?.mode === 'merge' &&
            importedSheets.some((sheet) => sheet.id === activeSheetId);
          setActiveSheetId(stillHasActiveSheet ? activeSheetId : importedSheets[0]?.id || '');
          setSelectedDeviceId(null);
          setSelectedCableId(null);
        }}
        canUndoLastImport={Boolean(lastImportUndo)}
        lastImportSummary={lastImportUndo?.summaryText || null}
        onUndoLastImport={() => {
          if (!lastImportUndo) return;
          setSheets(lastImportUndo.sheets);
          setMetadata(lastImportUndo.metadata);
          setActiveSheetId(lastImportUndo.activeSheetId);
          setSelectedDeviceId(null);
          setSelectedCableId(null);
          setLastImportUndo(null);
        }}
        onResolveAnnotation={(pinId) => {
          if (!guardEdit()) return;
          setSheets((prev) =>
            prev.map((s) => ({
              ...s,
              annotations: s.annotations.map((a) =>
                a.id === pinId ? applyAnnotationStatus(a, 'resolved', reviewAuthor) : a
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

      {/* Fast project-wide navigation (sheets, device tags, and ports) */}
      {isQuickFindOpen && (
        <QuickFindModal
          onClose={() => setIsQuickFindOpen(false)}
          getIndex={getQuickFindIndex}
          activeSheetId={activeSheetId}
          onNavigate={handleNavigateFromQuickFind}
        />
      )}

      {/* Drawing Sheet Management & Editing Modal */}
      <SheetManagerModal
        isOpen={isSheetManagerOpen}
        onClose={() => setIsSheetManagerOpen(false)}
        sheets={sheets}
        activeSheetId={activeSheetId}
        onSelectSheet={setActiveSheetId}
        onUpdateSheets={handleUpdateSheets}
        onAddSheet={handleAddSheet}
        sheetGeometry={sheetGeometry}
        euroblockMode={euroblockMode}
      />

      {/* Printable Wire-Label Studio (AVIXA F501.01 / ANSI/TIA-606-C) */}
      <WireLabelStudioModal
        isOpen={isWireLabelStudioOpen}
        onClose={() => {
          setIsWireLabelStudioOpen(false);
          setWireLabelFocusCableId(null);
        }}
        sheets={sheets}
        activeSheetId={activeSheetId}
        metadata={metadata}
        initialFocusCableId={wireLabelFocusCableId}
      />

      {/* As-Built Commissioning Sign-Off Report PDF Modal */}
      <AsBuiltReportModal
        isOpen={isAsBuiltReportOpen}
        onClose={() => setIsAsBuiltReportOpen(false)}
        sheets={sheets}
        metadata={metadata}
        onUpdateMetadata={setMetadata}
      />

      {/* Field Test Plan & Punch List Modal */}
      <FieldTestPlanModal
        isOpen={isFieldTestPlanOpen}
        onClose={() => setIsFieldTestPlanOpen(false)}
        sheets={sheets}
        activeSheetId={activeSheetId}
        metadata={metadata}
        canEdit={!isViewerRole}
        author={reviewAuthor}
        selectedDeviceId={selectedDeviceId}
        selectedCableId={selectedCableId}
        onChangePlan={handleUpdateFieldTestPlan}
        onNavigateToTarget={handleNavigateFieldTarget}
      />

      {/* Commissioning Spreadsheet Import Modal */}
      <CommissioningImportModal
        isOpen={isCommissioningImportOpen}
        onClose={() => setIsCommissioningImportOpen(false)}
        sheets={sheets}
        metadata={metadata}
        onApply={handleApplyCommissioningImport}
      />

      {/* Connector Termination Standards Library (C-01 / C-02 Details 101–132) */}
      <TerminationLibraryModal
        isOpen={isTerminationLibraryOpen}
        onClose={() => {
          setIsTerminationLibraryOpen(false);
          setTerminationInitialDetailId(undefined);
          setTerminationContextCable(null);
        }}
        sheets={sheets}
        initialDetailId={terminationInitialDetailId}
        contextCable={terminationContextCable}
        onAssignDetailToCableEnd={handleAssignCableTerminationDetail}
      />

      {/* Start a New Project Modal */}
      <NewProjectModal
        isOpen={isNewProjectModalOpen}
        onClose={() => setIsNewProjectModalOpen(false)}
        currentMetadata={metadata}
        hasUnsavedChanges={hasUnsavedChanges}
        onCreateProject={handleCreateNewProject}
      />

      {/* Open Saved Project / .schemav.json File Modal */}
      <OpenProjectModal
        isOpen={isOpenProjectModalOpen}
        onClose={() => setIsOpenProjectModalOpen(false)}
        savedProjects={savedProjects}
        currentMetadata={metadata}
        hasUnsavedChanges={hasUnsavedChanges}
        onOpenSavedProject={handleOpenSavedProject}
        onOpenFromFile={handleOpenProjectFromFile}
        onSaveCurrentProject={handleSaveCurrentProject}
        onDuplicateSavedProject={handleDuplicateSavedProject}
        onDeleteSavedProject={handleDeleteSavedProject}
        onRequestNewProject={() => setIsNewProjectModalOpen(true)}
      />

      {/* Save Project As / Download .schemav.json File Modal */}
      <SaveProjectAsModal
        isOpen={isSaveAsModalOpen}
        onClose={() => setIsSaveAsModalOpen(false)}
        metadata={metadata}
        sheets={sheets}
        activeSheetId={activeSheetId}
        onSaveAsCopy={handleSaveProjectAsCopy}
      />

      {/* Place Multiple Speakers Modal */}
      <PlaceMultipleSpeakersModal
        isOpen={Boolean(bulkSpeakerTemplate)}
        template={bulkSpeakerTemplate}
        onClose={() => setBulkSpeakerTemplate(null)}
        existingDevices={currentSheet?.devices || []}
        existingCables={currentSheet?.cables || []}
        locationGroups={currentSheet?.locationGroups || []}
        showLocationZones={showLocationZones}
        viewportAnchor={{
          x: Math.max(50, Math.round((-pan.x + 300) / zoom / 20) * 20),
          y: Math.max(50, Math.round((-pan.y + 200) / zoom / 20) * 20),
        }}
        activeColorStandard={activeColorStandard}
        routingStyle={routingStyle === 'wireless' ? 'orthogonal' : routingStyle}
        euroblockMode={euroblockMode}
        onConfirmPlacement={handlePlaceMultipleSpeakers}
      />

      {/* Close PC Application / Unsaved Changes Guard Modal */}
      <CloseAppModal
        isOpen={isCloseAppModalOpen}
        onCancel={() => setIsCloseAppModalOpen(false)}
        projectName={metadata.name}
        hasUnsavedChanges={hasUnsavedChanges}
        isElectron={isElectron}
        onSaveAndClose={() => {
          handleSaveCurrentProject();
          const result = requestCloseWindow();
          if (result === 'electron') {
            setIsCloseAppModalOpen(false);
          }
        }}
        onCloseWithoutSaving={() => {
          const result = requestCloseWindow();
          if (result === 'electron') {
            setIsCloseAppModalOpen(false);
          } else {
            setIsCloseAppModalOpen(false);
          }
        }}
      />
    </div>
  );
}
