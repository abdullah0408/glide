const API_ROUTE_PREFIX = "/api";
const configuredApiUrl = (
  import.meta.env.VITE_API_URL as string | undefined
)?.trim();

export const API_BASE_URL = normalizeApiBaseUrl(
  configuredApiUrl || defaultApiUrl(),
);

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

type ApiSuccess<T> = { success: true; data: T };

export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    credentials: "include",
    ...init,
    headers: {
      Accept: "application/json",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(init.headers ?? {}),
    },
  });

  const text = await response.text();
  const payload = text ? safeParse(text) : null;

  if (!response.ok) {
    const message =
      (payload && typeof payload === "object" && "error" in payload
        ? String((payload as { error: unknown }).error)
        : null) ??
      response.statusText ??
      "Request failed";
    throw new ApiError(message, response.status);
  }

  if (isRecord(payload) && payload.success === true) {
    return (payload as ApiSuccess<T>).data;
  }

  throw new ApiError(
    "Unexpected API response from the Glide API",
    response.status,
  );
}

function defaultApiUrl(): string {
  if (typeof window === "undefined") {
    return `http://localhost:3001${API_ROUTE_PREFIX}`;
  }

  if (!isLocalhost(window.location.hostname)) {
    return `${window.location.origin}${API_ROUTE_PREFIX}`;
  }

  return `${window.location.protocol}//${window.location.hostname}:3001${API_ROUTE_PREFIX}`;
}

function isLocalhost(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1"
  );
}

function normalizeApiBaseUrl(value: string): string {
  const normalized = value.replace(/\/+$/, "");

  if (!normalized) {
    return defaultApiUrl();
  }

  return normalized.endsWith(API_ROUTE_PREFIX)
    ? normalized
    : `${normalized}${API_ROUTE_PREFIX}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function safeParse(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}
