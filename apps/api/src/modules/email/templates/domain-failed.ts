import type { EmailEvent, RenderedEmail } from "../email.types.js";
import { escapeHtml, shellHtml } from "../email.renderer.js";

export function renderDomainFailed(
  event: Extract<EmailEvent, { type: "domain.failed" }>,
): RenderedEmail {
  const { domain, error } = event;
  const subject = `Domain failed: ${domain.domain}`;
  const text = `Provisioning failed for ${domain.domain}.

Status: ${domain.status}
Error: ${error}

Verify your DNS records and use the retry button in the dashboard.`;

  const html = shellHtml(
    "Domain failed",
    `<p>Provisioning failed for <strong>${escapeHtml(domain.domain)}</strong>.</p>
    <table style="border-collapse: collapse; margin: 12px 0;">
      <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Status</td><td style="padding: 4px 0;">${escapeHtml(domain.status)}</td></tr>
      <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Error</td><td style="padding: 4px 0; color: #b91c1c;">${escapeHtml(error)}</td></tr>
    </table>
    <p>Verify your DNS records and use the retry button in the dashboard.</p>`,
  );

  return { subject, text, html };
}
