import {
  EnvelopeSimple,
  Lifebuoy,
  TerminalWindow,
} from "@phosphor-icons/react";

import { PageHeading } from "@/components/ui/page-heading";

const supportItems = [
  {
    icon: TerminalWindow,
    title: "Runtime diagnostics",
    detail: "Check worker health, deployment logs, and Caddy routing state.",
  },
  {
    icon: EnvelopeSimple,
    title: "Email delivery",
    detail: "Use Settings to send a test message after changing providers.",
  },
  {
    icon: Lifebuoy,
    title: "Operational handoff",
    detail: "Capture project id, release group id, worker id, and timestamps.",
  },
];

export function SupportPage() {
  return (
    <>
      <PageHeading
        eyebrow="Help"
        title="Support"
        description="Operational checkpoints for deployment and infrastructure issues."
      />

      <section className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        {supportItems.map((item) => {
          const Icon = item.icon;

          return (
            <div
              key={item.title}
              className="rounded-md border border-border bg-background p-4"
            >
              <Icon size={18} className="text-muted-foreground" />
              <h2 className="mt-4 text-sm font-semibold text-foreground">
                {item.title}
              </h2>
              <p className="mt-2 text-xs text-muted-foreground">
                {item.detail}
              </p>
            </div>
          );
        })}
      </section>
    </>
  );
}
