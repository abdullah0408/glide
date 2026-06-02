import { useCallback, useEffect, useRef } from "react";
import { API_BASE_URL } from "./api";

type LogMessage = {
  type: "log";
  deploymentId: string;
  chunk: string;
};

function wsBaseUrl(): string {
  const url = new URL(API_BASE_URL);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  // Strip /api path suffix to get the server root
  url.pathname = "/ws";
  return url.toString();
}

export function useDeploymentLogs(
  deploymentIds: string[],
  onChunk: (deploymentId: string, chunk: string) => void,
): void {
  const wsRef = useRef<WebSocket | null>(null);
  const onChunkRef = useRef(onChunk);
  onChunkRef.current = onChunk;

  const subscribedRef = useRef<Set<string>>(new Set());

  const connect = useCallback(() => {
    const ws = new WebSocket(wsBaseUrl());
    wsRef.current = ws;

    ws.onopen = () => {
      subscribedRef.current.clear();
      for (const id of deploymentIds) {
        ws.send(JSON.stringify({ type: "subscribe", deploymentId: id }));
        subscribedRef.current.add(id);
      }
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as LogMessage;
        if (msg.type === "log" && msg.deploymentId && msg.chunk) {
          onChunkRef.current(msg.deploymentId, msg.chunk);
        }
      } catch {
        // ignore
      }
    };

    ws.onclose = (event) => {
      wsRef.current = null;
      // Reconnect unless intentionally closed (code 4401 = auth failure)
      if (event.code !== 4401) {
        setTimeout(connect, 3000);
      }
    };

    ws.onerror = () => {
      ws.close();
    };
  }, [deploymentIds]);

  // Connect on mount, reconnect when deploymentIds change
  useEffect(() => {
    connect();
    return () => {
      const ws = wsRef.current;
      if (ws) {
        ws.onclose = null;
        ws.close();
        wsRef.current = null;
      }
    };
  }, [connect]);

  // Sync subscriptions when deploymentIds change while connected
  useEffect(() => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;

    const desired = new Set(deploymentIds);

    // Unsubscribe from removed IDs
    for (const id of subscribedRef.current) {
      if (!desired.has(id)) {
        ws.send(JSON.stringify({ type: "unsubscribe", deploymentId: id }));
        subscribedRef.current.delete(id);
      }
    }

    // Subscribe to new IDs
    for (const id of desired) {
      if (!subscribedRef.current.has(id)) {
        ws.send(JSON.stringify({ type: "subscribe", deploymentId: id }));
        subscribedRef.current.add(id);
      }
    }
  }, [deploymentIds]);
}
