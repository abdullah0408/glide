import { type FormEvent, useState } from "react";
import { useNavigate } from "react-router";
import { CheckCircle, CircleNotch, Rocket } from "@phosphor-icons/react";

import { AuthShell } from "@/components/layout/auth-shell";
import { FormAlert } from "@/components/ui/form-alert";
import { FormField } from "@/components/ui/form-field";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { cn } from "@/lib/utils";

const PASSWORD_HINTS = [
  "At least 12 characters",
  "Mix of upper, lower, numbers, or symbols (or 20+ chars)",
  "No part of your email or display name",
] as const;

export function SetupPage() {
  const { setupRoot } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;

    setError(null);
    setIsSubmitting(true);

    try {
      await setupRoot({ name: name.trim(), email: email.trim(), password });
      navigate("/dashboard", { replace: true });
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : "Unable to initialise the cluster. Try again in a moment.";
      setError(message);
      setIsSubmitting(false);
    }
  }

  return (
    <AuthShell>
      <form onSubmit={onSubmit} className="flex flex-col gap-6" noValidate>
        <div className="flex flex-col items-center gap-2 text-center">
          <div className="flex size-9 items-center justify-center rounded-md bg-foreground">
            <Rocket
              size={18}
              weight="fill"
              className="text-background"
              aria-hidden
            />
          </div>
          <h1 className="text-xl font-bold tracking-tight">
            Welcome to Glide
          </h1>
          <p className="text-sm text-muted-foreground">
            Create the root operator to initialise this cluster.
          </p>
        </div>

        {error ? <FormAlert message={error} /> : null}

        <div className="flex flex-col gap-4">
          <FormField
            label="Name"
            autoComplete="name"
            required
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Ada Lovelace"
          />

          <FormField
            label="Email"
            type="email"
            autoComplete="email"
            inputMode="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
          />

          <div className="flex flex-col gap-2">
            <FormField
              label="Password"
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="••••••••••••"
            />

            <ul className="mt-1 flex flex-col gap-1">
              {PASSWORD_HINTS.map((hint) => (
                <PasswordHint
                  key={hint}
                  label={hint}
                  ok={evaluateHint(hint, { password, email, name })}
                />
              ))}
            </ul>
          </div>
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex h-9 items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground shadow-xs transition-all hover:opacity-90 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting ? (
            <>
              <CircleNotch size={14} className="animate-spin" />
              Creating account…
            </>
          ) : (
            "Create root account"
          )}
        </button>
      </form>
    </AuthShell>
  );
}

function PasswordHint({ label, ok }: { label: string; ok: boolean }) {
  return (
    <li className="flex items-center gap-1.5">
      <CheckCircle
        size={12}
        weight={ok ? "fill" : "regular"}
        className={cn(ok ? "text-chart-2" : "text-muted-foreground/60")}
      />
      <span
        className={cn(
          "text-[11px]",
          ok ? "text-chart-2" : "text-muted-foreground",
        )}
      >
        {label}
      </span>
    </li>
  );
}

function evaluateHint(
  hint: (typeof PASSWORD_HINTS)[number],
  { password, email, name }: { password: string; email: string; name: string },
): boolean {
  if (!password) return false;

  if (hint === "At least 12 characters") {
    return password.length >= 12;
  }

  if (hint === "Mix of upper, lower, numbers, or symbols (or 20+ chars)") {
    if (password.length >= 20) return true;
    const categories = [
      /[a-z]/.test(password),
      /[A-Z]/.test(password),
      /\d/.test(password),
      /[^A-Za-z0-9]/.test(password),
    ].filter(Boolean).length;
    return categories >= 3;
  }

  const normalized = password.toLowerCase();
  const local = email.split("@")[0]?.toLowerCase() ?? "";
  const compactName = name.replace(/\s+/g, "").toLowerCase();
  const containsLocal = local.length >= 4 && normalized.includes(local);
  const containsName =
    compactName.length >= 4 && normalized.includes(compactName);

  return !containsLocal && !containsName;
}
