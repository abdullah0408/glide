import type { EmailEvent, RenderedEmail } from "../email.types.js";
import { escapeHtml, shellHtml } from "../email.renderer.js";

export function renderDomainDeleted(
  event: Extract<EmailEvent, { type: "domain.deleted" }>,
): RenderedEmail {
  const { domain, actor } = event;
  const subject = `Domain removed: ${domain.domain}`;
  const text = `${actor.name} (${actor.email}) removed the domain ${domain.domain}.`;

  const html = shellHtml(
    "Domain removed",
    `<p><strong>${escapeHtml(actor.name)}</strong> (${escapeHtml(actor.email)}) removed the domain <strong>${escapeHtml(domain.domain)}</strong>.</p>`,
  );

  return { subject, text, html };
}
