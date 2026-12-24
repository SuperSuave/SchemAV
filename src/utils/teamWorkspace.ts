import { CanvasSheet, ProjectMetadata, TeamLibrarySnapshot } from '../types/cad';
import {
  analyzeProjectMerge,
  applyProjectMerge,
  MergeResultSummary,
} from './projectMerge';
import { createProjectSnapshotHash } from './projectLibrary';
import { normalizeTeamLibrarySnapshot } from './deviceLibrary';

export type TeamRole = 'owner' | 'editor' | 'viewer';

export interface TeamIdentity {
  clientId: string;
  name: string;
  role: TeamRole;
  color: string;
}

export interface TeamSyncConfig {
  serverUrl: string;
  roomId: string;
  autoSync: boolean;
  syncKey?: string;
  /** Persisted intent to reconnect to the saved relay on launch. */
  enabled?: boolean;
  /** Signed, scoped invite token. When set, the relay fixes the user's role. */
  inviteToken?: string;
  /** Role locked by the active invite. */
  inviteRole?: TeamRole;
  /** Invite expiry as a millisecond epoch timestamp. */
  inviteExpiresAt?: number;
}

export interface DecodedTeamInvite {
  token: string;
  room: string;
  roomId: string;
  projectId: string;
  role: TeamRole;
  issuedAt: number;
  expiresAt: number;
}

export interface TeamSyncMarker {
  hash: string;
  at: string;
}

export interface TeamSyncMarkerScope {
  serverUrl: string;
  roomId: string;
  projectId: string;
}

export interface TeamHostingBackup {
  serverUrl: string;
  syncKey?: string;
  localUrl: string;
}

export interface SchemavRuntimeConfig {
  teamSyncUrl?: string;
}

declare global {
  interface Window {
    /** Injected by the hosted relay when it serves the built web app. */
    __SCHEMAV_RUNTIME_CONFIG__?: SchemavRuntimeConfig;
  }
}

export interface TeamPeer {
  clientId: string;
  name: string;
  role: TeamRole;
  color: string;
  projectId: string;
  projectName?: string;
  sheetLabel?: string;
  lastSeen: number;
  source: 'local' | 'cloud';
  isSelf?: boolean;
}

export interface TeamProjectStatePayload {
  clientId: string;
  fromName: string;
  role: TeamRole;
  projectId: string;
  activeSheetId: string;
  metadata: ProjectMetadata;
  sheets: CanvasSheet[];
  /** Optional shared device library snapshot (custom templates and installed vendor packs). */
  library?: TeamLibrarySnapshot;
  hash: string;
  sentAt: string;
}

export interface TeamPresencePayload {
  clientId: string;
  name: string;
  role: TeamRole;
  color: string;
  projectId: string;
  projectName?: string;
  sheetLabel?: string;
  lastSeen: number;
}

export interface RemoteMergeResult {
  sheets: CanvasSheet[];
  metadata: ProjectMetadata;
  changed: boolean;
  summaryText: string;
  summary?: MergeResultSummary;
}

export const TEAM_IDENTITY_STORAGE_KEY = 'schemav_team_identity_v1';
export const TEAM_SYNC_CONFIG_STORAGE_KEY = 'schemav_team_sync_config_v1';
export const TEAM_HOSTING_BACKUP_STORAGE_KEY = 'schemav_team_hosting_backup_v1';
export const TEAM_SYNC_MARKERS_STORAGE_KEY = 'schemav_team_sync_markers_v1';
export const MAX_TEAM_SYNC_MARKERS = 50;
export const TEAM_PRESENCE_CHANNEL = 'schemav_team_presence_v1';
export const TEAM_SYNC_CHANNEL = 'schemav_team_sync_v1';
export const TEAM_COLORS = ['#38bdf8', '#34d399', '#f59e0b', '#a78bfa', '#fb7185', '#22d3ee'];

export const TEAM_ROLES: Record<
  TeamRole,
  { label: string; shortLabel: string; description: string; canEdit: boolean; canPush: boolean }
> = {
  owner: {
    label: 'Owner',
    shortLabel: 'Owner',
    description: 'Full edit access, can push changes to the team, and manages the workspace.',
    canEdit: true,
    canPush: true,
  },
  editor: {
    label: 'Editor',
    shortLabel: 'Editor',
    description: 'Can edit the schematic and push changes to the team.',
    canEdit: true,
    canPush: true,
  },
  viewer: {
    label: 'Viewer',
    shortLabel: 'Viewer',
    description: 'Read-only access. Can view live presence and receive teammate updates.',
    canEdit: false,
    canPush: false,
  },
};

export function isValidTeamRole(value: unknown): value is TeamRole {
  return value === 'owner' || value === 'editor' || value === 'viewer';
}

export function normalizeTeamRole(value: unknown): TeamRole {
  return isValidTeamRole(value) ? value : 'editor';
}

export function canRoleEditProject(role: TeamRole): boolean {
  return TEAM_ROLES[role]?.canEdit ?? false;
}

export function canRolePushState(role: TeamRole): boolean {
  return TEAM_ROLES[role]?.canPush ?? false;
}

export function getTeamRoleLabel(role: TeamRole): string {
  return TEAM_ROLES[role]?.label || 'Editor';
}

export function cyrb53(input: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/**
 * Fast deterministic hash of project content used for sync echo and conflict checks.
 * Includes metadata, sheets, and the optional shared device library snapshot.
 */
export function hashProjectState(
  metadata: ProjectMetadata,
  sheets: CanvasSheet[],
  library?: TeamLibrarySnapshot
): string {
  const payload = library
    ? {
        metadata,
        sheets,
        library: {
          templates: library.templates,
          ...(library.standardTemplates !== undefined
            ? { standardTemplates: library.standardTemplates }
            : {}),
          installedPacks: library.installedPacks,
          updatedAt: library.updatedAt,
        },
      }
    : { metadata, sheets };
  const json = JSON.stringify(payload);
  return `${cyrb53(json, 11).toString(16)}-${cyrb53(json, 29).toString(16)}-${json.length}`;
}

export function loadTeamIdentity(): TeamIdentity {
  const fallback: TeamIdentity = {
    clientId: `client-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: 'Team Member',
    role: 'editor',
    color: TEAM_COLORS[Math.floor(Math.random() * TEAM_COLORS.length)],
  };
  if (typeof window === 'undefined' || !window.localStorage) return fallback;
  try {
    const raw = window.localStorage.getItem(TEAM_IDENTITY_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<TeamIdentity>;
    if (!parsed || typeof parsed.clientId !== 'string' || !parsed.clientId) return fallback;
    return {
      clientId: parsed.clientId,
      name:
        typeof parsed.name === 'string' && parsed.name.trim()
          ? parsed.name.trim().slice(0, 40)
          : fallback.name,
      role: normalizeTeamRole(parsed.role),
      color:
        typeof parsed.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.color)
          ? parsed.color
          : fallback.color,
    };
  } catch {
    return fallback;
  }
}

export function saveTeamIdentity(identity: TeamIdentity): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(TEAM_IDENTITY_STORAGE_KEY, JSON.stringify(identity));
  } catch {
    // Ignore storage quota errors for lightweight identity data.
  }
}

export function normalizeTeamSyncServerUrl(value: unknown): string {
  return typeof value === 'string' ? value.trim().replace(/\/+$/, '') : '';
}

/** Runtime URL injected by the hosted relay that serves the built web app. */
export function getRuntimeTeamSyncServerUrl(): string {
  if (typeof window === 'undefined') return '';
  return normalizeTeamSyncServerUrl(window.__SCHEMAV_RUNTIME_CONFIG__?.teamSyncUrl);
}

/** Returns the default relay URL from runtime hosting config or the build environment. */
export function getDefaultTeamSyncServerUrl(): string {
  const runtimeUrl = getRuntimeTeamSyncServerUrl();
  if (runtimeUrl) return runtimeUrl;
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    return normalizeTeamSyncServerUrl(env?.VITE_SCHEMAV_SYNC_URL);
  } catch {
    return '';
  }
}

/** True when the given relay URL matches the hosted relay configured for this build. */
export function isHostedTeamRelayUrl(
  serverUrl: string,
  hostedUrl: string = getDefaultTeamSyncServerUrl()
): boolean {
  const normalizedHosted = normalizeTeamSyncServerUrl(hostedUrl);
  return Boolean(normalizedHosted) && normalizeTeamSyncServerUrl(serverUrl) === normalizedHosted;
}

export function loadTeamSyncConfig(): TeamSyncConfig {
  const defaultServerUrl = getDefaultTeamSyncServerUrl();
  const defaults: TeamSyncConfig = {
    serverUrl: defaultServerUrl,
    roomId: 'main',
    autoSync: true,
    enabled: Boolean(defaultServerUrl),
  };
  if (typeof window === 'undefined' || !window.localStorage) return defaults;
  try {
    const raw = window.localStorage.getItem(TEAM_SYNC_CONFIG_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<TeamSyncConfig>;
    const serverUrl = normalizeTeamSyncServerUrl(parsed.serverUrl) || defaults.serverUrl;
    return {
      serverUrl,
      roomId:
        typeof parsed.roomId === 'string' && parsed.roomId.trim()
          ? parsed.roomId.trim().slice(0, 60)
          : defaults.roomId,
      autoSync: parsed.autoSync !== false,
      ...(typeof parsed.syncKey === 'string' && parsed.syncKey.trim()
        ? { syncKey: parsed.syncKey.trim() }
        : {}),
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : Boolean(serverUrl),
      ...(hasValidStoredInvite(parsed)
        ? {
            inviteToken: (parsed.inviteToken as string).trim(),
            inviteRole: parsed.inviteRole as TeamRole,
            inviteExpiresAt: Number(parsed.inviteExpiresAt),
          }
        : {}),
    };
  } catch {
    return defaults;
  }
}

function hasValidStoredInvite(parsed: Partial<TeamSyncConfig>): boolean {
  if (typeof parsed.inviteToken !== 'string' || !parsed.inviteToken.trim()) return false;
  if (!isValidTeamRole(parsed.inviteRole)) return false;
  const expiresAt = Number(parsed.inviteExpiresAt);
  return Number.isFinite(expiresAt) && expiresAt > 0;
}

export function saveTeamSyncConfig(config: TeamSyncConfig): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const payload: TeamSyncConfig = { ...config };
    const inviteToken = typeof config.inviteToken === 'string' ? config.inviteToken.trim() : '';
    const inviteRole = isValidTeamRole(config.inviteRole) ? config.inviteRole : undefined;
    const inviteExpiresAt = Number(config.inviteExpiresAt);
    delete payload.inviteToken;
    delete payload.inviteRole;
    delete payload.inviteExpiresAt;
    if (inviteToken && inviteRole && Number.isFinite(inviteExpiresAt) && inviteExpiresAt > 0) {
      payload.inviteToken = inviteToken;
      payload.inviteRole = inviteRole;
      payload.inviteExpiresAt = inviteExpiresAt;
    }
    window.localStorage.setItem(TEAM_SYNC_CONFIG_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore quota errors for lightweight sync settings.
  }
}

function decodeBase64UrlJson(segment: string): unknown {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) return null;
  try {
    const base64 = segment.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    return null;
  }
}

/**
 * Decodes the payload of a scoped relay invite token. The relay verifies the
 * signature; this only reads the public room, project, role, and expiry claims.
 */
export function decodeTeamInviteToken(rawToken: unknown): DecodedTeamInvite | null {
  const token = typeof rawToken === 'string' ? rawToken.trim() : '';
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const parsed = decodeBase64UrlJson(parts[0]);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const data = parsed as Record<string, unknown>;
  if (data.v !== 1) return null;
  if (!isValidTeamRole(data.role)) return null;
  if (typeof data.room !== 'string' || !data.room.trim()) return null;
  if (typeof data.roomId !== 'string' || !data.roomId.trim()) return null;
  if (typeof data.projectId !== 'string') return null;
  if (typeof data.iat !== 'number' || !Number.isFinite(data.iat) || data.iat <= 0) return null;
  if (typeof data.exp !== 'number' || !Number.isFinite(data.exp) || data.exp <= 0) return null;
  return {
    token,
    room: data.room.trim(),
    roomId: data.roomId.trim(),
    projectId: data.projectId.trim(),
    role: data.role,
    issuedAt: data.iat,
    expiresAt: data.exp,
  };
}

/** Accepts a raw invite token or a URL/hash that contains team-invite=<token>. */
export function extractTeamInviteToken(input: unknown): string {
  const raw = typeof input === 'string' ? input.trim() : '';
  if (!raw) return '';
  const match = raw.match(/(?:^|[#?&])team-invite=([^&\s#]+)/i);
  if (match) {
    let value = match[1];
    try {
      value = decodeURIComponent(value);
    } catch {
      // Keep the raw value when percent-decoding fails.
    }
    const token = value.trim();
    if (token) return token;
  }
  if (/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(raw)) return raw;
  return '';
}

/** Returns the origin of an absolute invite link, or an empty string for codes and relative hashes. */
export function getTeamInviteLinkOrigin(input: unknown): string {
  const raw = typeof input === 'string' ? input.trim() : '';
  if (!raw || !/^https?:\/\//i.test(raw) || !/team-invite=/i.test(raw)) return '';
  try {
    return new URL(raw).origin;
  } catch {
    return '';
  }
}

/**
 * Returns the relay URL carried by an invite link (`&relay=...`). Links for an
 * app and relay on different origins include it so the app knows where to connect.
 */
export function extractTeamInviteRelay(input: unknown): string {
  const raw = typeof input === 'string' ? input.trim() : '';
  if (!raw || !/team-invite=/i.test(raw)) return '';
  const match = raw.match(/(?:^|[#?&])relay=([^&\s#]+)/i);
  if (!match) return '';
  let value = match[1];
  try {
    value = decodeURIComponent(value);
  } catch {
    // Keep the raw value when percent-decoding fails.
  }
  const relay = normalizeTeamSyncServerUrl(value);
  return /^https?:\/\//i.test(relay) ? relay : '';
}

export function buildTeamInviteLink(appBaseUrl: string, token: string, relayUrl?: string): string {
  const base = normalizeTeamSyncServerUrl(appBaseUrl);
  const cleanToken = typeof token === 'string' ? token.trim() : '';
  if (!base || !cleanToken) return '';
  const relayCandidate = normalizeTeamSyncServerUrl(relayUrl);
  const relay = /^https?:\/\//i.test(relayCandidate) ? relayCandidate : '';
  const relayParam = relay && relay !== base ? `&relay=${encodeURIComponent(relay)}` : '';
  return `${base}/#team-invite=${encodeURIComponent(cleanToken)}${relayParam}`;
}

/** True when the saved invite token is scoped to the given project. */
export function teamInviteMatchesProject(
  config: Pick<TeamSyncConfig, 'inviteToken'> | null | undefined,
  projectId: string
): boolean {
  const pid = typeof projectId === 'string' ? projectId.trim() : '';
  const token = config && typeof config.inviteToken === 'string' ? config.inviteToken.trim() : '';
  if (!pid || !token) return false;
  return decodeTeamInviteToken(token)?.projectId === pid;
}

export interface TeamInviteRelayChoice {
  /** Relay URL to use when the invite does not name a different relay. */
  serverUrl: string;
  /** Relay named by the link that is not this app's hosted or saved relay. */
  untrustedRelay: string;
}

/**
 * Chooses the relay URL for an invite code or link. A URL carried by the invite
 * is trusted only when it matches the hosted relay or the saved relay URL, so a
 * crafted link cannot switch the app to another relay.
 */
export function resolveTeamInviteRelay(
  input: unknown,
  hostedRelayUrl: unknown,
  configuredServerUrl: unknown
): TeamInviteRelayChoice {
  const hosted = normalizeTeamSyncServerUrl(hostedRelayUrl);
  const configured = normalizeTeamSyncServerUrl(configuredServerUrl);
  const namedRelay = extractTeamInviteRelay(input) || getTeamInviteLinkOrigin(input);
  if (!namedRelay) return { serverUrl: hosted || configured, untrustedRelay: '' };
  if (namedRelay === hosted || namedRelay === configured) {
    return { serverUrl: namedRelay, untrustedRelay: '' };
  }
  return { serverUrl: '', untrustedRelay: namedRelay };
}

/** True when an invite token exists but its expiry is missing or in the past. */
export function isTeamInviteExpired(
  config: Pick<TeamSyncConfig, 'inviteToken' | 'inviteExpiresAt'> | null | undefined,
  now: number = Date.now()
): boolean {
  if (!config || !config.inviteToken) return false;
  const expiresAt = Number(config.inviteExpiresAt);
  return !Number.isFinite(expiresAt) || expiresAt <= now;
}

function markerStorageAvailable(): boolean {
  return typeof window !== 'undefined' && Boolean(window.localStorage);
}

export function buildTeamSyncMarkerKey(scope: TeamSyncMarkerScope): string {
  const serverUrl = normalizeTeamSyncServerUrl(scope?.serverUrl);
  const roomId = typeof scope?.roomId === 'string' ? scope.roomId.trim() : '';
  const projectId = typeof scope?.projectId === 'string' ? scope.projectId.trim() : '';
  if (!serverUrl || !roomId || !projectId) return '';
  return `${serverUrl}|${roomId}|${projectId}`;
}

function readTeamSyncMarkers(): Record<string, TeamSyncMarker> {
  if (!markerStorageAvailable()) return {};
  try {
    const raw = window.localStorage.getItem(TEAM_SYNC_MARKERS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const markers: Record<string, TeamSyncMarker> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue;
      const entry = value as Partial<TeamSyncMarker>;
      if (typeof entry.hash !== 'string' || !entry.hash) continue;
      markers[key] = {
        hash: entry.hash,
        at: typeof entry.at === 'string' && entry.at ? entry.at : '',
      };
    }
    return markers;
  } catch {
    return {};
  }
}

/** Last project hash accepted by the relay for this relay URL + room + project. */
export function loadTeamSyncMarker(scope: TeamSyncMarkerScope): TeamSyncMarker | null {
  const key = buildTeamSyncMarkerKey(scope);
  if (!markerStorageAvailable() || !key) return null;
  return readTeamSyncMarkers()[key] || null;
}

export function saveTeamSyncMarker(scope: TeamSyncMarkerScope, marker: TeamSyncMarker): void {
  if (!markerStorageAvailable()) return;
  const key = buildTeamSyncMarkerKey(scope);
  if (!key || !marker || typeof marker.hash !== 'string' || !marker.hash) return;
  try {
    const markers = readTeamSyncMarkers();
    markers[key] = { hash: marker.hash, at: marker.at || new Date().toISOString() };
    const keys = Object.keys(markers);
    if (keys.length > MAX_TEAM_SYNC_MARKERS) {
      keys.sort((a, b) => (Date.parse(markers[a].at) || 0) - (Date.parse(markers[b].at) || 0));
      for (const oldKey of keys.slice(0, keys.length - MAX_TEAM_SYNC_MARKERS)) {
        delete markers[oldKey];
      }
    }
    window.localStorage.setItem(TEAM_SYNC_MARKERS_STORAGE_KEY, JSON.stringify(markers));
  } catch {
    // Ignore quota and storage errors for sync markers.
  }
}

export function clearTeamSyncMarker(scope: TeamSyncMarkerScope): void {
  if (!markerStorageAvailable()) return;
  const key = buildTeamSyncMarkerKey(scope);
  if (!key) return;
  try {
    const markers = readTeamSyncMarkers();
    if (!(key in markers)) return;
    delete markers[key];
    if (Object.keys(markers).length === 0) {
      window.localStorage.removeItem(TEAM_SYNC_MARKERS_STORAGE_KEY);
    } else {
      window.localStorage.setItem(TEAM_SYNC_MARKERS_STORAGE_KEY, JSON.stringify(markers));
    }
  } catch {
    // Ignore storage errors.
  }
}

/** Saved external relay config while the client uses the built-in desktop relay. */
export function loadTeamHostingBackup(): TeamHostingBackup | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(TEAM_HOSTING_BACKUP_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TeamHostingBackup>;
    const localUrl = normalizeTeamSyncServerUrl(parsed.localUrl);
    if (!localUrl) return null;
    return {
      serverUrl: normalizeTeamSyncServerUrl(parsed.serverUrl),
      ...(typeof parsed.syncKey === 'string' && parsed.syncKey
        ? { syncKey: parsed.syncKey }
        : {}),
      localUrl,
    };
  } catch {
    return null;
  }
}

export function saveTeamHostingBackup(backup: TeamHostingBackup): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const localUrl = normalizeTeamSyncServerUrl(backup.localUrl);
    if (!localUrl) return;
    window.localStorage.setItem(
      TEAM_HOSTING_BACKUP_STORAGE_KEY,
      JSON.stringify({
        serverUrl: normalizeTeamSyncServerUrl(backup.serverUrl),
        ...(backup.syncKey ? { syncKey: backup.syncKey } : {}),
        localUrl,
      })
    );
  } catch {
    // Ignore quota errors for lightweight sync settings.
  }
}

export function clearTeamHostingBackup(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(TEAM_HOSTING_BACKUP_STORAGE_KEY);
  } catch {
    // Ignore storage removal errors.
  }
}

/** True only when a remote snapshot belongs to the project currently open locally. */
export function isRemoteTeamPayloadForProject(
  payload: Pick<TeamProjectStatePayload, 'projectId' | 'metadata'>,
  localProjectId: string
): boolean {
  const remoteId = (payload.projectId || payload.metadata?.id || '').trim();
  const localId = localProjectId.trim();
  return Boolean(localId) && remoteId === localId;
}

/** Scopes a user-visible room name to one project so different projects never share relay state. */
export function buildScopedTeamRoomId(roomId: string, projectId: string): string {
  const base = roomId.trim() || 'main';
  const pid = projectId.trim();
  return pid ? `${base}::${pid}` : base;
}

export function isValidTeamProjectState(value: unknown): value is TeamProjectStatePayload {
  if (!value || typeof value !== 'object') return false;
  const payload = value as Partial<TeamProjectStatePayload>;
  return (
    typeof payload.clientId === 'string' &&
    Boolean(payload.metadata) &&
    typeof payload.metadata === 'object' &&
    typeof payload.metadata?.name === 'string' &&
    Array.isArray(payload.sheets) &&
    payload.sheets.length > 0 &&
    typeof payload.hash === 'string'
  );
}

export function validateTeamProjectStatePayload(raw: unknown): TeamProjectStatePayload | null {
  if (!isValidTeamProjectState(raw)) return null;
  const payload = raw as TeamProjectStatePayload;
  let library: TeamLibrarySnapshot | undefined;
  if (payload.library !== undefined) {
    const normalized = normalizeTeamLibrarySnapshot(payload.library);
    if (!normalized) return null;
    library = normalized;
  }
  if (payload.hash !== hashProjectState(payload.metadata, payload.sheets, library)) {
    return null;
  }
  return {
    clientId: payload.clientId,
    fromName: typeof payload.fromName === 'string' && payload.fromName.trim() ? payload.fromName : 'Teammate',
    role: normalizeTeamRole(payload.role),
    projectId: typeof payload.projectId === 'string' ? payload.projectId : payload.metadata.id || '',
    activeSheetId: typeof payload.activeSheetId === 'string' ? payload.activeSheetId : '',
    metadata: payload.metadata,
    sheets: payload.sheets,
    ...(library ? { library } : {}),
    hash: payload.hash,
    sentAt: typeof payload.sentAt === 'string' ? payload.sentAt : new Date().toISOString(),
  };
}

function formatTeamMergeSummary(summary: MergeResultSummary): string {
  const parts: string[] = [];
  if (summary.sheetsAdded > 0) parts.push(`${summary.sheetsAdded} new sheet${summary.sheetsAdded === 1 ? '' : 's'}`);
  if (summary.sheetsMerged > 0) parts.push(`${summary.sheetsMerged} sheet${summary.sheetsMerged === 1 ? '' : 's'} updated`);
  if (summary.devicesAdded > 0) parts.push(`${summary.devicesAdded} device${summary.devicesAdded === 1 ? '' : 's'} added`);
  if (summary.devicesUpdated > 0) parts.push(`${summary.devicesUpdated} device${summary.devicesUpdated === 1 ? '' : 's'} updated`);
  if (summary.cablesAdded > 0) parts.push(`${summary.cablesAdded} cable${summary.cablesAdded === 1 ? '' : 's'} added`);
  if (summary.cablesUpdated > 0) parts.push(`${summary.cablesUpdated} cable${summary.cablesUpdated === 1 ? '' : 's'} updated`);
  if (summary.annotationsAdded + summary.annotationsUpdated > 0) {
    parts.push(`${summary.annotationsAdded + summary.annotationsUpdated} review note${summary.annotationsAdded + summary.annotationsUpdated === 1 ? '' : 's'}`);
  }
  if (summary.revisionsAdded > 0) parts.push(`${summary.revisionsAdded} revision${summary.revisionsAdded === 1 ? '' : 's'}`);
  if (summary.titleBlockUpdated) parts.push('title block updated');
  if (summary.signOffUpdated) parts.push('sign-off updated');
  if (summary.fieldTestPlanUpdated) parts.push('field test plan updated');
  return parts.length > 0 ? parts.join(', ') : 'Project data merged';
}

/**
 * Merges a teammate's project snapshot into the local project with the same
 * smart JSON merge used for offline file sharing. Local project identity is kept.
 */
export function mergeTeamProjectState(
  currentSheets: CanvasSheet[],
  currentMetadata: ProjectMetadata,
  remoteSheets: CanvasSheet[],
  remoteMetadata: ProjectMetadata
): RemoteMergeResult {
  const beforeHash = createProjectSnapshotHash(currentMetadata, currentSheets);
  const analysis = analyzeProjectMerge(
    currentSheets,
    currentMetadata,
    remoteSheets,
    remoteMetadata
  );
  // Team sync policy differs from manual JSON import: adopt a teammate's title-block
  // edit when their metadata change is newer (legacy snapshots without timestamps
  // adopt the incoming title block when it differs).
  const currentMetaAt = currentMetadata.metadataUpdatedAt || '';
  const remoteMetaAt = remoteMetadata.metadataUpdatedAt || '';
  const adoptRemoteTitleBlock = remoteMetaAt ? remoteMetaAt > currentMetaAt : !currentMetaAt;
  const merged = applyProjectMerge(
    currentSheets,
    currentMetadata,
    remoteSheets,
    remoteMetadata,
    {
      sheetActions: analysis.defaultSheetActions,
      mergeRevisions: analysis.defaultMergeRevisions,
      updateTitleBlock:
        adoptRemoteTitleBlock && analysis.metadataDiff.titleBlockFieldsChanged.length > 0,
      adoptSignOff: analysis.defaultAdoptSignOff,
    }
  );
  merged.metadata.id = currentMetadata.id;
  if (merged.summary.titleBlockUpdated && remoteMetaAt) {
    merged.metadata.metadataUpdatedAt = remoteMetaAt;
  }

  // Project-level estimating data has its own timestamp; take the newer copy.
  const currentBomAt = currentMetadata.bomEstimating?.updatedAt || '';
  const remoteBomAt = remoteMetadata.bomEstimating?.updatedAt || '';
  let bomAdopted = false;
  if (remoteMetadata.bomEstimating && remoteBomAt > currentBomAt) {
    merged.metadata.bomEstimating = JSON.parse(JSON.stringify(remoteMetadata.bomEstimating));
    bomAdopted = true;
  }

  // Adopt the incoming location map when the local project has none, when the remote
  // map has a newer edit timestamp, or for legacy maps without timestamps that differ.
  let layoutAdopted = false;
  const currentLayout = currentMetadata.physicalLayout;
  const remoteLayout = remoteMetadata.physicalLayout;
  if (remoteLayout) {
    const currentLayoutAt = currentLayout?.updatedAt || '';
    const remoteLayoutAt = remoteLayout.updatedAt || '';
    const shouldAdoptLayout =
      !currentLayout ||
      (remoteLayoutAt
        ? remoteLayoutAt > currentLayoutAt
        : !currentLayoutAt && JSON.stringify(remoteLayout) !== JSON.stringify(currentLayout));
    if (shouldAdoptLayout && JSON.stringify(remoteLayout) !== JSON.stringify(currentLayout)) {
      merged.metadata.physicalLayout = JSON.parse(JSON.stringify(remoteLayout));
      layoutAdopted = true;
    }
  }

  // applyProjectMerge normalizes sheets even when every sheet is skipped. Treat a
  // normalization-only result as unchanged so sync does not echo states back and forth.
  const summary = merged.summary;
  const meaningfulMerge =
    summary.sheetsAdded +
      summary.sheetsMerged +
      summary.sheetsReplaced +
      summary.devicesAdded +
      summary.devicesUpdated +
      summary.cablesAdded +
      summary.cablesUpdated +
      summary.symbolsAdded +
      summary.annotationsAdded +
      summary.annotationsUpdated +
      summary.revisionsAdded >
      0 ||
    summary.titleBlockUpdated ||
    summary.signOffUpdated ||
    summary.fieldTestPlanUpdated;

  const afterHash = createProjectSnapshotHash(merged.metadata, merged.sheets);
  if (!meaningfulMerge && !bomAdopted && !layoutAdopted) {
    return {
      sheets: currentSheets,
      metadata: currentMetadata,
      changed: false,
      summaryText: '',
      summary,
    };
  }
  if (!bomAdopted && !layoutAdopted && beforeHash === afterHash) {
    return {
      sheets: currentSheets,
      metadata: currentMetadata,
      changed: false,
      summaryText: '',
      summary,
    };
  }

  const parts: string[] = [];
  if (meaningfulMerge) parts.push(formatTeamMergeSummary(summary));
  if (bomAdopted) parts.push('BOM estimate updated');
  if (layoutAdopted) parts.push('Location map added');
  return {
    sheets: merged.sheets,
    metadata: merged.metadata,
    changed: true,
    summaryText: parts.join(', '),
    summary,
  };
}
