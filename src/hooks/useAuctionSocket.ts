import { useCallback, useEffect, useRef, useState } from 'react';
import type { AuctionState, ClientWsMessage, ServerWsMessage } from '../shared/types.ts';
import { authFetch } from '../lib/authSession.ts';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting';

export function useAuctionSocket(authToken: string | null, onUnauthorized?: () => void) {
  const [state, setState] = useState<AuctionState | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState<number>(0);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const onUnauthorizedRef = useRef(onUnauthorized);
  onUnauthorizedRef.current = onUnauthorized;

  const applyIncomingState = useCallback((incoming: AuctionState) => {
    setState(incoming);
    if (typeof incoming.serverTime === 'number') {
      setClockOffsetMs(incoming.serverTime - Date.now());
    }
  }, []);

  const refreshState = useCallback(async () => {
    if (!authToken || !mountedRef.current) return;
    try {
      const resp = await authFetch('/api/state', { cache: 'no-store' });
      if (!resp.ok) return;
      const data = (await resp.json()) as AuctionState | null;
      if (mountedRef.current && data) {
        applyIncomingState(data);
      }
    } catch {
      // WebSocket or retry handles transient network blips
    }
  }, [authToken, applyIncomingState]);

  useEffect(() => {
    mountedRef.current = true;

    if (!authToken) {
      setState(null);
      setConnectionStatus('connecting');
      setErrorMessage(null);
      if (reconnectTimerRef.current !== null) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      wsRef.current?.close();
      wsRef.current = null;
      return;
    }

    // Hydrate immediately via authenticated HTTP while WebSocket handshakes
    void refreshState();

    function scheduleReconnect(delayMs = 1000) {
      if (!mountedRef.current) return;
      if (reconnectTimerRef.current !== null) {
        clearTimeout(reconnectTimerRef.current);
      }
      reconnectTimerRef.current = window.setTimeout(() => {
        reconnectTimerRef.current = null;
        connect();
      }, delayMs);
    }

    function connect() {
      if (!mountedRef.current || !authToken) return;
      const existing = wsRef.current;
      if (existing && (existing.readyState === WebSocket.OPEN || existing.readyState === WebSocket.CONNECTING)) {
        return;
      }

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      const socket = new WebSocket(wsUrl);
      wsRef.current = socket;

      socket.onopen = () => {
        if (!mountedRef.current) return;
        socket.send(
          JSON.stringify({
            type: 'auth:authenticate',
            token: authToken,
          } satisfies ClientWsMessage)
        );
      };

      socket.onmessage = (event) => {
        if (!mountedRef.current) return;
        try {
          const parsed = JSON.parse(event.data) as ServerWsMessage;
          if (parsed.type === 'auction:state') {
            setConnectionStatus('connected');
            applyIncomingState(parsed.state);
          } else if (parsed.type === 'auction:error') {
            setErrorMessage(parsed.message);
          } else if (parsed.type === 'auth:unauthorized') {
            onUnauthorizedRef.current?.();
          }
        } catch {
          // Ignore invalid payloads
        }
      };

      socket.onclose = (ev) => {
        if (!mountedRef.current) return;
        if (wsRef.current === socket) {
          wsRef.current = null;
        }
        if (ev.code === 4001) {
          onUnauthorizedRef.current?.();
          return;
        }
        setConnectionStatus('reconnecting');
        scheduleReconnect(1000);
      };

      socket.onerror = () => {
        socket.close();
      };
    }

    connect();

    // Immediately reconcile state & ensure live WebSocket on tab focus, wake-up, reconnect, or admin REST mutation
    const handleReconcile = () => {
      if (!mountedRef.current) return;
      void refreshState();
      if (!wsRef.current || wsRef.current.readyState === WebSocket.CLOSED) {
        connect();
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        handleReconcile();
      }
    };

    const handleStateDirty = () => {
      void refreshState();
    };

    window.addEventListener('focus', handleReconcile);
    window.addEventListener('online', handleReconcile);
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('vpl:state-dirty', handleStateDirty);

    // Light safety poll ONLY while WebSocket is disconnected/reconnecting
    const fallbackPollId = window.setInterval(() => {
      if (!mountedRef.current) return;
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        void refreshState();
      }
    }, 2000);

    return () => {
      mountedRef.current = false;
      window.removeEventListener('focus', handleReconcile);
      window.removeEventListener('online', handleReconcile);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('vpl:state-dirty', handleStateDirty);
      window.clearInterval(fallbackPollId);
      if (reconnectTimerRef.current !== null) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [authToken, applyIncomingState, refreshState]);

  const sendMessage = useCallback((msg: ClientWsMessage) => {
    const socket = wsRef.current;
    if (socket && socket.readyState === WebSocket.OPEN) {
      setErrorMessage(null);
      socket.send(JSON.stringify(msg));
    } else {
      setErrorMessage('Reconnecting to live auction server. Please try again in a moment.');
    }
  }, []);

  const clearError = useCallback(() => setErrorMessage(null), []);

  return {
    state,
    connectionStatus,
    clockOffsetMs,
    errorMessage,
    clearError,
    sendMessage,
    refreshState,
  };
}
