import { useCallback, useEffect, useRef, useState } from 'react';
import type { AuctionState, ClientWsMessage, ServerWsMessage } from '../shared/types.ts';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting';

export function useAuctionSocket() {
  const [state, setState] = useState<AuctionState | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState<number>(0);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const applyIncomingState = useCallback((incoming: AuctionState) => {
    setState(incoming);
    if (typeof incoming.serverTime === 'number') {
      setClockOffsetMs(incoming.serverTime - Date.now());
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;

    // Hydrate immediately via HTTP while WebSocket handshakes
    fetch('/api/state')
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
      if (!mountedRef.current) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      const socket = new WebSocket(wsUrl);
      wsRef.current = socket;

      socket.onopen = () => {
        if (!mountedRef.current) return;
        setConnectionStatus('connected');
      };

      socket.onmessage = (event) => {
        if (!mountedRef.current) return;
        try {
          const parsed = JSON.parse(event.data) as ServerWsMessage;
          if (parsed.type === 'auction:state') {
            applyIncomingState(parsed.state);
          } else if (parsed.type === 'auction:error') {
            setErrorMessage(parsed.message);
          }
        } catch {
          // Ignore invalid payloads
        }
      };

      socket.onclose = () => {
        if (!mountedRef.current) return;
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
  }, [applyIncomingState]);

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
