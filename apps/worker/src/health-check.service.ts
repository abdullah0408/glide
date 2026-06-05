import net from "node:net";

export type HealthCheckInput = {
  host: string;
  port: number;
  path: string | null;
};

export type HealthCheckPlan =
  | {
      kind: "http";
      url: string;
    }
  | {
      kind: "tcp";
      host: string;
      port: number;
    };

function normalizePath(path: string): string {
  const trimmed = path.trim();
  if (!trimmed) {
    return "/";
  }

  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

export function createHealthCheckPlan(input: HealthCheckInput): HealthCheckPlan {
  if (input.path) {
    return {
      kind: "http",
      url: `http://${input.host}:${input.port}${normalizePath(input.path)}`,
    };
  }

  return {
    kind: "tcp",
    host: input.host,
    port: input.port,
  };
}

export function checkTcpReachable(input: {
  host: string;
  port: number;
  timeoutMs: number;
}): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({
      host: input.host,
      port: input.port,
      timeout: input.timeoutMs,
    });

    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("timeout", () => {
      socket.destroy();
      resolve(false);
    });
    socket.once("error", () => {
      socket.destroy();
      resolve(false);
    });
  });
}

export const healthCheckService = {
  createPlan: createHealthCheckPlan,
  checkTcpReachable,
};
