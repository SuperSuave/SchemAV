import React from 'react';
import {
  Cloud,
  CloudOff,
  Database,
  DownloadCloud,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  UploadCloud,
  Users,
} from 'lucide-react';
import { Button, Chip, Input, Label } from '@heroui/react';
import { AppCheckbox, AppModal, AppSelect } from './ui/HeroHelpers';
import { UseTeamWorkspaceResult } from '../hooks/useTeamWorkspace';
import {
  TEAM_COLORS,
  TEAM_ROLES,
  TeamPeer,
  TeamRole,
  getTeamRoleLabel,
} from '../utils/teamWorkspace';

interface TeamWorkspaceModalProps {
  isOpen: boolean;
  onClose: () => void;
  team: UseTeamWorkspaceResult;
  storageAvailable: boolean;
  storageError?: string | null;
  savedProjectsCount: number;
  currentSheetCount: number;
  currentDeviceCount: number;
  currentCableCount: number;
  lastSavedAt?: string | null;
}

function formatRelativeTime(timestamp: number): string {
  const diff = Math.max(0, Date.now() - timestamp);
  if (diff < 6000) return 'just now';
  if (diff < 60000) return `${Math.round(diff / 1000)}s ago`;
  if (diff < 3600000) return `${Math.round(diff / 60000)}m ago`;
  return `${Math.round(diff / 3600000)}h ago`;
}

function formatClock(iso: string | null): string {
  if (!iso) return 'Not yet';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  });
}

function peerSourceLabel(peer: TeamPeer): string {
  if (peer.isSelf) return 'You';
  return peer.source === 'cloud' ? 'Cloud relay' : 'This browser';
}

const roleOptions = (Object.keys(TEAM_ROLES) as TeamRole[]).map((role) => ({
  value: role,
  label: TEAM_ROLES[role].label,
  description: TEAM_ROLES[role].description,
}));

export const TeamWorkspaceModal: React.FC<TeamWorkspaceModalProps> = ({
  isOpen,
  onClose,
  team,
  storageAvailable,
  storageError,
  savedProjectsCount,
  currentSheetCount,
  currentDeviceCount,
  currentCableCount,
  lastSavedAt,
}) => {
  const {
    identity,
    updateIdentity,
    syncConfig,
    updateSyncConfig,
    cloudStatus,
    cloudError,
    connectCloud,
    disconnectCloud,
    peers,
    onlineCount,
    lastSyncedAt,
    syncNotice,
    clearSyncNotice,
    pushNow,
    pullNow,
  } = team;

  const roleMeta = TEAM_ROLES[identity.role];
  const cloudStatusLabel =
    cloudStatus === 'connected'
      ? 'Cloud relay connected'
      : cloudStatus === 'connecting'
      ? 'Connecting to relay...'
      : cloudStatus === 'error'
      ? 'Relay unreachable (retrying)'
      : 'Local workspace only';

  const cloudStatusClass =
    cloudStatus === 'connected'
      ? 'text-emerald-300'
      : cloudStatus === 'connecting'
      ? 'text-sky-300'
      : cloudStatus === 'error'
      ? 'text-rose-300'
      : 'text-muted';

  return (
    <AppModal
      isOpen={isOpen}
      onClose={onClose}
      title="Team Workspace"
      subtitle="Local-first project storage, live presence, team roles, and optional cloud sync"
      icon={<Users className="w-4 h-4" />}
      maxWidthClass="max-w-3xl"
      footer={
        <>
          <span className="text-[11px] text-muted flex items-center gap-1.5 min-w-0">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              Offline work always saves locally. JSON merge remains available for file-based exchange.
            </span>
          </span>
          <Button size="sm" variant="secondary" onPress={onClose}>
            Close
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-xs">
        {/* Local-first storage */}
        <section className="p-3.5 rounded-xl border border-border bg-background/60 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-foreground flex items-center gap-2">
              <Database className="w-3.5 h-3.5 text-sky-400" />
              Local Workspace Storage
            </h3>
            <Chip
              size="sm"
              variant="soft"
              className={`h-5 px-2 text-[10px] font-mono ${
                storageAvailable ? 'text-emerald-300' : 'text-amber-300'
              }`}
            >
              {storageAvailable ? 'IndexedDB active' : 'localStorage fallback'}
            </Chip>
          </div>
          <p className="text-[11px] text-muted leading-relaxed">
            {storageAvailable
              ? 'Saved projects, the active project, layout data, and BOM estimates are stored in the browser database (IndexedDB) first. localStorage stays in sync as a safety backup.'
              : 'IndexedDB is not available here, so SchemAV uses localStorage. Projects still save and reopen normally.'}
          </p>
          {storageError && (
            <p className="text-[11px] text-amber-300">Storage note: {storageError}</p>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px]">
            <div className="px-2.5 py-2 rounded-lg border border-border bg-surface-secondary/40">
              <span className="text-[10px] text-muted block uppercase">Saved Projects</span>
              <strong className="text-foreground tabular-nums">{savedProjectsCount}</strong>
            </div>
            <div className="px-2.5 py-2 rounded-lg border border-border bg-surface-secondary/40">
              <span className="text-[10px] text-muted block uppercase">Sheets</span>
              <strong className="text-foreground tabular-nums">{currentSheetCount}</strong>
            </div>
            <div className="px-2.5 py-2 rounded-lg border border-border bg-surface-secondary/40">
              <span className="text-[10px] text-muted block uppercase">Devices</span>
              <strong className="text-foreground tabular-nums">{currentDeviceCount}</strong>
            </div>
            <div className="px-2.5 py-2 rounded-lg border border-border bg-surface-secondary/40">
              <span className="text-[10px] text-muted block uppercase">Cables</span>
              <strong className="text-foreground tabular-nums">{currentCableCount}</strong>
            </div>
          </div>
          <div className="text-[10px] text-muted font-mono flex items-center gap-1.5">
            <HardDrive className="w-3 h-3 shrink-0" />
            <span>Last local save: {lastSavedAt ? new Date(lastSavedAt).toLocaleString() : 'saved automatically on every edit'}</span>
          </div>
        </section>

        {/* Identity and role */}
        <section className="p-3.5 rounded-xl border border-border bg-background/60 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-foreground flex items-center gap-2">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              Your Team Identity &amp; Role
            </h3>
            <Chip
              size="sm"
              variant="soft"
              className={`h-5 px-2 text-[10px] font-mono ${
                roleMeta.canEdit ? 'text-sky-300' : 'text-amber-300'
              }`}
            >
              {roleMeta.label}
            </Chip>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-[11px] text-muted">Display Name</Label>
              <Input
                aria-label="Team display name"
                value={identity.name}
                onChange={(e) => updateIdentity({ name: e.target.value || 'Team Member' })}
                maxLength={40}
                placeholder="Your name"
                className="w-full"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[11px] text-muted">Workspace Role</Label>
              <AppSelect
                ariaLabel="Team role"
                value={identity.role}
                onChange={(value) => updateIdentity({ role: value as TeamRole })}
                options={roleOptions}
                size="sm"
              />
            </div>
          </div>
          <p className="text-[11px] text-muted leading-relaxed">{roleMeta.description}</p>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-muted">Presence Color</span>
            {TEAM_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                aria-label={`Use presence color ${color}`}
                aria-pressed={identity.color === color}
                onClick={() => updateIdentity({ color })}
                className={`w-4 h-4 rounded-full border transition-transform cursor-pointer ${
                  identity.color === color
                    ? 'border-white ring-2 ring-sky-400 scale-110'
                    : 'border-border hover:scale-110'
                }`}
                style={{ backgroundColor: color }}
              />
            ))}
          </div>
          {!roleMeta.canEdit && (
            <p
              role="status"
              className="text-[11px] text-amber-300 px-3 py-2 rounded-lg border border-amber-500/30 bg-amber-500/10"
            >
              Viewer mode is read-only. Editing, deleting, undo, and pushing changes are locked.
              Switch to Editor or Owner to make changes.
            </p>
          )}
          <p className="text-[10px] text-muted leading-relaxed">
            Roles are self-assigned in this local-first workspace. Viewers cannot push edits to the
            team relay, and their app is locked for viewing only.
          </p>
        </section>

        {/* Live presence */}
        <section className="p-3.5 rounded-xl border border-border bg-background/60 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-foreground flex items-center gap-2">
              <Users className="w-3.5 h-3.5 text-sky-400" />
              Live Presence
            </h3>
            <div className="flex items-center gap-2">
              <Chip size="sm" variant="soft" className="h-5 px-2 text-[10px] font-mono text-sky-300">
                {onlineCount} teammate{onlineCount === 1 ? '' : 's'} online
              </Chip>
              <Chip size="sm" variant="soft" className={`h-5 px-2 text-[10px] font-mono ${cloudStatusClass}`}>
                {cloudStatus === 'connected' ? (
                  <Cloud className="w-3 h-3 inline mr-1" />
                ) : (
                  <CloudOff className="w-3 h-3 inline mr-1" />
                )}
                {cloudStatusLabel}
              </Chip>
            </div>
          </div>
          <p className="text-[11px] text-muted leading-relaxed">
            Presence works between browser tabs on this computer immediately. Connect the optional
            relay below to see teammates on other computers.
          </p>
          <ul className="space-y-1.5">
            {peers.map((peer) => (
              <li
                key={peer.clientId}
                className="px-3 py-2 rounded-lg border border-border bg-surface-secondary/40 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: peer.color }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="font-medium text-foreground truncate">
                      {peer.name}
                      {peer.isSelf && <span className="text-muted font-normal"> (you)</span>}
                    </div>
                    <div className="text-[10px] text-muted truncate">
                      {peer.projectName || 'Project'} · {peer.sheetLabel || 'Viewing sheet'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Chip size="sm" variant="soft" className="h-5 px-2 text-[10px] font-mono">
                    {getTeamRoleLabel(peer.role)}
                  </Chip>
                  <span className="text-[10px] text-muted font-mono hidden sm:inline">
                    {peerSourceLabel(peer)} · {formatRelativeTime(peer.lastSeen)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
          {syncNotice && (
            <div className="flex items-center justify-between gap-2 text-[11px] text-emerald-300 px-3 py-2 rounded-lg border border-emerald-500/25 bg-emerald-500/10">
              <span>{syncNotice}</span>
              <button
                type="button"
                onClick={clearSyncNotice}
                className="text-muted hover:text-foreground cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}
        </section>

        {/* Optional cloud relay */}
        <section className="p-3.5 rounded-xl border border-border bg-background/60 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-foreground flex items-center gap-2">
              <Cloud className="w-3.5 h-3.5 text-violet-400" />
              Optional Cloud Sync Relay
            </h3>
            <span className={`text-[10px] font-mono ${cloudStatusClass}`}>{cloudStatusLabel}</span>
          </div>
          <p className="text-[11px] text-muted leading-relaxed">
            For teammates on other computers, run the included relay on a shared machine (LAN or
            private server) with <code className="text-foreground/90">npm run team:sync</code>, then
            enter its URL here. Edits merge automatically with the same smart JSON merge used for
            file exchange; offline edits stay local and merge when reconnected.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-[11px] text-muted">Relay URL</Label>
              <Input
                aria-label="Team sync relay URL"
                value={syncConfig.serverUrl}
                onChange={(e) => updateSyncConfig({ serverUrl: e.target.value })}
                placeholder="http://192.168.1.20:8787"
                className="w-full font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[11px] text-muted">Room ID</Label>
              <Input
                aria-label="Team sync room ID"
                value={syncConfig.roomId}
                onChange={(e) => updateSyncConfig({ roomId: e.target.value })}
                placeholder="main"
                maxLength={60}
                className="w-full font-mono"
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label className="text-[11px] text-muted">Relay Key (optional, if TEAM_SYNC_KEY is set)</Label>
              <Input
                aria-label="Team sync relay key"
                type="password"
                value={syncConfig.syncKey || ''}
                onChange={(e) => updateSyncConfig({ syncKey: e.target.value })}
                placeholder="Shared relay key"
                className="w-full font-mono"
              />
            </div>
          </div>
          <AppCheckbox
            isSelected={syncConfig.autoSync}
            onChange={(checked) => updateSyncConfig({ autoSync: checked })}
            label="Automatically share project edits with the team"
            description="Pushes project and shared device library changes after a short pause, then merges incoming teammate edits."
          />
          {cloudError && (
            <p role="alert" className="text-[11px] text-amber-300">
              {cloudError}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {cloudStatus === 'connected' || cloudStatus === 'connecting' ? (
              <Button size="sm" variant="secondary" onPress={disconnectCloud} className="gap-1.5">
                <CloudOff className="w-3.5 h-3.5" />
                <span>Disconnect</span>
              </Button>
            ) : (
              <Button size="sm" variant="primary" onPress={connectCloud} className="gap-1.5">
                <Cloud className="w-3.5 h-3.5" />
                <span>Connect Relay</span>
              </Button>
            )}
            <Button
              size="sm"
              variant="secondary"
              onPress={() => void pushNow()}
              isDisabled={!roleMeta.canPush || !syncConfig.autoSync}
              className="gap-1.5"
            >
              <UploadCloud className="w-3.5 h-3.5" />
              <span>Push Now</span>
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onPress={() => void pullNow()}
              isDisabled={!syncConfig.serverUrl.trim() || !syncConfig.roomId.trim()}
              className="gap-1.5"
            >
              <DownloadCloud className="w-3.5 h-3.5" />
              <span>Pull &amp; Merge Now</span>
            </Button>
            {cloudStatus === 'error' && (
              <Button size="sm" variant="ghost" onPress={connectCloud} className="gap-1.5">
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </Button>
            )}
            <span className="text-[10px] text-muted font-mono ml-auto">
              Last sync: {formatClock(lastSyncedAt)}
            </span>
          </div>
          <p className="text-[10px] text-muted leading-relaxed">
            Relay state is held in memory while the relay runs. Push and pull use the same project
            merge as JSON collaboration; offline JSON export/merge in Collaboration remains the
            fallback when no relay is available.
          </p>
        </section>
      </div>
    </AppModal>
  );
};
