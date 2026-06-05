import type { EmailEvent, RenderedEmail } from "../email.types.js";
import { escapeHtml, shellHtml } from "../email.renderer.js";

export function renderProjectDeleted(
  event: Extract<EmailEvent, { type: "project.deleted" }>,
): RenderedEmail {
  const { project, actor } = event;
  const subject = `Project deleted: ${project.name}`;
  const domain = project.domain ?? "No domain connected";
  const text = `${actor.name} (${actor.email}) deleted the project ${project.name} (${domain}).

All deployments and runtime containers have been removed.`;

  const html = shellHtml(
    "Project deleted",
    `<p><strong>${escapeHtml(actor.name)}</strong> (${escapeHtml(actor.email)}) deleted the project <strong>${escapeHtml(project.name)}</strong>.</p>
    <table style="border-collapse: collapse; margin: 12px 0;">
      <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Domain</td><td style="padding: 4px 0;">${escapeHtml(domain)}</td></tr>
    </table>
    <p>All deployments and runtime containers have been removed.</p>`,
  );

  return { subject, text, html };
}
