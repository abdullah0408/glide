import type { EmailEvent, RenderedEmail } from "../email.types.js";
import { escapeHtml, shellHtml } from "../email.renderer.js";

export function renderProjectUpdated(
  event: Extract<EmailEvent, { type: "project.updated" }>,
): RenderedEmail {
  const { project, actor } = event;
  const subject = `Project updated: ${project.name}`;
  const domain = project.domain ?? "No domain connected";
  const text = `${actor.name} (${actor.email}) updated the project ${project.name}.

Domain: ${domain}
Repository: ${project.repositoryUrl}`;

  const html = shellHtml(
    "Project updated",
    `<p><strong>${escapeHtml(actor.name)}</strong> (${escapeHtml(actor.email)}) updated the project <strong>${escapeHtml(project.name)}</strong>.</p>
    <table style="border-collapse: collapse; margin: 12px 0;">
      <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Domain</td><td style="padding: 4px 0;">${escapeHtml(domain)}</td></tr>
      <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Repository</td><td style="padding: 4px 0;"><code>${escapeHtml(project.repositoryUrl)}</code></td></tr>
    </table>`,
  );

  return { subject, text, html };
}
