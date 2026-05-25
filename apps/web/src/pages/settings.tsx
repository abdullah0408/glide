import { CheckCircle, Key, ShieldCheck, User } from "@phosphor-icons/react";

import { PageHeading } from "@/components/ui/page-heading";
import { cn } from "@/lib/utils";

export function SettingsPage() {
  return (
    <>
      <PageHeading
        eyebrow="Account"
        title="Settings"
        description="Workspace defaults, security preferences, and the people who can sign in."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <nav className="flex flex-col gap-1 rounded-md border border-border bg-background p-2">
          <SettingsTab icon={User} label="Profile" active />
          <SettingsTab icon={Key} label="Password" />
          <SettingsTab icon={ShieldCheck} label="Sessions" />
        </nav>

        <div className="flex flex-col gap-6 lg:col-span-2">
          <ProfileCard />
          <PasswordCard />
        </div>
      </div>
    </>
  );
}

function SettingsTab({
  icon: Icon,
  label,
  active,
}: {
  icon: typeof User;
  label: string;
  active?: boolean;
}) {
  return (
    <button
      className={cn(
        "flex items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm transition-colors",
        active
          ? "border border-border bg-secondary text-foreground"
          : "border border-transparent text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
      )}
    >
      <Icon size={16} weight={active ? "fill" : "regular"} />
      {label}
    </button>
  );
}

function ProfileCard() {
  return (
    <section className="flex flex-col gap-5 rounded-md border border-border bg-background p-5">
      <div>
        <h2 className="text-sm font-semibold text-foreground">Profile</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Identity used across deployments, audit logs, and the API.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Field label="Name" defaultValue="Ada Lovelace" />
        <Field label="Email" defaultValue="ada@example.com" type="email" />
      </div>

      <div className="flex justify-end border-t border-border pt-4">
        <button className="rounded-md bg-foreground px-4 py-1.5 text-xs font-medium text-background transition-opacity hover:opacity-90">
          Save changes
        </button>
      </div>
    </section>
  );
}

function PasswordCard() {
  return (
    <section className="flex flex-col gap-5 rounded-md border border-border bg-background p-5">
      <div>
        <h2 className="text-sm font-semibold text-foreground">Password</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Changing your password revokes every active session except this one.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Field label="Current password" type="password" />
        <Field label="New password" type="password" />
      </div>

      <div className="flex items-center justify-between border-t border-border pt-4">
        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-chart-2">
          <CheckCircle size={12} weight="fill" />
          Stored as scrypt hash
        </span>
        <button className="rounded-md border border-border bg-background px-4 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary">
          Change password
        </button>
      </div>
    </section>
  );
}

function Field({
  label,
  defaultValue,
  type = "text",
}: {
  label: string;
  defaultValue?: string;
  type?: string;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="font-mono text-[11px] uppercase tracking-[0.15em] text-muted-foreground">
        {label}
      </span>
      <input
        type={type}
        defaultValue={defaultValue}
        className="rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-foreground focus:outline-none focus:ring-1 focus:ring-foreground"
      />
    </label>
  );
}
