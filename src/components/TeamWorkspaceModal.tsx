import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Clock,
  Cloud,
  CloudOff,
  Copy,
  Database,
  DownloadCloud,
  ExternalLink,
  Globe,
  HardDrive,
  Link2,
  RefreshCw,
  Server,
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

function formatInviteExpiry(timestamp?: number | null): string {
  if (!timestamp || !Number.isFinite(timestamp)) return 'soon';
  const parsed = new Date(timestamp);
  if (Number.isNaN(parsed.getTime())) return 'soon';
  return parsed.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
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

const inviteRoleOptions = (['editor', 'viewer', 'owner'] as TeamRole[]).map((role) => ({
  value: role,
  label: TEAM_ROLES[role].label,
  description: TEAM_ROLES[role].description,
}));

const INVITE_TTL_OPTIONS = [
  { value: '60', label: '1 hour' },
  { value: '480', label: '8 hours' },
  { value: '1440', label: '24 hours' },
  { value: '10080', label: '7 days' },
];

interface CreatedInvite {
  token: string;
  link: string;
  expiresAt: string;
  role: TeamRole;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the DOM copy fallback.
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand('copy');
    document.body.removeChild(area);
    return copied;
  } catch {
    return false;
  }
}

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
    hostRelaySupported,
    hostRelay,
    hostRelayBusy,
    hostRelayError,
    startHostingRelay,
    stopHostingRelay,
    hostedRelayUrl,
    isUsingHostedRelay,
    useHostedRelay,
    createInvite,
    applyTeamInvite,
    clearInvite,
    inviteActive,
    pendingSync,
    pendingSince,
  } = team;

  const [hostKey, setHostKey] = useState('');
  const [copiedMarker, setCopiedMarker] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const [inviteRole, setInviteRole] = useState<TeamRole>('editor');
  const [inviteTtl, setInviteTtl] = useState('480');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [createdInvite, setCreatedInvite] = useState<CreatedInvite | null>(null);
  const [inviteInput, setInviteInput] = useState('');
  const [inviteApplyError, setInviteApplyError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopy = async (text: string, marker: string) => {
    const copied = await copyTextToClipboard(text);
    if (!copied) return;
    setCopiedMarker(marker);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedMarker(null);
      copyTimerRef.current = null;
    }, 2000);
  };

  const hostInviteText = hostRelay.running
    ? [
        'SchemAV team relay',
        `Relay URL: ${hostRelay.primaryUrl || hostRelay.localUrl}`,
        `Room ID: ${syncConfig.roomId || 'main'}`,
        ...(hostRelay.keyRequired
          ? [`Relay Key: ${syncConfig.syncKey || '(ask the host)'}`]
          : []),
      ].join('\n')
    : '';

  const copyButtonContent = (marker: string, idleLabel: string, copiedLabel = 'Copied') => (
    <>
      {copiedMarker === marker ? (
        <Check className="w-3.5 h-3.5 text-emerald-300" />
      ) : (
        <Copy className="w-3.5 h-3.5" />
      )}
      <span>{copiedMarker === marker ? copiedLabel : idleLabel}</span>
    </>
  );

  const handleCreateInvite = async () => {
    setInviteBusy(true);
    setInviteError(null);
    setCreatedInvite(null);
    const result = await createInvite(inviteRole, Number(inviteTtl));
    setInviteBusy(false);
    if (!result.ok) {
      setInviteError(result.error);
      return;
    }
    setCreatedInvite({ token: result.token, link: result.link, expiresAt: result.expiresAt, role: inviteRole });
  };

  const handleApplyInvite = () => {
    setInviteApplyError(null);
    const result = applyTeamInvite(inviteInput);
    if (!result.ok) {
      setInviteApplyError(result.error);
      return;
    }
    setInviteInput('');
    setCreatedInvite(null);
  };

  const handleClearInvite = () => {
    setInviteApplyError(null);
    setInviteError(null);
    setCreatedInvite(null);
    clearInvite();
  };

  const roleMeta = TEAM_ROLES[identity.role];
  const statusBaseUrl = syncConfig.serverUrl.trim().replace(/\/+$/, '');
  const statusPageUrl = /^https?:\/\//i.test(statusBaseUrl) ? `${statusBaseUrl}/status` : '';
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
                isDisabled={inviteActive}
              />
            </div>
          </div>
          <p className="text-[11px] text-muted leading-relaxed">{roleMeta.description}</p>
          {inviteActive && (
            <p
              role="status"
              className="text-[11px] text-amber-300 px-3 py-2 rounded-lg border border-amber-500/30 bg-amber-500/10"
            >
              Your role is locked to {roleMeta.label} by an invite until{' '}
              {formatInviteExpiry(syncConfig.inviteExpiresAt)}.
            </p>
          )}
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
              {inviteActive
                ? 'This invite gives you Viewer access. Editing, deleting, undo, and pushing changes are locked.'
                : 'Viewer mode is read-only. Editing, deleting, undo, and pushing changes are locked. Switch to Editor or Owner to make changes.'}
            </p>
          )}
          <p className="text-[10px] text-muted leading-relaxed">
            {inviteActive
              ? 'The relay enforces the role fixed by your invite link. Leave the invite to choose a role again.'
              : 'Roles are self-assigned in this local-first workspace. Viewers cannot push edits to the team relay, and their app is locked for viewing only.'}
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

        {/* Built-in relay (desktop app only) */}
        {hostRelaySupported && (
          <section className="p-3.5 rounded-xl border border-border bg-background/60 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-foreground flex items-center gap-2">
                <Server className="w-3.5 h-3.5 text-emerald-400" />
                Built-in Relay (This Computer)
              </h3>
              <Chip
                size="sm"
                variant="soft"
                className={`h-5 px-2 text-[10px] font-mono ${
                  hostRelay.running ? 'text-emerald-300' : 'text-muted'
                }`}
              >
                {hostRelay.running
                  ? `Hosting${hostRelay.port ? ` on port ${hostRelay.port}` : ''}`
                  : 'Desktop host'}
              </Chip>
            </div>
            <p className="text-[11px] text-muted leading-relaxed">
              Host the relay inside this app. Teammates on your network can then sync without a
              terminal or a separate server. Keep this app open while they work.
            </p>
            {!hostRelay.running ? (
              <>
                <div className="space-y-1.5">
                  <Label className="text-[11px] text-muted">Relay Key for Hosting (optional)</Label>
                  <Input
                    aria-label="Built-in relay key"
                    type="password"
                    value={hostKey}
                    onChange={(e) => setHostKey(e.target.value)}
                    placeholder="Leave empty for no key"
                    maxLength={128}
                    className="w-full font-mono"
                  />
                  <p className="text-[10px] text-muted">
                    If you set a key, teammates must enter the same key in Relay Key below.
                  </p>
                </div>
                {hostRelayError && (
                  <p role="alert" className="text-[11px] text-amber-300">
                    {hostRelayError}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    onPress={() => void startHostingRelay(hostKey)}
                    isDisabled={hostRelayBusy}
                    className="gap-1.5"
                  >
                    {hostRelayBusy ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Server className="w-3.5 h-3.5" />
                    )}
                    <span>{hostRelayBusy ? 'Starting Relay...' : 'Start Hosting'}</span>
                  </Button>
                  <span className="text-[10px] text-muted">
                    Uses port 8787, or the next free port if 8787 is busy.
                  </span>
                </div>
                <p className="text-[10px] text-muted leading-relaxed">
                  Windows may ask to allow SchemAV through the firewall the first time. Share the
                  address only with people you trust on your network.
                </p>
              </>
            ) : (
              <>
                {hostRelay.usedFallbackPort && hostRelay.requestedPort && hostRelay.port && (
                  <p className="text-[11px] text-amber-300">
                    Port {hostRelay.requestedPort} was busy, so the relay uses port {hostRelay.port}.
                  </p>
                )}
                {hostRelay.localUrl && (
                  <div className="rounded-lg border border-border bg-surface-secondary/40 p-2.5 space-y-2">
                    <div className="text-[10px] uppercase tracking-wide text-muted font-mono">
                      {hostRelay.shareUrls.length > 0
                        ? 'Share this address with teammates'
                        : 'Local address'}
                    </div>
                    {hostRelay.shareUrls.length === 0 ? (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <code className="text-foreground/90 break-all">{hostRelay.localUrl}</code>
                          <Button
                            size="sm"
                            variant="secondary"
                            onPress={() => void handleCopy(hostRelay.localUrl, 'local-url')}
                            className="gap-1 shrink-0"
                          >
                            {copyButtonContent('local-url', 'Copy')}
                          </Button>
                        </div>
                        <p className="text-[10px] text-amber-300">
                          No local network address was found. This address works only on this
                          computer.
                        </p>
                      </>
                    ) : (
                      hostRelay.shareUrls.map((url) => (
                        <div key={url} className="flex items-center justify-between gap-2">
                          <code className="text-foreground/90 break-all">{url}</code>
                          <Button
                            size="sm"
                            variant="secondary"
                            onPress={() => void handleCopy(url, url)}
                            className="gap-1 shrink-0"
                          >
                            {copyButtonContent(url, 'Copy')}
                          </Button>
                        </div>
                      ))
                    )}
                    {hostRelay.shareUrls.length > 0 && (
                      <div className="text-[10px] text-muted font-mono break-all">
                        On this computer: {hostRelay.localUrl}
                      </div>
                    )}
                  </div>
                )}
                {hostRelay.keyRequired && (
                  <p className="text-[11px] text-amber-300">
                    This relay requires the key you set. Teammates must enter it in Relay Key below.
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={() => void handleCopy(hostInviteText, 'invite')}
                    className="gap-1.5"
                  >
                    {copyButtonContent('invite', 'Copy Invite', 'Invite Copied')}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={() => void stopHostingRelay()}
                    isDisabled={hostRelayBusy}
                    className="gap-1.5"
                  >
                    {hostRelayBusy ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CloudOff className="w-3.5 h-3.5" />
                    )}
                    <span>{hostRelayBusy ? 'Stopping...' : 'Stop Hosting'}</span>
                  </Button>
                </div>
                {hostRelayError && (
                  <p role="alert" className="text-[11px] text-amber-300">
                    {hostRelayError}
                  </p>
                )}
                <p className="text-[10px] text-muted leading-relaxed">
                  Teammates open the same project and Team Workspace, enter a Relay URL above, use
                  room ID <code className="text-foreground/90">{syncConfig.roomId || 'main'}</code>,
                  and click Connect Relay. Closing the app or clicking Stop Hosting stops the relay.
                </p>
              </>
            )}
          </section>
        )}

        {/* Optional cloud relay */}
        <section className="p-3.5 rounded-xl border border-border bg-background/60 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-foreground flex items-center gap-2">
              <Cloud className="w-3.5 h-3.5 text-violet-400" />
              {hostedRelayUrl ? 'Hosted / Cloud Sync Relay' : 'Optional Cloud Sync Relay'}
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              {hostedRelayUrl && (
                <Chip
                  size="sm"
                  variant="soft"
                  className={`h-5 px-2 text-[10px] font-mono ${
                    isUsingHostedRelay ? 'text-emerald-300' : 'text-sky-300'
                  }`}
                >
                  <Globe className="w-3 h-3 inline mr-1" />
                  {isUsingHostedRelay && (cloudStatus === 'connected' || cloudStatus === 'connecting')
                    ? 'Hosted relay active'
                    : 'Hosted relay ready'}
                </Chip>
              )}
              <span className={`text-[10px] font-mono ${cloudStatusClass}`}>
                {cloudStatusLabel}
              </span>
            </div>
          </div>
          <p className="text-[11px] text-muted leading-relaxed">
            {hostedRelayUrl ? (
              <>
                This app is set up for the hosted relay at{' '}
                <code className="text-foreground/90 break-all">{hostedRelayUrl}</code>.{' '}
                {isUsingHostedRelay
                  ? 'No server setup is needed. Use the controls below to connect, disconnect, or switch relays.'
                  : 'Use it below, or enter a different relay URL.'}{' '}
                Edits merge automatically with the same smart merge used for file exchange.
              </>
            ) : (
              <>
                For teammates on other computers, start the built-in relay in the desktop app, run the
                included relay with{' '}
                <code className="text-foreground/90">npm run team:sync</code>, or enter your hosted
                relay URL. Edits merge automatically with the same smart JSON merge used for file
                exchange; offline edits stay local and merge when reconnected.
              </>
            )}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-[11px] text-muted">
                {isUsingHostedRelay ? 'Hosted Relay URL' : 'Relay URL'}
              </Label>
              <Input
                aria-label="Team sync relay URL"
                value={syncConfig.serverUrl}
                onChange={(e) => updateSyncConfig({ serverUrl: e.target.value })}
                placeholder={hostedRelayUrl || 'http://192.168.1.20:8787'}
                disabled={inviteActive}
                className={`w-full font-mono ${inviteActive ? 'opacity-60' : ''}`}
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
                disabled={inviteActive}
                className={`w-full font-mono ${inviteActive ? 'opacity-60' : ''}`}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label className="text-[11px] text-muted">
                Relay Key (optional, if the relay requires a key)
              </Label>
              <Input
                aria-label="Team sync relay key"
                type="password"
                value={syncConfig.syncKey || ''}
                onChange={(e) => updateSyncConfig({ syncKey: e.target.value })}
                placeholder={inviteActive ? 'Managed by invite' : 'Shared relay key'}
                disabled={inviteActive}
                className={`w-full font-mono ${inviteActive ? 'opacity-60' : ''}`}
              />
            </div>
          </div>
          <AppCheckbox
            isSelected={syncConfig.autoSync}
            onChange={(checked) => updateSyncConfig({ autoSync: checked })}
            label="Automatically share project edits with the team"
            description="Pushes project and shared device library changes after a short pause, then merges incoming teammate edits."
          />
          {pendingSync && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-300 px-3 py-2 rounded-lg border border-amber-500/30 bg-amber-500/10"
            >
              <span>
                You have edits saved on this device. They sync automatically when the relay is back.
              </span>
              {pendingSince && (
                <span className="text-[10px] font-mono opacity-80">
                  Pending since {formatClock(pendingSince)}
                </span>
              )}
            </div>
          )}

          {/* Scoped invite links */}
          <div className="rounded-lg border border-border bg-surface-secondary/40 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-[11px] font-semibold text-foreground flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-sky-400" />
                <span>Invite Links</span>
              </h4>
              <span className="text-[10px] text-muted font-mono">
                Fixed role · expires automatically
              </span>
            </div>
            {inviteActive ? (
              <>
                <p
                  role="status"
                  className="text-[11px] text-amber-300 px-3 py-2 rounded-lg border border-amber-500/30 bg-amber-500/10"
                >
                  Invite active: your role is locked to {getTeamRoleLabel(identity.role)} until{' '}
                  {formatInviteExpiry(syncConfig.inviteExpiresAt)}. The relay URL, Room ID, and Relay
                  Key are managed by the invite.
                </p>
                <Button
                  size="sm"
                  variant="secondary"
                  onPress={handleClearInvite}
                  className="gap-1.5"
                >
                  <CloudOff className="w-3.5 h-3.5" />
                  <span>Leave Invite</span>
                </Button>
              </>
            ) : (
              <>
                <p className="text-[10px] text-muted leading-relaxed">
                  Create a code or link for a teammate. It fixes their role for this room and
                  project and expires after the set time. When the relay has a key, share invites
                  instead of the key so teammates cannot change their role.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2 items-end">
                  <div className="space-y-1.5">
                    <Label className="text-[11px] text-muted">Invite Role</Label>
                    <AppSelect
                      ariaLabel="Invite role"
                      value={inviteRole}
                      onChange={(value) => setInviteRole(value as TeamRole)}
                      options={inviteRoleOptions}
                      size="sm"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-[11px] text-muted">Expires After</Label>
                    <AppSelect
                      ariaLabel="Invite expiry"
                      value={inviteTtl}
                      onChange={setInviteTtl}
                      options={INVITE_TTL_OPTIONS}
                      size="sm"
                    />
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={() => void handleCreateInvite()}
                    isDisabled={
                      inviteBusy || !syncConfig.serverUrl.trim() || !syncConfig.roomId.trim()
                    }
                    className="gap-1.5 h-8"
                  >
                    {inviteBusy ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Link2 className="w-3.5 h-3.5" />
                    )}
                    <span>{inviteBusy ? 'Creating...' : 'Create Invite'}</span>
                  </Button>
                </div>
                {inviteError && (
                  <p role="alert" className="text-[11px] text-amber-300">
                    {inviteError}
                  </p>
                )}
                {createdInvite && (
                  <div className="rounded-lg border border-border bg-background/60 p-2.5 space-y-2">
                    <div className="text-[10px] text-muted flex items-center gap-1.5">
                      <Clock className="w-3 h-3" />
                      <span>
                        Invite for {getTeamRoleLabel(createdInvite.role)} · expires{' '}
                        {formatInviteExpiry(Date.parse(createdInvite.expiresAt))}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {createdInvite.link && (
                        <Button
                          size="sm"
                          variant="primary"
                          onPress={() => void handleCopy(createdInvite.link, 'invite-link')}
                          className="gap-1.5"
                        >
                          {copyButtonContent('invite-link', 'Copy Link', 'Link Copied')}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="secondary"
                        onPress={() => void handleCopy(createdInvite.token, 'invite-code')}
                        className="gap-1.5"
                      >
                        {copyButtonContent('invite-code', 'Copy Code', 'Code Copied')}
                      </Button>
                    </div>
                    <div className="text-[10px] text-muted font-mono break-all">
                      {createdInvite.link || createdInvite.token}
                    </div>
                    {!createdInvite.link && (
                      <p className="text-[10px] text-muted leading-relaxed">
                        Share the code. A link is available when the relay also serves the SchemAV
                        app.
                      </p>
                    )}
                  </div>
                )}
                <div className="space-y-1.5 border-t border-border/60 pt-2.5">
                  <Label className="text-[11px] text-muted">Invite Code or Link</Label>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      aria-label="Invite code or link"
                      value={inviteInput}
                      onChange={(e) => setInviteInput(e.target.value)}
                      placeholder="Paste an invite code or link"
                      className="flex-1 min-w-[200px] font-mono"
                    />
                    <Button
                      size="sm"
                      variant="secondary"
                      onPress={handleApplyInvite}
                      isDisabled={!inviteInput.trim()}
                      className="gap-1.5"
                    >
                      <span>Apply Invite</span>
                    </Button>
                  </div>
                  {inviteApplyError && (
                    <p role="alert" className="text-[11px] text-amber-300">
                      {inviteApplyError}
                    </p>
                  )}
                </div>
              </>
            )}
          </div>

          {cloudError && (
            <p role="alert" className="text-[11px] text-amber-300">
              {cloudError}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {cloudStatus !== 'offline' ? (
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
            {hostedRelayUrl && !isUsingHostedRelay && !inviteActive && (
              <Button size="sm" variant="secondary" onPress={useHostedRelay} className="gap-1.5">
                <Globe className="w-3.5 h-3.5" />
                <span>Use Hosted Relay</span>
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
          {statusPageUrl && (
            <div className="flex items-center gap-1.5">
              <a
                href={statusPageUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[10px] text-sky-300 hover:text-sky-200 inline-flex items-center gap-1"
              >
                <ExternalLink className="w-3 h-3" />
                <span>Open relay status page</span>
              </a>
            </div>
          )}
          <p className="text-[10px] text-muted leading-relaxed">
            Relay state stays in memory while the relay runs. When the relay runs with{' '}
            <code className="text-foreground/90">TEAM_SYNC_DATA_DIR</code> set, rooms are saved
            to disk and survive a relay restart. Built-in hosting stops when the app closes or when
            you click Stop Hosting. Push and pull use the same project merge as JSON collaboration;
            offline edits stay saved on this device, show as pending, and sync when the relay is
            back. Offline JSON export/merge in Collaboration remains the fallback when no relay is
            available.
          </p>
        </section>
      </div>
    </AppModal>
  );
};
