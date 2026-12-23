import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CanvasSheet, ProjectMetadata, TeamLibrarySnapshot } from '../types/cad';
import { getDesktopBridge } from '../utils/desktopWindow';
import type { TeamRelayStatus } from '../utils/desktopWindow';
import {
  TEAM_PRESENCE_CHANNEL,
  TEAM_SYNC_CHANNEL,
  TeamHostingBackup,
  TeamIdentity,
  TeamPeer,
  TeamPresencePayload,
  TeamProjectStatePayload,
  TeamSyncConfig,
  TeamRole,
  buildScopedTeamRoomId,
  canRolePushState,
  clearTeamHostingBackup,
  getDefaultTeamSyncServerUrl,
  hashProjectState,
  isHostedTeamRelayUrl,
  loadTeamHostingBackup,
  loadTeamIdentity,
  loadTeamSyncConfig,
  normalizeTeamRole,
  normalizeTeamSyncServerUrl,
  saveTeamHostingBackup,
  saveTeamIdentity,
  saveTeamSyncConfig,
  validateTeamProjectStatePayload,
} from '../utils/teamWorkspace';

export type TeamCloudStatus = 'offline' | 'connecting' | 'connected' | 'error';

interface UseTeamWorkspaceOptions {
  projectName: string;
  activeSheetId: string;
  activeSheetLabel: string;
  metadata: ProjectMetadata;
  sheets: CanvasSheet[];
  /** Shared device library snapshot (custom templates and installed vendor packs). */
  library?: TeamLibrarySnapshot;
  /** Apply a validated remote snapshot. Returns true when local project content changed. */
  onRemoteMerge: (remote: TeamProjectStatePayload) => boolean;
}

export interface TeamHostRelayInfo {
  running: boolean;
  port: number | null;
  localUrl: string;
  primaryUrl: string;
  shareUrls: string[];
  keyRequired: boolean;
  usedFallbackPort: boolean;
  requestedPort: number | null;
}

export interface UseTeamWorkspaceResult {
  identity: TeamIdentity;
  updateIdentity: (patch: Partial<Pick<TeamIdentity, 'name' | 'role' | 'color'>>) => void;
  syncConfig: TeamSyncConfig;
  updateSyncConfig: (patch: Partial<TeamSyncConfig>) => void;
  cloudStatus: TeamCloudStatus;
  cloudError: string | null;
  connectCloud: () => void;
  disconnectCloud: () => void;
  peers: TeamPeer[];
  onlineCount: number;
  lastSyncedAt: string | null;
  syncNotice: string | null;
  clearSyncNotice: () => void;
  pushNow: () => Promise<boolean>;
  /** Pulls relay state. Returns false when the relay request or payload failed. */
  pullNow: () => Promise<boolean>;
  /** True when the desktop bridge can host a built-in relay. */
  hostRelaySupported: boolean;
  hostRelay: TeamHostRelayInfo;
  hostRelayBusy: boolean;
  hostRelayError: string | null;
  startHostingRelay: (key?: string) => Promise<boolean>;
  stopHostingRelay: () => Promise<void>;
  /** Default hosted relay URL for this build or runtime host, if configured. */
  hostedRelayUrl: string;
  isUsingHostedRelay: boolean;
  useHostedRelay: () => void;
}

const EMPTY_HOST_RELAY: TeamHostRelayInfo = {
  running: false,
  port: null,
  localUrl: '',
  primaryUrl: '',
  shareUrls: [],
  keyRequired: false,
  usedFallbackPort: false,
  requestedPort: null,
};

function hostRelayInfoFromStatus(status: TeamRelayStatus): TeamHostRelayInfo {
  const localUrl = normalizeTeamSyncServerUrl(status.localUrl);
  const shareUrls = Array.isArray(status.shareUrls)
    ? status.shareUrls.map((url) => normalizeTeamSyncServerUrl(url)).filter(Boolean)
    : [];
  return {
    running: Boolean(status.running),
    port: typeof status.port === 'number' ? status.port : null,
    localUrl,
    primaryUrl: normalizeTeamSyncServerUrl(status.primaryUrl) || shareUrls[0] || localUrl,
    shareUrls,
    keyRequired: Boolean(status.keyRequired),
    usedFallbackPort: Boolean(status.usedFallbackPort),
    requestedPort: typeof status.requestedPort === 'number' ? status.requestedPort : null,
  };
}

function buildRoomBase(serverUrl: string, roomId: string, projectId: string): string {
  return `${normalizeTeamSyncServerUrl(serverUrl)}/rooms/${encodeURIComponent(
    buildScopedTeamRoomId(roomId, projectId)
  )}`;
}

function authHeaders(syncKey?: string): Record<string, string> {
  return syncKey && syncKey.trim() ? { 'X-Team-Key': syncKey.trim() } : {};
}

function peerFromPresence(
  raw: Partial<TeamPresencePayload>,
  source: 'local' | 'cloud'
): TeamPeer | null {
  if (!raw || typeof raw.clientId !== 'string' || !raw.clientId) return null;
  return {
    clientId: raw.clientId,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 40) : 'Team Member',
    role: normalizeTeamRole(raw.role),
    color: typeof raw.color === 'string' && raw.color ? raw.color : '#38bdf8',
    projectId: typeof raw.projectId === 'string' ? raw.projectId : '',
    projectName: typeof raw.projectName === 'string' ? raw.projectName : undefined,
    sheetLabel: typeof raw.sheetLabel === 'string' ? raw.sheetLabel : undefined,
    lastSeen: typeof raw.lastSeen === 'number' && raw.lastSeen > 0 ? raw.lastSeen : Date.now(),
    source,
  };
}

export function useTeamWorkspace({
  projectName,
  activeSheetId,
  activeSheetLabel,
  metadata,
  sheets,
  library,
  onRemoteMerge,
}: UseTeamWorkspaceOptions): UseTeamWorkspaceResult {
  const initialConfig = useMemo(() => loadTeamSyncConfig(), []);
  const initialHostingBackup = useMemo(() => loadTeamHostingBackup(), []);
  const hostedRelayUrl = useMemo(() => getDefaultTeamSyncServerUrl(), []);
  const desktopBridge = useMemo(() => getDesktopBridge(), []);
  const desktopBridgeRef = useRef(desktopBridge);
  desktopBridgeRef.current = desktopBridge;
  const hostRelaySupported = Boolean(
    desktopBridge?.startTeamRelay &&
      desktopBridge?.stopTeamRelay &&
      desktopBridge?.getTeamRelayStatus
  );
  // If the last session saved the built-in relay URL, wait for the bridge status
  // before connecting so a stopped desktop relay is never retried on launch.
  const pendingHostReconnect = Boolean(
    initialHostingBackup &&
      normalizeTeamSyncServerUrl(initialHostingBackup.localUrl) ===
        normalizeTeamSyncServerUrl(initialConfig.serverUrl)
  );
  const autoConnectInitial = Boolean(
    initialConfig.serverUrl &&
      initialConfig.roomId &&
      initialConfig.enabled !== false &&
      !pendingHostReconnect
  );
  const [identity, setIdentity] = useState<TeamIdentity>(() => loadTeamIdentity());
  const [syncConfig, setSyncConfig] = useState<TeamSyncConfig>(initialConfig);
  const [cloudEnabled, setCloudEnabled] = useState<boolean>(autoConnectInitial);
  const [cloudSession, setCloudSession] = useState(0);
  const [cloudStatus, setCloudStatus] = useState<TeamCloudStatus>(autoConnectInitial
    ? 'connecting'
    : 'offline');
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [hostRelay, setHostRelay] = useState<TeamHostRelayInfo>(EMPTY_HOST_RELAY);
  const hostRelayRef = useRef(hostRelay);
  hostRelayRef.current = hostRelay;
  const [hostRelayBusy, setHostRelayBusy] = useState(false);
  const [hostRelayError, setHostRelayError] = useState<string | null>(null);
  const [localPeers, setLocalPeers] = useState<Record<string, TeamPeer>>({});
  const [cloudPeers, setCloudPeers] = useState<Record<string, TeamPeer>>({});
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  const projectId = metadata.id;
  const projectIdRef = useRef(projectId);
  projectIdRef.current = projectId;
  const presenceChannelRef = useRef<BroadcastChannel | null>(null);
  const syncChannelRef = useRef<BroadcastChannel | null>(null);
  const identityRef = useRef(identity);
  identityRef.current = identity;
  const configRef = useRef(syncConfig);
  configRef.current = syncConfig;
  const cloudStatusRef = useRef(cloudStatus);
  cloudStatusRef.current = cloudStatus;
  const cloudEnabledRef = useRef(cloudEnabled);
  cloudEnabledRef.current = cloudEnabled;
  const payloadRef = useRef({ metadata, sheets, activeSheetId, library });
  payloadRef.current = { metadata, sheets, activeSheetId, library };
  const projectNameRef = useRef(projectName);
  projectNameRef.current = projectName;
  const sheetLabelRef = useRef(activeSheetLabel);
  sheetLabelRef.current = activeSheetLabel;
  const onRemoteMergeRef = useRef(onRemoteMerge);
  onRemoteMergeRef.current = onRemoteMerge;
  const lastPresenceSentRef = useRef(0);

  const currentHash = useMemo(
    () => hashProjectState(metadata, sheets, library),
    [metadata, sheets, library]
  );
  const hashRef = useRef(currentHash);
  hashRef.current = currentHash;
  const lastPushedHashRef = useRef(currentHash);
  const suppressHashRef = useRef<string | null>(null);
  const lastRemoteHashRef = useRef<string | null>(null);
  const initialHashRef = useRef(currentHash);

  /**
   * Single gate for remote snapshots from BroadcastChannel, SSE, and manual pull.
   * Rejects snapshots from another project, self echoes, and duplicate hashes.
   */
  const applyRemotePayload = useCallback(
    (payload: TeamProjectStatePayload): 'ignored' | 'merged' | 'in-sync' => {
      if (payload.clientId === identityRef.current.clientId) return 'ignored';
      if ((payload.projectId || payload.metadata?.id || '') !== projectIdRef.current) {
        return 'ignored';
      }
      const localHash = hashRef.current;
      if (payload.hash === localHash) {
        lastPushedHashRef.current = localHash;
        return 'in-sync';
      }
      if (payload.hash === lastRemoteHashRef.current) return 'ignored';
      lastRemoteHashRef.current = payload.hash;
      suppressHashRef.current = payload.hash;
      const changed = onRemoteMergeRef.current(payload);
      setLastSyncedAt(new Date().toISOString());
      if (changed) {
        setSyncNotice(`Merged changes from ${payload.fromName || 'teammate'}.`);
        return 'merged';
      }
      suppressHashRef.current = null;
      return 'in-sync';
    },
    []
  );

  const buildPresencePayload = useCallback((): TeamPresencePayload => {
    const current = identityRef.current;
    return {
      clientId: current.clientId,
      name: current.name,
      role: current.role,
      color: current.color,
      projectId: payloadRef.current.metadata.id,
      projectName: projectNameRef.current,
      sheetLabel: sheetLabelRef.current,
      lastSeen: Date.now(),
    };
  }, []);

  const broadcastPresence = useCallback(() => {
    const payload = buildPresencePayload();
    lastPresenceSentRef.current = Date.now();
    try {
      presenceChannelRef.current?.postMessage({ type: 'presence', payload });
    } catch {
      // Ignore channel errors.
    }
    if (cloudEnabledRef.current && cloudStatusRef.current === 'connected' && configRef.current.serverUrl) {
      const base = buildRoomBase(
        configRef.current.serverUrl,
        configRef.current.roomId,
        payloadRef.current.metadata.id
      );
      void fetch(`${base}/presence`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders(configRef.current.syncKey),
        },
        body: JSON.stringify(payload),
      }).catch(() => {});
    }
  }, [buildPresencePayload]);

  // Local BroadcastChannel presence + live state exchange between browser tabs.
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const presenceChannel = new BroadcastChannel(TEAM_PRESENCE_CHANNEL);
    const syncChannel = new BroadcastChannel(TEAM_SYNC_CHANNEL);
    presenceChannelRef.current = presenceChannel;
    syncChannelRef.current = syncChannel;

    const handlePresenceMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; payload?: Partial<TeamPresencePayload> };
      if (!data || data.type !== 'presence' || !data.payload) return;
      if (data.payload.clientId === identityRef.current.clientId) return;
      const peer = peerFromPresence(data.payload, 'local');
      if (!peer) return;
      if (peer.projectId && projectIdRef.current && peer.projectId !== projectIdRef.current) return;
      setLocalPeers((prev) => {
        const isNew = !prev[peer.clientId];
        if (isNew && Date.now() - lastPresenceSentRef.current > 1500) {
          window.setTimeout(() => broadcastPresence(), 0);
        }
        return { ...prev, [peer.clientId]: peer };
      });
    };

    const handleSyncMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; payload?: unknown };
      if (!data || data.type !== 'state') return;
      const payload = validateTeamProjectStatePayload(data.payload);
      if (!payload) return;
      applyRemotePayload(payload);
    };

    presenceChannel.onmessage = handlePresenceMessage;
    syncChannel.onmessage = handleSyncMessage;

    const pruneTimer = window.setInterval(() => {
      const cutoff = Date.now() - 12000;
      setLocalPeers((prev) => {
        let changed = false;
        const next: Record<string, TeamPeer> = {};
        for (const [id, peer] of Object.entries(prev)) {
          if (peer.lastSeen >= cutoff) next[id] = peer;
          else changed = true;
        }
        return changed ? next : prev;
      });
    }, 4000);

    broadcastPresence();

    return () => {
      window.clearInterval(pruneTimer);
      presenceChannel.close();
      syncChannel.close();
      presenceChannelRef.current = null;
      syncChannelRef.current = null;
    };
  }, [applyRemotePayload, broadcastPresence]);

  // Presence heartbeat reacts to name, role, project, and sheet changes.
  useEffect(() => {
    broadcastPresence();
    const timer = window.setInterval(() => broadcastPresence(), 4000);
    return () => window.clearInterval(timer);
  }, [identity, projectId, projectName, activeSheetLabel, broadcastPresence]);

  // Reconcile the built-in relay with the main process on mount and reload.
  useEffect(() => {
    if (!hostRelaySupported) return;
    const bridge = desktopBridgeRef.current;
    if (!bridge?.getTeamRelayStatus) return;
    let cancelled = false;

    const restorePreviousConfigIfNeeded = (backup: TeamHostingBackup | null) => {
      const config = configRef.current;
      const usingBuiltInUrl =
        Boolean(backup) &&
        normalizeTeamSyncServerUrl(config.serverUrl) ===
          normalizeTeamSyncServerUrl(backup?.localUrl);
      if (backup && usingBuiltInUrl) {
        const restored: TeamSyncConfig = {
          ...config,
          serverUrl: backup.serverUrl,
          syncKey: backup.syncKey || '',
          enabled: false,
        };
        configRef.current = restored;
        saveTeamSyncConfig(restored);
        setSyncConfig(restored);
        setCloudEnabled(false);
        setCloudStatus('offline');
        setCloudError(null);
        setCloudPeers({});
      }
      clearTeamHostingBackup();
    };

    void bridge
      .getTeamRelayStatus()
      .then((status) => {
        if (cancelled) return;
        if (status?.running) {
          const info = hostRelayInfoFromStatus(status);
          setHostRelay(info);
          const config = configRef.current;
          const matchesBuiltInUrl =
            Boolean(info.localUrl) &&
            normalizeTeamSyncServerUrl(config.serverUrl) === info.localUrl;
          if (
            matchesBuiltInUrl &&
            !cloudEnabledRef.current &&
            config.enabled !== false
          ) {
            setCloudEnabled(true);
            setCloudStatus('connecting');
            setCloudError(null);
            setCloudSession((count) => count + 1);
          }
          return;
        }
        if (hostRelayRef.current.running) return;
        restorePreviousConfigIfNeeded(loadTeamHostingBackup());
      })
      .catch(() => {
        if (cancelled || hostRelayRef.current.running) return;
        restorePreviousConfigIfNeeded(loadTeamHostingBackup());
      });
    return () => {
      cancelled = true;
    };
  }, [hostRelaySupported]);

  // Optional cloud relay connection over Server-Sent Events.
  useEffect(() => {
    if (!cloudEnabled || !syncConfig.serverUrl.trim() || !syncConfig.roomId.trim()) {
      setCloudStatus('offline');
      setCloudPeers({});
      return;
    }
    if (typeof EventSource === 'undefined') {
      setCloudStatus('error');
      setCloudError('This browser does not support live server events.');
      return;
    }

    const base = buildRoomBase(syncConfig.serverUrl, syncConfig.roomId, metadata.id);
    const params = new URLSearchParams({
      clientId: identity.clientId,
      name: identity.name,
      role: identity.role,
      color: identity.color,
      projectId: metadata.id,
      projectName: projectNameRef.current,
      sheet: sheetLabelRef.current,
    });
    if (syncConfig.syncKey && syncConfig.syncKey.trim()) {
      params.set('key', syncConfig.syncKey.trim());
    }
    setCloudStatus('connecting');
    setCloudError(null);

    let es: EventSource;
    try {
      es = new EventSource(`${base}/events?${params.toString()}`);
    } catch (error) {
      setCloudStatus('error');
      setCloudError(error instanceof Error ? error.message : 'Could not open sync connection.');
      return;
    }

    let readyPushTimer: number | null = null;
    let isReady = false;

    es.onopen = () => {
      setCloudStatus('connected');
      setCloudError(null);
    };

    // The relay emits "ready" only after its initial state event, so the initial
    // remote state is merged before we push anything back on (re)connect.
    const handleReady = () => {
      if (isReady) return;
      isReady = true;
      setCloudStatus('connected');
      setCloudError(null);
      if (configRef.current.autoSync && canRolePushState(identityRef.current.role)) {
        readyPushTimer = window.setTimeout(() => {
          void pushStateRef.current(true);
        }, 120);
      }
    };

    es.onerror = () => {
      isReady = false;
      if (readyPushTimer !== null) {
        window.clearTimeout(readyPushTimer);
        readyPushTimer = null;
      }
      setCloudStatus('error');
      setCloudError('Cannot reach the team relay. Retrying automatically...');
    };

    const handlePresence = (event: MessageEvent<string>) => {
      try {
        const data = JSON.parse(event.data) as { peers?: Partial<TeamPresencePayload>[] };
        if (!Array.isArray(data.peers)) return;
        const next: Record<string, TeamPeer> = {};
        for (const raw of data.peers) {
          const peer = peerFromPresence(raw, 'cloud');
          if (
            peer &&
            peer.clientId !== identityRef.current.clientId &&
            (!peer.projectId || !projectIdRef.current || peer.projectId === projectIdRef.current)
          ) {
            next[peer.clientId] = peer;
          }
        }
        setCloudPeers(next);
      } catch {
        // Ignore malformed presence payload.
      }
    };

    const handleState = (event: MessageEvent<string>) => {
      try {
        const raw = JSON.parse(event.data);
        const payload = validateTeamProjectStatePayload(raw);
        if (!payload) return;
        applyRemotePayload(payload);
      } catch {
        // Ignore malformed state payload.
      }
    };

    es.addEventListener('presence', handlePresence as EventListener);
    es.addEventListener('state', handleState as EventListener);
    es.addEventListener('ready', handleReady as EventListener);

    return () => {
      if (readyPushTimer !== null) window.clearTimeout(readyPushTimer);
      es.removeEventListener('presence', handlePresence as EventListener);
      es.removeEventListener('state', handleState as EventListener);
      es.removeEventListener('ready', handleReady as EventListener);
      es.close();
    };
  }, [
    cloudEnabled,
    syncConfig.serverUrl,
    syncConfig.roomId,
    syncConfig.syncKey,
    identity.clientId,
    identity.name,
    identity.role,
    identity.color,
    metadata.id,
    applyRemotePayload,
    cloudSession,
  ]);

  const pushState = useCallback(async (force: boolean = false): Promise<boolean> => {
    const localIdentity = identityRef.current;
    if (!canRolePushState(localIdentity.role)) return false;
    const h = hashRef.current;
    if (!force && h === lastPushedHashRef.current) return false;
    const current = payloadRef.current;
    const payload: TeamProjectStatePayload = {
      clientId: localIdentity.clientId,
      fromName: localIdentity.name,
      role: localIdentity.role,
      projectId: current.metadata.id,
      activeSheetId: current.activeSheetId,
      metadata: current.metadata,
      sheets: current.sheets,
      ...(current.library ? { library: current.library } : {}),
      hash: h,
      sentAt: new Date().toISOString(),
    };

    const previousPushed = lastPushedHashRef.current;
    lastPushedHashRef.current = h;

    try {
      syncChannelRef.current?.postMessage({ type: 'state', payload });
    } catch {
      // Local tab sync is best-effort.
    }

    if (
      cloudEnabledRef.current &&
      cloudStatusRef.current === 'connected' &&
      configRef.current.serverUrl.trim()
    ) {
      const base = buildRoomBase(
        configRef.current.serverUrl,
        configRef.current.roomId,
        current.metadata.id
      );
      try {
        const response = await fetch(`${base}/state`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...authHeaders(configRef.current.syncKey),
          },
          body: JSON.stringify(payload),
        });
        if (!response.ok) {
          const text = await response.text().catch(() => '');
          throw new Error(text || `Relay rejected the update (${response.status}).`);
        }
        setCloudError(null);
      } catch (error) {
        lastPushedHashRef.current = previousPushed;
        setCloudError(
          `Could not push changes to the team relay: ${
            error instanceof Error ? error.message : 'network error'
          }`
        );
        return false;
      }
    }

    setLastSyncedAt(new Date().toISOString());
    return true;
  }, []);

  const pushStateRef = useRef(pushState);
  pushStateRef.current = pushState;

  // Debounced push of local edits when auto-sync is enabled.
  useEffect(() => {
    if (!syncConfig.autoSync) return;
    if (currentHash === lastPushedHashRef.current) return;
    if (suppressHashRef.current) {
      const incomingHash = suppressHashRef.current;
      suppressHashRef.current = null;
      if (currentHash === incomingHash) {
        lastPushedHashRef.current = currentHash;
        return;
      }
    }
    const timer = window.setTimeout(() => {
      void pushState(false);
    }, 550);
    return () => window.clearTimeout(timer);
  }, [currentHash, syncConfig.autoSync, pushState]);

  const pullNow = useCallback(async (): Promise<boolean> => {
    if (!syncConfig.serverUrl.trim() || !syncConfig.roomId.trim()) return false;
    const base = buildRoomBase(syncConfig.serverUrl, syncConfig.roomId, projectIdRef.current);
    try {
      const response = await fetch(`${base}/state`, {
        headers: { ...authHeaders(syncConfig.syncKey) },
      });
      if (!response.ok) throw new Error(`Relay returned ${response.status}.`);
      const data = (await response.json()) as { state?: unknown };
      if (!data?.state) {
        setCloudError(null);
        return true;
      }
      const payload = validateTeamProjectStatePayload(data.state);
      if (!payload) {
        setCloudError('The relay returned an invalid project state.');
        return false;
      }
      if (payload.clientId === identityRef.current.clientId) return true;
      if ((payload.projectId || payload.metadata?.id || '') !== projectIdRef.current) {
        setCloudError('The relay state belongs to a different project.');
        return false;
      }
      const outcome = applyRemotePayload(payload);
      if (outcome !== 'merged') {
        setSyncNotice('Already up to date with the team relay.');
      }
      setCloudError(null);
      return true;
    } catch (error) {
      setCloudError(
        `Could not pull team updates: ${error instanceof Error ? error.message : 'network error'}`
      );
      return false;
    }
  }, [syncConfig.serverUrl, syncConfig.roomId, syncConfig.syncKey, applyRemotePayload]);

  const updateIdentity = useCallback(
    (patch: Partial<Pick<TeamIdentity, 'name' | 'role' | 'color'>>) => {
      setIdentity((prev) => {
        const next: TeamIdentity = {
          ...prev,
          ...(patch.name !== undefined ? { name: patch.name.slice(0, 40) || prev.name } : {}),
          ...(patch.role !== undefined ? { role: normalizeTeamRole(patch.role) } : {}),
          ...(patch.color !== undefined ? { color: patch.color } : {}),
        };
        saveTeamIdentity(next);
        return next;
      });
    },
    []
  );

  const updateSyncConfig = useCallback((patch: Partial<TeamSyncConfig>) => {
    const prev = configRef.current;
    const nextServerUrl =
      patch.serverUrl !== undefined
        ? normalizeTeamSyncServerUrl(patch.serverUrl)
        : prev.serverUrl;
    const next: TeamSyncConfig = {
      ...prev,
      ...(patch.serverUrl !== undefined ? { serverUrl: nextServerUrl } : {}),
      ...(patch.roomId !== undefined ? { roomId: patch.roomId.slice(0, 60) } : {}),
      ...(patch.autoSync !== undefined ? { autoSync: patch.autoSync } : {}),
      ...(patch.syncKey !== undefined ? { syncKey: patch.syncKey } : {}),
      ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
    };
    if (patch.serverUrl !== undefined) {
      const backup = loadTeamHostingBackup();
      if (backup) {
        const wasBuiltIn = normalizeTeamSyncServerUrl(prev.serverUrl) === backup.localUrl;
        const isBuiltIn = nextServerUrl === backup.localUrl;
        if (wasBuiltIn && !isBuiltIn) clearTeamHostingBackup();
      }
    }
    configRef.current = next;
    saveTeamSyncConfig(next);
    setSyncConfig(next);
  }, []);

  const connectCloud = useCallback(() => {
    if (!configRef.current.serverUrl.trim()) {
      updateSyncConfig({ enabled: false });
      setCloudEnabled(false);
      setCloudStatus('offline');
      setCloudError(
        'Enter a relay URL first. In the desktop app, use Start Hosting. Or run the included relay with npm run team:sync.'
      );
      return;
    }
    updateSyncConfig({ enabled: true });
    setCloudEnabled(true);
    setCloudStatus('connecting');
    setCloudError(null);
    setCloudSession((count) => count + 1);
  }, [updateSyncConfig]);

  const disconnectCloud = useCallback(() => {
    updateSyncConfig({ enabled: false });
    setCloudEnabled(false);
    setCloudStatus('offline');
    setCloudError(null);
    setCloudPeers({});
  }, [updateSyncConfig]);

  const useHostedRelay = useCallback(() => {
    if (!hostedRelayUrl) return;
    updateSyncConfig({ serverUrl: hostedRelayUrl, enabled: true });
    setCloudEnabled(true);
    setCloudStatus('connecting');
    setCloudError(null);
    setCloudSession((count) => count + 1);
  }, [hostedRelayUrl, updateSyncConfig]);

  const startHostingRelay = useCallback(async (key: string = ''): Promise<boolean> => {
    const bridge = desktopBridgeRef.current;
    if (!bridge?.startTeamRelay) {
      setHostRelayError('Built-in hosting is available in the desktop app.');
      return false;
    }
    const cleanKey = typeof key === 'string' ? key.trim().slice(0, 128) : '';
    setHostRelayBusy(true);
    setHostRelayError(null);
    try {
      const status = await bridge.startTeamRelay(cleanKey ? { key: cleanKey } : {});
      if (!status?.ok || !status.running) {
        setHostRelayError(status?.error || 'Could not start the built-in relay.');
        return false;
      }
      const info = hostRelayInfoFromStatus(status);
      if (!info.localUrl) {
        setHostRelayError('The built-in relay did not return a local URL.');
        return false;
      }
      setHostRelay(info);
      hostRelayRef.current = info;
      const current = configRef.current;
      const currentUrl = normalizeTeamSyncServerUrl(current.serverUrl);
      const existingBackup = loadTeamHostingBackup();
      if (currentUrl !== info.localUrl) {
        // Keep the user's external relay config so Stop Hosting can restore it.
        saveTeamHostingBackup({
          serverUrl: current.serverUrl,
          ...(current.syncKey ? { syncKey: current.syncKey } : {}),
          localUrl: info.localUrl,
        });
      } else if (!existingBackup) {
        // The user typed the local relay URL manually; do not restore it later.
        saveTeamHostingBackup({ serverUrl: '', localUrl: info.localUrl });
      }
      const effectiveKey = cleanKey || (info.keyRequired ? current.syncKey || '' : '');
      const nextConfig: TeamSyncConfig = {
        ...current,
        serverUrl: info.localUrl,
        syncKey: effectiveKey,
        enabled: true,
      };
      configRef.current = nextConfig;
      saveTeamSyncConfig(nextConfig);
      setSyncConfig(nextConfig);
      setCloudEnabled(true);
      setCloudStatus('connecting');
      setCloudError(null);
      setCloudSession((count) => count + 1);
      return true;
    } catch (error) {
      setHostRelayError(
        error instanceof Error ? error.message : 'Could not start the built-in relay.'
      );
      return false;
    } finally {
      setHostRelayBusy(false);
    }
  }, []);

  const stopHostingRelay = useCallback(async (): Promise<void> => {
    const bridge = desktopBridgeRef.current;
    if (!bridge?.stopTeamRelay) return;
    setHostRelayBusy(true);
    setHostRelayError(null);
    const activeLocalUrl = normalizeTeamSyncServerUrl(hostRelayRef.current.localUrl);
    try {
      const status = await bridge.stopTeamRelay();
      if (status && status.ok === false) {
        setHostRelayError(status.error || 'Could not stop the built-in relay.');
        return;
      }
      setHostRelay(EMPTY_HOST_RELAY);
      hostRelayRef.current = EMPTY_HOST_RELAY;
      const backup = loadTeamHostingBackup();
      clearTeamHostingBackup();
      const current = configRef.current;
      const usingBuiltInUrl =
        Boolean(activeLocalUrl) &&
        normalizeTeamSyncServerUrl(current.serverUrl) === activeLocalUrl;
      if (usingBuiltInUrl) {
        const restored: TeamSyncConfig = {
          ...current,
          serverUrl: backup ? backup.serverUrl : '',
          syncKey: backup ? backup.syncKey || '' : '',
          enabled: false,
        };
        configRef.current = restored;
        saveTeamSyncConfig(restored);
        setSyncConfig(restored);
        setCloudEnabled(false);
        setCloudStatus('offline');
        setCloudPeers({});
        setCloudError(null);
      }
    } catch (error) {
      setHostRelayError(
        error instanceof Error ? error.message : 'Could not stop the built-in relay.'
      );
    } finally {
      setHostRelayBusy(false);
    }
  }, []);

  const peers = useMemo(() => {
    const merged = new Map<string, TeamPeer>();
    for (const peer of Object.values(localPeers)) {
      if (peer.clientId === identity.clientId) continue;
      merged.set(peer.clientId, peer);
    }
    for (const peer of Object.values(cloudPeers)) {
      if (peer.clientId === identity.clientId) continue;
      const existing = merged.get(peer.clientId);
      if (!existing || peer.lastSeen >= existing.lastSeen) {
        merged.set(peer.clientId, peer);
      }
    }
    const self: TeamPeer = {
      clientId: identity.clientId,
      name: identity.name,
      role: identity.role,
      color: identity.color,
      projectId,
      projectName,
      sheetLabel: activeSheetLabel,
      lastSeen: Date.now(),
      source: cloudStatus === 'connected' ? 'cloud' : 'local',
      isSelf: true,
    };
    return [self, ...Array.from(merged.values()).sort((a, b) => a.name.localeCompare(b.name))];
  }, [localPeers, cloudPeers, identity, projectId, projectName, activeSheetLabel, cloudStatus]);

  const clearSyncNotice = useCallback(() => setSyncNotice(null), []);

  const isUsingHostedRelay = useMemo(
    () => isHostedTeamRelayUrl(syncConfig.serverUrl, hostedRelayUrl),
    [syncConfig.serverUrl, hostedRelayUrl]
  );

  // Initialize state/sync channels against the first loaded project hash.
  useEffect(() => {
    lastPushedHashRef.current = initialHashRef.current;
  }, []);

  return {
    identity,
    updateIdentity,
    syncConfig,
    updateSyncConfig,
    cloudStatus,
    cloudError,
    connectCloud,
    disconnectCloud,
    peers,
    onlineCount: Math.max(0, peers.length - 1),
    lastSyncedAt,
    syncNotice,
    clearSyncNotice,
    pushNow: () => pushState(true),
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
  };
}
