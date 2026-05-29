import type { EmailEvent, RenderedEmail } from "../email.types.js";
import { escapeHtml, shellHtml } from "../email.renderer.js";

export function renderDomainActivated(
  event: Extract<EmailEvent, { type: "domain.activated" }>,
): RenderedEmail {
  const { domain } = event;
  const subject = `Domain active: ${domain.domain}`;
  const text = `${domain.domain} is now active.

DNS resolved: yes
HTTPS reachable: yes`;

  const html = shellHtml(
    "Domain active",
    `<p><strong>${escapeHtml(domain.domain)}</strong> is now active and serving HTTPS.</p>`,
  );

  return { subject, text, html };
}
