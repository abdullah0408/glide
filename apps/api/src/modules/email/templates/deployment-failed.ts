import type { EmailEvent, RenderedEmail } from "../email.types.js";
import { escapeHtml, shellHtml } from "../email.renderer.js";

export function renderDeploymentFailed(
  event: Extract<EmailEvent, { type: "deployment.failed" }>,
): RenderedEmail {
  const { deployment, project, error } = event;
  const subject = `Deployment failed: ${project.name}`;
  const text = `Deployment ${deployment.id} for ${project.name} failed.

Error: ${error}
Status at failure: ${deployment.status}
Commit: ${deployment.commitSha ?? "unknown"}

Check the dashboard for full logs.`;

  const html = shellHtml(
    "Deployment failed",
    `<p>Deployment <code>${escapeHtml(deployment.id)}</code> for <strong>${escapeHtml(project.name)}</strong> failed.</p>
    <table style="border-collapse: collapse; margin: 12px 0;">
      <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Error</td><td style="padding: 4px 0; color: #b91c1c;">${escapeHtml(error)}</td></tr>
      <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Status</td><td style="padding: 4px 0;">${escapeHtml(deployment.status)}</td></tr>
      <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Commit</td><td style="padding: 4px 0;"><code>${escapeHtml(deployment.commitSha ?? "unknown")}</code></td></tr>
    </table>
    <p>Check the dashboard for full logs.</p>`,
  );

  return { subject, text, html };
}
