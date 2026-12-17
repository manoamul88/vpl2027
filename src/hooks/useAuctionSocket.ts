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
    authFetch('/api/state')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: AuctionState | null) => {
        if (mountedRef.current && data) {
          applyIncomingState(data);
        }
      })
      .catch(() => {
        // WebSocket will still hydrate
      });

    function connect() {
      if (!mountedRef.current || !authToken) return;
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
        if (ev.code === 4001) {
          onUnauthorizedRef.current?.();
          return;
        }
        setConnectionStatus('reconnecting');
        reconnectTimerRef.current = window.setTimeout(connect, 1500);
      };

      socket.onerror = () => {
        socket.close();
      };
    }

    connect();

    return () => {
      mountedRef.current = false;
      if (reconnectTimerRef.current !== null) {
        clearTimeout(reconnectTimerRef.current);
      }
      wsRef.current?.close();
    };
  }, [authToken, applyIncomingState]);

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
  };
}
