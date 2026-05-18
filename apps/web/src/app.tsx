import type { Domain, DomainStatus } from "@glide/shared";
import { type FormEvent, useEffect, useState } from "react";

const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3001";

type ApiSuccess<T> = {
  success: true;
  data: T;
};

type ApiError = {
  error?: string;
};

const STATUS_LABELS: Record<DomainStatus, string> = {
  pending: "Pending",
  validating_dns: "Validating DNS",
  generating_ssl: "Generating SSL",
  active: "Active",
  failed: "Failed",
  domain_not_found: "DNS not found"
};

const LIVE_STATUSES = new Set<DomainStatus>([
  "pending",
  "validating_dns",
  "generating_ssl"
]);

async function readPayload<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

function getErrorMessage(payload: ApiSuccess<unknown> | ApiError, fallback: string) {
  return "error" in payload ? payload.error ?? fallback : fallback;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(value));
}

export function App() {
  const [domains, setDomains] = useState<Domain[]>([]);
  const [domainInput, setDomainInput] = useState("");
  const [message, setMessage] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [retryingDomainId, setRetryingDomainId] = useState<string | null>(null);

  async function loadDomains(options: { silent?: boolean } = {}) {
    if (!options.silent) {
      setIsLoading(true);
    }

    try {
      const response = await fetch(`${API_URL}/api/domains`);
      const payload = await readPayload<ApiSuccess<Domain[]> | ApiError>(response);

      if (!response.ok || !("data" in payload)) {
        setMessage(getErrorMessage(payload, "Unable to load domains"));
        return;
      }

      setDomains(payload.data);
    } catch {
      setMessage("Unable to reach the API.");
    } finally {
      if (!options.silent) {
        setIsLoading(false);
      }
    }
  }

  useEffect(() => {
    void loadDomains();

    const interval = window.setInterval(() => {
      void loadDomains({ silent: true });
    }, 5000);

    return () => {
      window.clearInterval(interval);
    };
  }, []);

  async function handleAddDomain(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setMessage("");

    try {
      const response = await fetch(`${API_URL}/api/domains`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          domain: domainInput
        })
      });
      const payload = await readPayload<ApiSuccess<Domain> | ApiError>(response);

      if (!response.ok || !("data" in payload)) {
        setMessage(getErrorMessage(payload, "Unable to add domain"));
        return;
      }

      setDomainInput("");
      setMessage(`${payload.data.domain} added.`);
      await loadDomains({ silent: true });
    } catch {
      setMessage("Unable to reach the API.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleRetry(id: string) {
    setRetryingDomainId(id);
    setMessage("");

    try {
      const response = await fetch(`${API_URL}/api/domains/${id}/retry`, {
        method: "POST"
      });
      const payload = await readPayload<ApiSuccess<Domain> | ApiError>(response);

      if (!response.ok || !("data" in payload)) {
        setMessage(getErrorMessage(payload, "Unable to retry domain"));
        return;
      }

      setMessage(`${payload.data.domain} retry started.`);
      await loadDomains({ silent: true });
    } catch {
      setMessage("Unable to reach the API.");
    } finally {
      setRetryingDomainId(null);
    }
  }

  const activeCount = domains.filter((domain) => domain.status === "active").length;
  const runningCount = domains.filter((domain) =>
    LIVE_STATUSES.has(domain.status)
  ).length;
  const failedCount = domains.filter((domain) =>
    ["failed", "domain_not_found"].includes(domain.status)
  ).length;

  return (
    <main className="shell" aria-label="Domain dashboard">
      <section className="workspace">
        <header className="topbar">
          <div>
            <p className="eyebrow">Glide domains</p>
            <h1>SSL Orchestration</h1>
          </div>

          <button
            className="secondary-button"
            type="button"
            onClick={() => void loadDomains()}
            disabled={isLoading}
          >
            {isLoading ? "Refreshing" : "Refresh"}
          </button>
        </header>

        <section className="metrics" aria-label="Domain status totals">
          <div>
            <span>Total</span>
            <strong>{domains.length}</strong>
          </div>
          <div>
            <span>Active</span>
            <strong>{activeCount}</strong>
          </div>
          <div>
            <span>Running</span>
            <strong>{runningCount}</strong>
          </div>
          <div>
            <span>Needs action</span>
            <strong>{failedCount}</strong>
          </div>
        </section>

        <form className="domain-form" onSubmit={handleAddDomain}>
          <label>
            Domain
            <input
              value={domainInput}
              onChange={(event) => setDomainInput(event.target.value)}
              placeholder="api.example.com"
            />
          </label>
          <button
            className="primary-button"
            type="submit"
            disabled={isSubmitting || !domainInput.trim()}
          >
            {isSubmitting ? "Adding" : "Add domain"}
          </button>
        </form>

        {message ? <p className="message">{message}</p> : null}

        <section className="domain-list" aria-label="Domains">
          <div className="list-head">
            <span>Domain</span>
            <span>Status</span>
            <span>SSL</span>
            <span>Updated</span>
            <span>Action</span>
          </div>

          {isLoading && domains.length === 0 ? (
            <p className="empty-state">Loading domains.</p>
          ) : null}

          {!isLoading && domains.length === 0 ? (
            <p className="empty-state">No domains yet.</p>
          ) : null}

          {domains.map((domain) => (
            <article className="domain-row" key={domain.id}>
              <div className="domain-name">
                <strong>{domain.domain}</strong>
                {domain.lastError ? <span>{domain.lastError}</span> : null}
              </div>

              <span className={`status-pill status-${domain.status}`}>
                {STATUS_LABELS[domain.status]}
              </span>

              <span className={`ssl-pill ssl-${domain.sslStatus}`}>
                {domain.sslStatus}
              </span>

              <time dateTime={domain.updatedAt}>{formatDate(domain.updatedAt)}</time>

              <button
                className="secondary-button compact"
                type="button"
                onClick={() => void handleRetry(domain.id)}
                disabled={retryingDomainId === domain.id}
              >
                {retryingDomainId === domain.id ? "Retrying" : "Retry"}
              </button>
            </article>
          ))}
        </section>
      </section>
    </main>
  );
}
