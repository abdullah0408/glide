import type { EmailEvent, RenderedEmail } from "../email.types.js";
import { escapeHtml, shellHtml } from "../email.renderer.js";

export function renderDomainCreated(
  event: Extract<EmailEvent, { type: "domain.created" }>,
): RenderedEmail {
  const { domain, actor } = event;
  const subject = `Domain added: ${domain.domain}`;
  const text = `${actor.name} (${actor.email}) added a new domain.

Domain: ${domain.domain}
Status: ${domain.status}

DNS validation has started. You will be notified when it activates or fails.`;

  const html = shellHtml(
    "Domain added",
    `<p><strong>${escapeHtml(actor.name)}</strong> (${escapeHtml(actor.email)}) added a new domain.</p>
    <table style="border-collapse: collapse; margin: 12px 0;">
      <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Domain</td><td style="padding: 4px 0;">${escapeHtml(domain.domain)}</td></tr>
      <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Status</td><td style="padding: 4px 0;">${escapeHtml(domain.status)}</td></tr>
    </table>
    <p>DNS validation has started.</p>`,
  );

  return { subject, text, html };
}
