import { useCallback, useEffect, useMemo, useRef } from "react";
import { API_BASE_URL } from "./api";

type LogMessage = {
  type: "log";
  deploymentId?: string;
  serviceReleaseId?: string;
  chunk: string;
};

type LogTarget = {
  id: string;
  field: "deploymentId" | "serviceReleaseId";
};

function wsBaseUrl(): string {
  const url = new URL(API_BASE_URL);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  // Strip /api path suffix to get the server root
  url.pathname = "/ws";
  return url.toString();
}

function useLogStream(
  targets: LogTarget[],
  onChunk: (id: string, chunk: string) => void,
): void {
  const wsRef = useRef<WebSocket | null>(null);
  const onChunkRef = useRef(onChunk);
  onChunkRef.current = onChunk;

  const subscribedRef = useRef<Set<string>>(new Set());
  const targetByKey = useRef<Map<string, LogTarget>>(new Map());
  targetByKey.current = new Map(
    targets.map((target) => [`${target.field}:${target.id}`, target]),
  );

  const connect = useCallback(() => {
    const ws = new WebSocket(wsBaseUrl());
    wsRef.current = ws;

    ws.onopen = () => {
      subscribedRef.current.clear();
      for (const target of targets) {
        ws.send(
          JSON.stringify({ type: "subscribe", [target.field]: target.id }),
        );
        subscribedRef.current.add(`${target.field}:${target.id}`);
      }
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as LogMessage;
        const id = msg.deploymentId ?? msg.serviceReleaseId;
        if (msg.type === "log" && id && msg.chunk) {
          onChunkRef.current(id, msg.chunk);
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
  }, [targets]);

  // Connect on mount, reconnect when targets change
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

  // Sync subscriptions when targets change while connected
  useEffect(() => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;

    const desired = new Set(targetByKey.current.keys());

    // Unsubscribe from removed IDs
    for (const key of subscribedRef.current) {
      if (!desired.has(key)) {
        const target = targetByKey.current.get(key) ?? parseTargetKey(key);
        ws.send(
          JSON.stringify({ type: "unsubscribe", [target.field]: target.id }),
        );
        subscribedRef.current.delete(key);
      }
    }

    // Subscribe to new IDs
    for (const key of desired) {
      if (!subscribedRef.current.has(key)) {
        const target = targetByKey.current.get(key);
        if (!target) continue;
        ws.send(
          JSON.stringify({ type: "subscribe", [target.field]: target.id }),
        );
        subscribedRef.current.add(key);
      }
    }
  }, [targets]);
}

function parseTargetKey(key: string): LogTarget {
  const [field, ...idParts] = key.split(":");
  return {
    field: field === "serviceReleaseId" ? "serviceReleaseId" : "deploymentId",
    id: idParts.join(":"),
  };
}

export function useDeploymentLogs(
  deploymentIds: string[],
  onChunk: (deploymentId: string, chunk: string) => void,
): void {
  const targets = useMemo(
    () =>
      deploymentIds.map((id) => ({
        id,
        field: "deploymentId" as const,
      })),
    [deploymentIds],
  );
  useLogStream(targets, onChunk);
}

export function useServiceReleaseLogs(
  serviceReleaseIds: string[],
  onChunk: (serviceReleaseId: string, chunk: string) => void,
): void {
  const targets = useMemo(
    () =>
      serviceReleaseIds.map((id) => ({
        id,
        field: "serviceReleaseId" as const,
      })),
    [serviceReleaseIds],
  );
  useLogStream(targets, onChunk);
}
