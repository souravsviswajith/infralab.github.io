import { useCallback, useEffect, useRef, useState } from 'react';
import type { AuthoritativeSimulationState } from '@infralab/domain-models';
import type { ActorSurface, SimulationEvent } from '@infralab/event-contracts';
import type { TerminalExecutionResult } from '@infralab/simulation-contracts';

interface UseSimulationSyncResult {
  snapshot: AuthoritativeSimulationState | null;
  recentEvents: SimulationEvent[];
  wsConnected: boolean;
  syncError: string | null;
  dispatchCommand: (
    commandType: string,
    payload?: Record<string, unknown>,
    surface?: ActorSurface
  ) => Promise<{ accepted: boolean; error?: string }>;
  runTerminalCommand: (
    command: string,
    shellContext: 'linux' | 'windows',
    activeNodeId?: string
  ) => Promise<TerminalExecutionResult>;
  refreshSnapshot: () => Promise<void>;
}

export function useSimulationSync(): UseSimulationSyncResult {
  const [snapshot, setSnapshot] = useState<AuthoritativeSimulationState | null>(null);
  const [recentEvents, setRecentEvents] = useState<SimulationEvent[]>([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const lastSeqRef = useRef<number>(0);

  const refreshSnapshot = useCallback(async () => {
    try {
      const res = await fetch('/api/simulation/snapshot');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { snapshot: AuthoritativeSimulationState };
      setSnapshot(data.snapshot);
      lastSeqRef.current = data.snapshot.lastSequenceNumber;
      setSyncError(null);
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Unable to reach simulation server');
    }
  }, []);

  useEffect(() => {
    void refreshSnapshot();
  }, [refreshSnapshot]);

  useEffect(() => {
    let active = true;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let pollTimer: number | null = null;

    const connect = () => {
      if (!active) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws/simulation`;
      ws = new WebSocket(url);

      ws.onopen = () => {
        if (!active) return;
        setWsConnected(true);
        setSyncError(null);
      };

      ws.onmessage = (msgEvent) => {
        if (!active) return;
        try {
          const parsed = JSON.parse(String(msgEvent.data)) as {
            type: 'snapshot' | 'event';
            sequenceNumber?: number;
            snapshot?: AuthoritativeSimulationState;
            event?: SimulationEvent;
          };

          if (parsed.type === 'snapshot' && parsed.snapshot) {
            setSnapshot(parsed.snapshot);
            lastSeqRef.current = parsed.snapshot.lastSequenceNumber;
            return;
          }

          if (parsed.type === 'event' && parsed.event) {
            const evt = parsed.event;
            const prevSeq = lastSeqRef.current;
            if (prevSeq > 0 && evt.sequenceNumber > prevSeq + 1) {
              // Gap detected -> re-sync authoritative snapshot
              void refreshSnapshot();
              return;
            }
            lastSeqRef.current = evt.sequenceNumber;
            setRecentEvents((prev) => [evt, ...prev].slice(0, 35));
            // Periodically keep full derived state synchronized on ticks/mutations
            void refreshSnapshot();
          }
        } catch (err) {
          console.error('WebSocket message parse error:', err);
        }
      };

      ws.onclose = () => {
        if (!active) return;
        setWsConnected(false);
        reconnectTimer = window.setTimeout(connect, 2000);
      };

      ws.onerror = () => {
        if (!active) return;
        setWsConnected(false);
      };
    };

    connect();
    pollTimer = window.setInterval(() => {
      if (!active) return;
      void refreshSnapshot();
    }, 2500);

    return () => {
      active = false;
      if (reconnectTimer !== null) clearTimeout(reconnectTimer);
      if (pollTimer !== null) clearInterval(pollTimer);
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.close();
      }
    };
  }, [refreshSnapshot]);

  const dispatchCommand = useCallback(
    async (
      commandType: string,
      payload: Record<string, unknown> = {},
      surface: ActorSurface = 'operations-ui'
    ) => {
      const commandId = `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const correlationId = `corr-${Date.now()}`;
      const res = await fetch('/api/simulation/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          commandId,
          correlationId,
          actor: { uid: 'browser-operator', surface },
          commandType,
          payload,
        }),
      });
      const data = (await res.json()) as {
        accepted: boolean;
        error?: string;
        snapshot?: AuthoritativeSimulationState;
        events?: SimulationEvent[];
      };
      if (data.snapshot) {
        setSnapshot(data.snapshot);
        lastSeqRef.current = data.snapshot.lastSequenceNumber;
      }
      if (data.events?.length) {
        setRecentEvents((prev) => [...data.events!.reverse(), ...prev].slice(0, 35));
      }
      return { accepted: data.accepted, error: data.error };
    },
    []
  );

  const runTerminalCommand = useCallback(
    async (command: string, shellContext: 'linux' | 'windows', activeNodeId?: string) => {
      const res = await fetch('/api/simulation/terminal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command, shellContext, activeNodeId }),
      });
      const data = (await res.json()) as {
        result: TerminalExecutionResult;
        snapshot: AuthoritativeSimulationState;
        events: SimulationEvent[];
      };
      if (data.snapshot) {
        setSnapshot(data.snapshot);
        lastSeqRef.current = data.snapshot.lastSequenceNumber;
      }
      if (data.events?.length) {
        setRecentEvents((prev) => [...data.events.reverse(), ...prev].slice(0, 35));
      }
      return data.result;
    },
    []
  );

  return {
    snapshot,
    recentEvents,
    wsConnected,
    syncError,
    dispatchCommand,
    runTerminalCommand,
    refreshSnapshot,
  };
}
