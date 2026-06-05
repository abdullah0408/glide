import type { EmailEvent, RenderedEmail } from "../email.types.js";
import { escapeHtml, shellHtml } from "../email.renderer.js";

export function renderDeploymentSucceeded(
  event: Extract<EmailEvent, { type: "deployment.succeeded" }>,
): RenderedEmail {
  const { deployment, project } = event;
  const subject = `Deployment running: ${project.name}`;
  const domain = project.domain ?? "No domain connected";
  const text = `Deployment ${deployment.id} for ${project.name} is running.

Commit: ${deployment.commitSha ?? "unknown"}
Container: ${deployment.containerName ?? "unknown"}
Host port: ${deployment.hostPort ?? "unknown"}
Domain: ${domain}`;

  const html = shellHtml(
    "Deployment running",
    `<p>Deployment <code>${escapeHtml(deployment.id)}</code> for <strong>${escapeHtml(project.name)}</strong> is now running.</p>
    <table style="border-collapse: collapse; margin: 12px 0;">
      <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Commit</td><td style="padding: 4px 0;"><code>${escapeHtml(deployment.commitSha ?? "unknown")}</code></td></tr>
      <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Container</td><td style="padding: 4px 0;"><code>${escapeHtml(deployment.containerName ?? "unknown")}</code></td></tr>
      <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Host port</td><td style="padding: 4px 0;">${deployment.hostPort ?? "unknown"}</td></tr>
      <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Domain</td><td style="padding: 4px 0;">${escapeHtml(domain)}</td></tr>
    </table>`,
  );

  return { subject, text, html };
}
