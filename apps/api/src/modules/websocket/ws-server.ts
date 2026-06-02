import type { Server } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { logger } from "../../config/logger.js";
import { authService } from "../auth/auth.service.js";
import { SESSION_COOKIE_NAME } from "../auth/session-cookie.js";
import { logBus } from "./log-bus.js";

type ClientState = {
  deploymentIds: Set<string>;
  alive: boolean;
};

const clients = new Map<WebSocket, ClientState>();

function parseSessionToken(cookieHeader: string | undefined): string | null {
  if (!cookieHeader) return null;

  for (const cookie of cookieHeader.split(";")) {
    const [name, ...valueParts] = cookie.trim().split("=");
    if (name !== SESSION_COOKIE_NAME) continue;
    const value = valueParts.join("=");
    if (!value) return null;
    try {
      return decodeURIComponent(value);
    } catch {
      return null;
    }
  }

  return null;
}

export function createWebSocketServer(httpServer: Server): WebSocketServer {
  const wss = new WebSocketServer({ server: httpServer, path: "/ws" });

  wss.on("connection", (ws, req) => {
    const token = parseSessionToken(req.headers.cookie);

    void authService.getSession(token).then((session) => {
      if (!session) {
        ws.close(4401, "Authentication required");
        return;
      }

      const state: ClientState = { deploymentIds: new Set(), alive: true };
      clients.set(ws, state);

      ws.on("message", (raw) => {
        try {
          const msg = JSON.parse(String(raw)) as {
            type?: string;
            deploymentId?: string;
          };

          if (msg.type === "subscribe" && typeof msg.deploymentId === "string") {
            state.deploymentIds.add(msg.deploymentId);
          } else if (msg.type === "unsubscribe" && typeof msg.deploymentId === "string") {
            state.deploymentIds.delete(msg.deploymentId);
          }
        } catch {
          // ignore malformed messages
        }
      });

      ws.on("pong", () => {
        state.alive = true;
      });

      ws.on("close", () => {
        clients.delete(ws);
      });

      ws.on("error", () => {
        clients.delete(ws);
      });
    });
  });

  // Heartbeat: detect dead connections every 30s
  const heartbeat = setInterval(() => {
    for (const [ws, state] of clients) {
      if (!state.alive) {
        ws.terminate();
        clients.delete(ws);
        continue;
      }
      state.alive = false;
      ws.ping();
    }
  }, 30_000);

  wss.on("close", () => {
    clearInterval(heartbeat);
  });

  // Subscribe to log bus and fan out to interested clients
  logBus.subscribe((deploymentId, chunk) => {
    const payload = JSON.stringify({ type: "log", deploymentId, chunk });

    for (const [ws, state] of clients) {
      if (state.deploymentIds.has(deploymentId) && ws.readyState === WebSocket.OPEN) {
        ws.send(payload);
      }
    }
  });

  logger.info("websocket server attached", { path: "/ws" });

  return wss;
}
