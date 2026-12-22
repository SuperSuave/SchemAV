import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  BadgeCheck,
  Boxes,
  CheckCircle2,
  Cloud,
  CloudOff,
  Copy,
  Edit2,
  History,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Users,
  Wifi,
} from 'lucide-react';
import { Button, Card, Chip, SearchField, Tabs } from '@heroui/react';
import {
  DeviceTemplate,
  InstalledVendorPack,
  VerifiedVendorPack,
} from '../types/cad';
import { VERIFIED_VENDOR_PACKS } from '../data/vendorPacks';
import {
  formatLibraryDateTime,
  getPackInstallStatus,
  getTemplateVersion,
  listTemplateVersions,
  scanTemplateDuplicates,
  TemplateDuplicateReason,
  TemplateLibrarySource,
} from '../utils/deviceLibrary';
import { AppModal } from './ui/HeroHelpers';

export interface SharedLibraryTeamSync {
  onlineCount: number;
  cloudStatus: 'offline' | 'connecting' | 'connected' | 'error';
  autoSync: boolean;
  canPush: boolean;
  canPull: boolean;
  lastSyncedAt: string | null;
  lastLibrarySyncedAt: string | null;
  cloudError: string | null;
  onPushNow: () => Promise<boolean>;
  onPullNow: () => Promise<boolean>;
}

interface SharedLibraryModalProps {
  isOpen: boolean;
  onClose: () => void;
  standardTemplates: DeviceTemplate[];
  customTemplates: DeviceTemplate[];
  installedPacks: InstalledVendorPack[];
  readOnly?: boolean;
  teamSync: SharedLibraryTeamSync;
  packs?: VerifiedVendorPack[];
  onInstallPack: (pack: VerifiedVendorPack) => void;
  onEditTemplate: (template: DeviceTemplate) => void;
  onDeleteCustomTemplate: (templateId: string) => void;
  onRestoreTemplateVersion: (
    templateId: string,
    source: TemplateLibrarySource,
    version: number
  ) => void;
  onOpenCustomDevice: () => void;
  onOpenVssxImport?: () => void;
}

type LibraryTab = 'packs' | 'templates' | 'duplicates' | 'team';
type TemplateFilter = 'all' | 'custom' | 'standard' | 'verified';

const CATEGORY_LABELS: Record<string, string> = {
  'video-source': 'Video Source',
  'video-switch': 'Switching',
  display: 'Display',
  'audio-source': 'Audio Source',
  dsp: 'DSP',
  amplifier: 'Amplifier',
  speaker: 'Speaker',
  network: 'Network',
  control: 'Control',
  conferencing: 'Conferencing',
  power: 'Power',
};

const DUPLICATE_REASON_LABELS: Record<TemplateDuplicateReason, string> = {
  'part-number': 'Same part number',
  'model-name': 'Same model name',
  'product-name': 'Same product name',
};

interface TemplateRow {
  template: DeviceTemplate;
  source: TemplateLibrarySource;
}

const SourceChip: React.FC<{ source: TemplateLibrarySource }> = ({ source }) => (
  <Chip
    size="sm"
    variant="soft"
    className={`h-5 px-1.5 text-[10px] font-medium ${
      source === 'custom' ? 'text-sky-300' : 'text-slate-300'
    }`}
  >
    {source === 'custom' ? 'Custom' : 'Gear'}
  </Chip>
);

export const SharedLibraryModal: React.FC<SharedLibraryModalProps> = ({
  isOpen,
  onClose,
  standardTemplates,
  customTemplates,
  installedPacks,
  readOnly = false,
  teamSync,
  packs = VERIFIED_VENDOR_PACKS,
  onInstallPack,
  onEditTemplate,
  onDeleteCustomTemplate,
  onRestoreTemplateVersion,
  onOpenCustomDevice,
  onOpenVssxImport,
}) => {
  const [activeTab, setActiveTab] = useState<LibraryTab>('packs');
  const [packQuery, setPackQuery] = useState('');
  const [templateQuery, setTemplateQuery] = useState('');
  const [templateFilter, setTemplateFilter] = useState<TemplateFilter>('all');
  const [expandedHistoryKey, setExpandedHistoryKey] = useState<string | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [syncBusy, setSyncBusy] = useState<'push' | 'pull' | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setSyncMessage(null);
      setSyncBusy(null);
    }
  }, [isOpen]);

  useEffect(() => {
    setSyncMessage(null);
  }, [activeTab]);

  const duplicateGroups = useMemo(
    () => scanTemplateDuplicates(standardTemplates, customTemplates),
    [standardTemplates, customTemplates]
  );

  const duplicateKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const group of duplicateGroups) {
      for (const item of group.items) {
        keys.add(`${item.source}:${item.template.id}`);
      }
    }
    return keys;
  }, [duplicateGroups]);

  const verifiedCount = useMemo(
    () => standardTemplates.filter((template) => template.verified).length,
    [standardTemplates]
  );

  const packTemplateMap = useMemo(() => {
    const map = new Map<string, VerifiedVendorPack>();
    for (const pack of packs) {
      for (const template of pack.templates) {
        map.set(`${pack.id}|${template.id}`, pack);
      }
    }
    return map;
  }, [packs]);

  const templateRows = useMemo<TemplateRow[]>(() => {
    const rows: TemplateRow[] = [
      ...customTemplates.map((template) => ({ template, source: 'custom' as const })),
      ...standardTemplates.map((template) => ({ template, source: 'standard' as const })),
    ];
    const q = templateQuery.trim().toLowerCase();
    return rows
      .filter((row) => {
        if (templateFilter === 'custom' && row.source !== 'custom') return false;
        if (templateFilter === 'standard' && row.source !== 'standard') return false;
        if (templateFilter === 'verified' && !row.template.verified) return false;
        if (!q) return true;
        const t = row.template;
        return (
          t.model.toLowerCase().includes(q) ||
          (t.productName || '').toLowerCase().includes(q) ||
          (t.modelNumber || '').toLowerCase().includes(q) ||
          t.manufacturer.toLowerCase().includes(q) ||
          (t.notes || '').toLowerCase().includes(q) ||
          (t.vendorPackId || '').toLowerCase().includes(q) ||
          (t.templateUpdatedBy || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.source !== b.source) return a.source === 'custom' ? -1 : 1;
        return (a.template.productName || a.template.model).localeCompare(
          b.template.productName || b.template.model
        );
      });
  }, [customTemplates, standardTemplates, templateQuery, templateFilter]);

  const filteredPacks = useMemo(() => {
    const q = packQuery.trim().toLowerCase();
    if (!q) return packs;
    return packs.filter(
      (pack) =>
        pack.name.toLowerCase().includes(q) ||
        pack.vendor.toLowerCase().includes(q) ||
        pack.version.toLowerCase().includes(q) ||
        pack.templates.some(
          (template) =>
            template.model.toLowerCase().includes(q) ||
            (template.productName || '').toLowerCase().includes(q) ||
            (template.modelNumber || '').toLowerCase().includes(q)
        )
    );
  }, [packs, packQuery]);

  const isPackFullyVerified = (pack: VerifiedVendorPack): boolean => {
    if (pack.templates.length === 0) return false;
    return pack.templates.every((packTemplate) => {
      const installed = standardTemplates.find((template) => template.id === packTemplate.id);
      return Boolean(
        installed?.verified &&
          installed.vendorPackId === pack.id &&
          installed.vendorPackVersion === pack.version
      );
    });
  };

  const handlePush = async () => {
    if (readOnly || !teamSync.canPush) return;
    setSyncBusy('push');
    setSyncMessage(null);
    try {
      const pushed = await teamSync.onPushNow();
      if (!pushed) {
        setSyncMessage('No push was sent. Check your team role and sync settings.');
      } else if (teamSync.cloudStatus === 'connected') {
        setSyncMessage('Shared device library sent to the team relay and open tabs.');
      } else {
        setSyncMessage(
          'Shared device library sent to open tabs on this device. Connect a relay in Team Workspace to reach other devices.'
        );
      }
    } catch (error) {
      setSyncMessage(
        `Could not push the library: ${error instanceof Error ? error.message : 'unknown error'}`
      );
    } finally {
      setSyncBusy(null);
    }
  };

  const handlePull = async () => {
    if (!teamSync.canPull) return;
    setSyncBusy('pull');
    setSyncMessage(null);
    try {
      const pulled = await teamSync.onPullNow();
      setSyncMessage(
        pulled
          ? 'Checked the team relay. Library changes appear here automatically.'
          : 'Pull failed. Check the relay connection in Team Workspace and try again.'
      );
    } catch (error) {
      setSyncMessage(
        `Pull failed: ${error instanceof Error ? error.message : 'unknown error'}`
      );
    } finally {
      setSyncBusy(null);
    }
  };

  const cloudStatusLabel: Record<SharedLibraryTeamSync['cloudStatus'], string> = {
    offline: 'Local tabs only',
    connecting: 'Connecting to relay...',
    connected: 'Relay connected',
    error: 'Relay error',
  };

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title="Shared Device Library"
      subtitle="Verified vendor packs, duplicate detection, template versions, and team library sync"
      icon={<ShieldCheck className="w-4 h-4" />}
      maxWidthClass="max-w-5xl"
      bodyClassName="p-0"
      footer={
        <>
          <span className="text-[11px] text-muted">
            {customTemplates.length} custom · {verifiedCount} verified ·{' '}
            {duplicateGroups.length} duplicate {duplicateGroups.length === 1 ? 'group' : 'groups'}
          </span>
          <Button size="sm" variant="secondary" onPress={onClose}>
            Close
          </Button>
        </>
      }
    >
      <div className="px-5 pt-4 pb-3 border-b border-separator bg-surface-secondary/25 space-y-3">
        {readOnly && (
          <div className="flex items-center gap-2 text-[11px] text-amber-300 px-3 py-2 rounded-lg border border-amber-500/25 bg-amber-500/10">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>
              Viewer mode is read-only. You can view packs, versions, and duplicates, and receive
              team library updates, but you cannot change the library.
            </span>
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="rounded-lg border border-border bg-background/70 px-3 py-2">
            <div className="text-[10px] uppercase tracking-wider text-muted">Custom templates</div>
            <div className="text-base font-semibold text-foreground tabular-nums">
              {customTemplates.length}
            </div>
          </div>
          <div className="rounded-lg border border-border bg-background/70 px-3 py-2">
            <div className="text-[10px] uppercase tracking-wider text-muted">Verified templates</div>
            <div className="text-base font-semibold text-emerald-300 tabular-nums flex items-center gap-1">
              <ShieldCheck className="w-4 h-4" />
              {verifiedCount}
            </div>
          </div>
          <div className="rounded-lg border border-border bg-background/70 px-3 py-2">
            <div className="text-[10px] uppercase tracking-wider text-muted">Packs installed</div>
            <div className="text-base font-semibold text-sky-300 tabular-nums">
              {installedPacks.length}
              <span className="text-[11px] font-normal text-muted"> / {packs.length}</span>
            </div>
          </div>
          <div className="rounded-lg border border-border bg-background/70 px-3 py-2">
            <div className="text-[10px] uppercase tracking-wider text-muted">Duplicate groups</div>
            <div
              className={`text-base font-semibold tabular-nums ${
                duplicateGroups.length > 0 ? 'text-amber-300' : 'text-emerald-300'
              }`}
            >
              {duplicateGroups.length}
            </div>
          </div>
        </div>

        <Tabs
          selectedKey={activeTab}
          onSelectionChange={(key) => setActiveTab(String(key) as LibraryTab)}
          variant="primary"
          className="w-full"
        >
          <Tabs.ListContainer>
            <Tabs.List
              aria-label="Shared device library sections"
              className="w-full grid grid-cols-4 bg-background p-0.5 rounded-lg border border-border"
            >
              <Tabs.Tab
                id="packs"
                className="text-[11px] font-medium py-1.5 px-1.5 rounded-md text-muted data-[selected=true]:text-sky-300 whitespace-nowrap"
              >
                Vendor Packs ({packs.length})
                <Tabs.Indicator className="bg-surface-tertiary rounded-md" />
              </Tabs.Tab>
              <Tabs.Tab
                id="templates"
                className="text-[11px] font-medium py-1.5 px-1.5 rounded-md text-muted data-[selected=true]:text-sky-300 whitespace-nowrap"
              >
                Templates ({standardTemplates.length + customTemplates.length})
                <Tabs.Indicator className="bg-surface-tertiary rounded-md" />
              </Tabs.Tab>
              <Tabs.Tab
                id="duplicates"
                className="text-[11px] font-medium py-1.5 px-1.5 rounded-md text-muted data-[selected=true]:text-sky-300 whitespace-nowrap"
              >
                Duplicates ({duplicateGroups.length})
                <Tabs.Indicator className="bg-surface-tertiary rounded-md" />
              </Tabs.Tab>
              <Tabs.Tab
                id="team"
                className="text-[11px] font-medium py-1.5 px-1.5 rounded-md text-muted data-[selected=true]:text-sky-300 whitespace-nowrap"
              >
                Team Sync
                <Tabs.Indicator className="bg-surface-tertiary rounded-md" />
              </Tabs.Tab>
            </Tabs.List>
          </Tabs.ListContainer>
        </Tabs>
      </div>

      <div className="p-5 space-y-4">
        {activeTab === 'packs' && (
          <>
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                  <BadgeCheck className="w-4 h-4 text-emerald-400" />
                  Verified vendor packs
                </h3>
                <p className="text-[11px] text-muted mt-0.5 leading-relaxed">
                  Installing a pack marks its templates verified, stores the pack version, and adds
                  a version entry when template content changes. Editing a verified template clears
                  its verified mark until you restore the pack.
                </p>
              </div>
              <div className="w-full sm:w-64 shrink-0">
                <SearchField
                  aria-label="Search vendor packs"
                  value={packQuery}
                  onChange={setPackQuery}
                  fullWidth
                >
                  <SearchField.Group className="h-8 bg-field-background border border-field-border rounded-lg px-2 gap-1.5">
                    <SearchField.SearchIcon className="w-3.5 h-3.5 text-muted shrink-0" />
                    <SearchField.Input
                      placeholder="Search vendor, model, part..."
                      className="text-xs bg-transparent text-foreground placeholder:text-field-placeholder"
                    />
                    <SearchField.ClearButton className="w-4 h-4" />
                  </SearchField.Group>
                </SearchField>
              </div>
            </div>

            {filteredPacks.length === 0 ? (
              <Card variant="secondary" className="border border-border/60 bg-background/70">
                <Card.Content className="p-6 text-center text-xs text-muted">
                  No vendor packs match your search.
                </Card.Content>
              </Card>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {filteredPacks.map((pack) => {
                  const status = getPackInstallStatus(pack, installedPacks);
                  const record = installedPacks.find((entry) => entry.packId === pack.id);
                  const fullyVerified = isPackFullyVerified(pack);
                  return (
                    <Card
                      key={pack.id}
                      variant="secondary"
                      className="bg-background/80 border border-border rounded-xl p-0 shadow-none"
                    >
                      <Card.Content className="p-4 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <h4 className="text-sm font-semibold text-foreground">
                                {pack.name}
                              </h4>
                            </div>
                            <div className="text-[11px] text-muted mt-0.5">
                              {pack.vendor} · {pack.templates.length}{' '}
                              {pack.templates.length === 1 ? 'template' : 'templates'}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <Chip
                              size="sm"
                              variant="soft"
                              className="h-5 px-1.5 text-[10px] text-emerald-300 gap-0.5"
                            >
                              <ShieldCheck className="w-2.5 h-2.5" />
                              Verified
                            </Chip>
                            <Chip
                              size="sm"
                              variant="soft"
                              className="h-5 px-1.5 text-[10px] font-mono text-sky-300"
                            >
                              v{pack.version}
                            </Chip>
                          </div>
                        </div>

                        <p className="text-[11px] text-muted leading-relaxed">
                          {pack.verificationNote}{' '}
                          <span className="text-muted/80">
                            Reviewed {pack.verifiedAt} by {pack.verifiedBy}.
                          </span>
                        </p>

                        <div className="rounded-lg border border-border/70 bg-surface/40 divide-y divide-separator/60">
                          {pack.templates.slice(0, 4).map((template) => (
                            <div
                              key={template.id}
                              className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]"
                            >
                              <span className="truncate text-foreground/90">
                                {template.productName || template.model}
                              </span>
                              <span className="font-mono text-[10px] text-muted shrink-0">
                                {CATEGORY_LABELS[template.category] || template.category}
                                {template.rackUnits ? ` · ${template.rackUnits}RU` : ''}
                              </span>
                            </div>
                          ))}
                          {pack.templates.length > 4 && (
                            <div className="px-2.5 py-1.5 text-[10px] text-muted">
                              +{pack.templates.length - 4} more{' '}
                              {pack.templates.length - 4 === 1 ? 'template' : 'templates'}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-separator">
                          <div className="text-[10px] text-muted min-w-0">
                            {status === 'not-installed' && 'Not installed yet'}
                            {status === 'installed' && record && (
                              <>Installed {formatLibraryDateTime(record.installedAt)}</>
                            )}
                            {status === 'update-available' && record && (
                              <span className="text-amber-300">
                                Installed v{record.version} · update available
                              </span>
                            )}
                          </div>
                          {fullyVerified ? (
                            <Chip
                              size="sm"
                              variant="soft"
                              className="h-6 px-2 text-[10px] text-emerald-300 gap-1 shrink-0"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              {status === 'installed' ? 'Installed & verified' : 'Verified copies active'}
                            </Chip>
                          ) : (
                            <Button
                              size="sm"
                              variant={status === 'update-available' ? 'primary' : 'secondary'}
                              onPress={() => onInstallPack(pack)}
                              isDisabled={readOnly}
                              className="h-7 px-2.5 text-[11px] font-medium gap-1 shrink-0"
                            >
                              {status === 'not-installed' ? (
                                <>
                                  <ArrowDownToLine className="w-3 h-3" />
                                  Install pack
                                </>
                              ) : status === 'update-available' ? (
                                <>
                                  <RefreshCw className="w-3 h-3" />
                                  Update to v{pack.version}
                                </>
                              ) : (
                                <>
                                  <RotateCcw className="w-3 h-3" />
                                  Restore verified pack
                                </>
                              )}
                            </Button>
                          )}
                        </div>
                      </Card.Content>
                    </Card>
                  );
                })}
              </div>
            )}
          </>
        )}

        {activeTab === 'templates' && (
          <>
            <div className="flex flex-col lg:flex-row lg:items-center gap-3 justify-between">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                  <History className="w-4 h-4 text-sky-400" />
                  Templates & version history
                </h3>
                <p className="text-[11px] text-muted mt-0.5">
                  Each save or pack update creates a new version. Restore an older version to save
                  it as a new copy, so you can always go back again.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <div className="w-52">
                  <SearchField
                    aria-label="Search templates and versions"
                    value={templateQuery}
                    onChange={setTemplateQuery}
                    fullWidth
                  >
                    <SearchField.Group className="h-8 bg-field-background border border-field-border rounded-lg px-2 gap-1.5">
                      <SearchField.SearchIcon className="w-3.5 h-3.5 text-muted shrink-0" />
                      <SearchField.Input
                        placeholder="Search templates..."
                        className="text-xs bg-transparent text-foreground placeholder:text-field-placeholder"
                      />
                      <SearchField.ClearButton className="w-4 h-4" />
                    </SearchField.Group>
                  </SearchField>
                </div>
                {!readOnly && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={onOpenCustomDevice}
                    className="h-8 px-2.5 text-[11px] gap-1 shrink-0"
                  >
                    <Boxes className="w-3.5 h-3.5" />
                    New custom
                  </Button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  ['all', `All (${standardTemplates.length + customTemplates.length})`],
                  ['custom', `Custom (${customTemplates.length})`],
                  ['standard', `Gear (${standardTemplates.length})`],
                  ['verified', `Verified (${verifiedCount})`],
                ] as [TemplateFilter, string][]
              ).map(([filterId, label]) => (
                <Button
                  key={filterId}
                  size="sm"
                  variant={templateFilter === filterId ? 'secondary' : 'ghost'}
                  onPress={() => setTemplateFilter(filterId)}
                  aria-label={`Show ${label} templates`}
                  className={`h-6 px-2 text-[10px] rounded-md ${
                    templateFilter === filterId
                      ? 'bg-accent/20 text-sky-300 border border-accent/35 font-medium'
                      : 'text-muted hover:text-foreground'
                  }`}
                >
                  {label}
                </Button>
              ))}
              <span className="ml-auto text-[10px] text-muted tabular-nums">
                {templateRows.length} shown
              </span>
            </div>

            {templateRows.length === 0 ? (
              <Card variant="secondary" className="border border-border/60 bg-background/70">
                <Card.Content className="p-6 text-center text-xs text-muted space-y-2">
                  <p>
                    {customTemplates.length === 0 && templateFilter === 'custom'
                      ? 'No custom templates saved yet.'
                      : 'No templates match your search or filter.'}
                  </p>
                  {!readOnly && (
                    <div className="flex items-center justify-center gap-2 pt-1">
                      {onOpenVssxImport && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onPress={onOpenVssxImport}
                          className="h-7 text-[11px]"
                        >
                          Import Visio stencil
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="secondary"
                        onPress={onOpenCustomDevice}
                        className="h-7 text-[11px]"
                      >
                        Create custom device
                      </Button>
                    </div>
                  )}
                </Card.Content>
              </Card>
            ) : (
              <div className="space-y-2">
                {templateRows.map(({ template, source }) => {
                  const key = `${source}:${template.id}`;
                  const versions = listTemplateVersions(template);
                  const isHistoryOpen = expandedHistoryKey === key;
                  const isDuplicate = duplicateKeys.has(key);
                  const packInfo = template.vendorPackId
                    ? packTemplateMap.get(`${template.vendorPackId}|${template.id}`)
                    : undefined;
                  return (
                    <div
                      key={key}
                      className="rounded-lg border border-border bg-background/80 overflow-hidden"
                    >
                      <div className="flex items-start justify-between gap-3 p-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-semibold text-foreground truncate">
                              {template.productName || template.model}
                            </span>
                            <SourceChip source={source} />
                            {template.verified && (
                              <Chip
                                size="sm"
                                variant="soft"
                                className="h-5 px-1.5 text-[10px] text-emerald-300 gap-0.5"
                              >
                                <ShieldCheck className="w-2.5 h-2.5" />
                                Verified
                              </Chip>
                            )}
                            {template.vendorPackVersion && (
                              <Chip
                                size="sm"
                                variant="soft"
                                className="h-5 px-1.5 text-[10px] font-mono text-emerald-300/90"
                              >
                                pack v{template.vendorPackVersion}
                              </Chip>
                            )}
                            {isDuplicate && (
                              <Chip
                                size="sm"
                                variant="soft"
                                className="h-5 px-1.5 text-[10px] text-amber-300 gap-0.5"
                              >
                                <AlertTriangle className="w-2.5 h-2.5" />
                                Duplicate
                              </Chip>
                            )}
                            <Chip
                              size="sm"
                              variant="soft"
                              className="h-5 px-1.5 text-[10px] font-mono text-sky-300"
                            >
                              v{getTemplateVersion(template)}
                            </Chip>
                          </div>
                          <div className="flex items-center gap-2 flex-wrap text-[11px] text-muted mt-1">
                            <span>{template.manufacturer}</span>
                            {template.modelNumber && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono text-foreground/80">
                                  {template.modelNumber}
                                </span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span>
                              {template.inputs.length} In / {template.outputs.length} Out
                            </span>
                            {template.templateUpdatedAt && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>
                                  Updated {formatLibraryDateTime(template.templateUpdatedAt)}
                                  {template.templateUpdatedBy
                                    ? ` by ${template.templateUpdatedBy}`
                                    : ''}
                                </span>
                              </>
                            )}
                          </div>
                          {template.templateVersionNote && (
                            <div className="text-[10px] text-sky-300/90 mt-1">
                              {template.templateVersionNote}
                            </div>
                          )}
                          {packInfo && template.verified && (
                            <div className="text-[10px] text-emerald-300/80 mt-1">
                              {packInfo.name} · {packInfo.vendor} · checked{' '}
                              {packInfo.verifiedAt}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <Button
                            size="sm"
                            variant="ghost"
                            onPress={() =>
                              setExpandedHistoryKey(isHistoryOpen ? null : key)
                            }
                            aria-label={`Show versions for ${template.productName || template.model}`}
                            aria-expanded={isHistoryOpen}
                            className="h-6 px-2 text-[10px] gap-1 text-muted hover:text-sky-300"
                          >
                            <History className="w-3 h-3" />
                            Versions ({versions.length})
                          </Button>
                          {!readOnly && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onPress={() => onEditTemplate(template)}
                              aria-label={`Edit ${template.productName || template.model}`}
                              className="h-6 px-2 text-[10px] gap-1 text-muted hover:text-sky-300"
                            >
                              <Edit2 className="w-3 h-3" />
                              Edit
                            </Button>
                          )}
                          {source === 'custom' && !readOnly && (
                            <Button
                              isIconOnly
                              size="sm"
                              variant="ghost"
                              onPress={() => onDeleteCustomTemplate(template.id)}
                              aria-label={`Delete ${template.productName || template.model}`}
                              className="h-6 w-6 min-w-6 text-muted hover:text-rose-400"
                            >
                              <Trash2 className="w-3 h-3" />
                            </Button>
                          )}
                        </div>
                      </div>

                      {isHistoryOpen && (
                        <div className="border-t border-separator bg-surface-secondary/30 px-3 py-2.5 space-y-1.5">
                          <div className="text-[10px] uppercase tracking-wider text-muted">
                            Version history
                          </div>
                          {versions.map((versionEntry) => (
                            <div
                              key={versionEntry.version}
                              className="flex items-center justify-between gap-3 text-[11px] rounded-md bg-background/60 border border-border/60 px-2.5 py-1.5"
                            >
                              <div className="flex items-center gap-2 min-w-0 flex-wrap">
                                <Chip
                                  size="sm"
                                  variant="soft"
                                  className={`h-5 px-1.5 text-[10px] font-mono ${
                                    versionEntry.isCurrent ? 'text-sky-300' : 'text-muted'
                                  }`}
                                >
                                  v{versionEntry.version}
                                </Chip>
                                {versionEntry.isCurrent && (
                                  <span className="text-[10px] text-emerald-300">Current</span>
                                )}
                                {versionEntry.verified && (
                                  <ShieldCheck
                                    className="w-3 h-3 text-emerald-400 shrink-0"
                                    aria-label="Verified version"
                                  />
                                )}
                                <span className="text-muted">
                                  {formatLibraryDateTime(versionEntry.savedAt)}
                                  {versionEntry.savedBy ? ` · ${versionEntry.savedBy}` : ''}
                                </span>
                                {versionEntry.note && (
                                  <span className="text-foreground/80 truncate">
                                    {versionEntry.note}
                                  </span>
                                )}
                              </div>
                              {!versionEntry.isCurrent && !readOnly && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onPress={() =>
                                    onRestoreTemplateVersion(
                                      template.id,
                                      source,
                                      versionEntry.version
                                    )
                                  }
                                  aria-label={`Restore ${template.productName || template.model} version ${versionEntry.version}`}
                                  className="h-6 px-2 text-[10px] gap-1 shrink-0"
                                >
                                  <RotateCcw className="w-2.5 h-2.5" />
                                  Restore v{versionEntry.version}
                                </Button>
                              )}
                            </div>
                          ))}
                          <p className="text-[10px] text-muted pt-0.5">
                            Restoring a version saves it as a new version and keeps the full
                            history.
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {activeTab === 'duplicates' && (
          <>
            <div>
              <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                <Copy className="w-4 h-4 text-amber-400" />
                Duplicate detection
              </h3>
              <p className="text-[11px] text-muted mt-0.5 leading-relaxed">
                Scans the gear and custom libraries for copies that share a manufacturer and the
                same part number, model name, or product name. Built-in gear copies stay in place;
                remove custom copies you do not need.
              </p>
            </div>

            {duplicateGroups.length === 0 ? (
              <Card variant="secondary" className="border border-emerald-500/25 bg-emerald-500/5">
                <Card.Content className="p-6 text-center space-y-1.5">
                  <CheckCircle2 className="w-6 h-6 text-emerald-400 mx-auto" />
                  <div className="text-xs font-medium text-emerald-300">
                    No duplicate templates found
                  </div>
                  <p className="text-[11px] text-muted">
                    Every template in the gear and custom libraries has a unique identity.
                  </p>
                </Card.Content>
              </Card>
            ) : (
              <div className="space-y-3">
                {duplicateGroups.map((group) => (
                  <Card
                    key={group.id}
                    variant="secondary"
                    className="border border-amber-500/25 bg-background/80 shadow-none"
                  >
                    <Card.Content className="p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 min-w-0">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          <span className="text-xs font-semibold text-foreground truncate">
                            {group.label}
                          </span>
                          <Chip
                            size="sm"
                            variant="soft"
                            className="h-5 px-1.5 text-[10px] text-amber-300"
                          >
                            {DUPLICATE_REASON_LABELS[group.reason]}
                          </Chip>
                        </div>
                        <span className="text-[10px] text-muted">
                          {group.items.length} copies
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        {group.items.map((item) => {
                          const itemKey = `${item.source}:${item.template.id}`;
                          return (
                            <div
                              key={itemKey}
                              className="flex items-center justify-between gap-3 rounded-md border border-border/70 bg-surface/40 px-2.5 py-2"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-[11px] font-medium text-foreground truncate">
                                    {item.template.productName || item.template.model}
                                  </span>
                                  <SourceChip source={item.source} />
                                  {item.template.verified && (
                                    <ShieldCheck
                                      className="w-3 h-3 text-emerald-400 shrink-0"
                                      aria-label="Verified"
                                    />
                                  )}
                                  <span className="text-[10px] font-mono text-muted">
                                    v{getTemplateVersion(item.template)}
                                  </span>
                                </div>
                                <div className="text-[10px] text-muted mt-0.5 truncate">
                                  {item.template.manufacturer} ·{' '}
                                  {item.template.modelNumber || item.template.model}
                                  {item.template.templateUpdatedAt
                                    ? ` · updated ${formatLibraryDateTime(item.template.templateUpdatedAt)}`
                                    : ''}
                                </div>
                              </div>
                              {item.source === 'custom' && !readOnly ? (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onPress={() => onDeleteCustomTemplate(item.template.id)}
                                  aria-label={`Remove duplicate ${item.template.productName || item.template.model}`}
                                  className="h-6 px-2 text-[10px] gap-1 text-rose-300 hover:text-rose-200 shrink-0"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  Remove copy
                                </Button>
                              ) : (
                                <span className="text-[10px] text-muted shrink-0">
                                  {item.source === 'standard' ? 'Built-in copy kept' : 'Read-only'}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </Card.Content>
                  </Card>
                ))}
              </div>
            )}
          </>
        )}

        {activeTab === 'team' && (
          <>
            <div>
              <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                <Users className="w-4 h-4 text-sky-400" />
                Team library sync
              </h3>
              <p className="text-[11px] text-muted mt-0.5 leading-relaxed">
                Your gear and custom templates, template versions, and installed verified packs
                travel with Team Workspace. Use these controls to push or pull on demand after a
                teammate changes the shared library.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              <div className="rounded-lg border border-border bg-background/70 px-3 py-2.5">
                <div className="text-[10px] uppercase tracking-wider text-muted flex items-center gap-1">
                  {teamSync.cloudStatus === 'connected' ? (
                    <Cloud className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <CloudOff className="w-3 h-3 text-muted" />
                  )}
                  Sync channel
                </div>
                <div className="text-xs font-medium text-foreground mt-1">
                  {cloudStatusLabel[teamSync.cloudStatus]}
                </div>
              </div>
              <div className="rounded-lg border border-border bg-background/70 px-3 py-2.5">
                <div className="text-[10px] uppercase tracking-wider text-muted flex items-center gap-1">
                  <Wifi className="w-3 h-3 text-sky-400" />
                  Teammates online
                </div>
                <div className="text-xs font-medium text-foreground mt-1 tabular-nums">
                  {teamSync.onlineCount} online
                </div>
              </div>
              <div className="rounded-lg border border-border bg-background/70 px-3 py-2.5">
                <div className="text-[10px] uppercase tracking-wider text-muted">
                  Auto-sync
                </div>
                <div
                  className={`text-xs font-medium mt-1 ${
                    teamSync.autoSync ? 'text-emerald-300' : 'text-amber-300'
                  }`}
                >
                  {teamSync.autoSync ? 'On' : 'Off'}
                </div>
              </div>
              <div className="rounded-lg border border-border bg-background/70 px-3 py-2.5">
                <div className="text-[10px] uppercase tracking-wider text-muted">
                  Last library sync
                </div>
                <div className="text-xs font-medium text-foreground mt-1">
                  {formatLibraryDateTime(teamSync.lastLibrarySyncedAt || undefined)}
                </div>
              </div>
            </div>

            {teamSync.cloudError && (
              <div className="flex items-start gap-2 text-[11px] text-amber-300 px-3 py-2 rounded-lg border border-amber-500/25 bg-amber-500/10">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{teamSync.cloudError}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="primary"
                onPress={() => void handlePush()}
                isDisabled={readOnly || !teamSync.canPush || syncBusy !== null}
                className="h-8 px-3 text-[11px] gap-1.5"
              >
                <ArrowUpFromLine className="w-3.5 h-3.5" />
                {syncBusy === 'push' ? 'Pushing...' : 'Push library to team'}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onPress={() => void handlePull()}
                isDisabled={!teamSync.canPull || syncBusy !== null}
                className="h-8 px-3 text-[11px] gap-1.5"
              >
                <ArrowDownToLine className="w-3.5 h-3.5" />
                {syncBusy === 'pull' ? 'Pulling...' : 'Pull team updates'}
              </Button>
              {!teamSync.canPull && (
                <span className="text-[10px] text-muted">
                  Connect a team relay in Team Workspace to pull from other devices.
                </span>
              )}
              {!teamSync.canPush && (
                <span className="text-[10px] text-amber-300">
                  Viewer role cannot push library changes.
                </span>
              )}
            </div>
            {syncMessage && (
              <div className="text-[11px] text-sky-300 px-3 py-2 rounded-lg border border-sky-500/25 bg-sky-500/10">
                {syncMessage}
              </div>
            )}

            <div className="rounded-lg border border-border bg-background/60 p-3.5 space-y-2">
              <div className="text-[11px] font-medium text-foreground">How library sync works</div>
              <ul className="space-y-1.5 text-[11px] text-muted list-disc pl-4">
                <li>
                  Auto-sync sends gear and custom template changes, version numbers, edit history,
                  and installed pack records after each library change.
                </li>
                <li>
                  Newer template versions win. Equal versions use the newer edit time, then a stable
                  content tie-break so every teammate gets the same copy.
                </li>
                <li>
                  When a teammate installs a verified pack, their record is applied to your gear
                  library automatically. Deletions stay local and do not remove teammate copies.
                </li>
                <li>
                  Last project sync: {formatLibraryDateTime(teamSync.lastSyncedAt || undefined)}.
                  Custom library: {customTemplates.length}{' '}
                  {customTemplates.length === 1 ? 'template' : 'templates'}. Installed packs:{' '}
                  {installedPacks.length}.
                </li>
              </ul>
            </div>
          </>
        )}
      </div>
    </AppModal>
  );
};
