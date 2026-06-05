import type { EmailEvent, RenderedEmail } from "../email.types.js";
import { escapeHtml, shellHtml } from "../email.renderer.js";

export function renderProjectCreated(
  event: Extract<EmailEvent, { type: "project.created" }>,
): RenderedEmail {
  const { project, actor } = event;
  const subject = `Project created: ${project.name}`;
  const domain = project.domain ?? "No domain connected";
  const text = `${actor.name} (${actor.email}) created a new project.

Name: ${project.name}
Repository: ${project.repositoryUrl}
Domain: ${domain}

The first deployment has been queued.`;

  const html = shellHtml(
    "Project created",
    `<p><strong>${escapeHtml(actor.name)}</strong> (${escapeHtml(actor.email)}) created a new project.</p>
    <table style="border-collapse: collapse; margin: 12px 0;">
      <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Name</td><td style="padding: 4px 0;">${escapeHtml(project.name)}</td></tr>
      <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Repository</td><td style="padding: 4px 0;"><code>${escapeHtml(project.repositoryUrl)}</code></td></tr>
      <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Domain</td><td style="padding: 4px 0;">${escapeHtml(domain)}</td></tr>
    </table>
    <p>The first deployment has been queued.</p>`,
  );

  return { subject, text, html };
}
