import type { EmailEvent, RenderedEmail } from "./email.types.js";
import { renderUserCreated } from "./templates/user-created.js";
import { renderUserUpdated } from "./templates/user-updated.js";
import { renderUserDeleted } from "./templates/user-deleted.js";
import { renderProjectCreated } from "./templates/project-created.js";
import { renderProjectUpdated } from "./templates/project-updated.js";
import { renderProjectDeleted } from "./templates/project-deleted.js";
import { renderDeploymentSucceeded } from "./templates/deployment-succeeded.js";
import { renderDeploymentFailed } from "./templates/deployment-failed.js";
import { renderDomainCreated } from "./templates/domain-created.js";
import { renderDomainActivated } from "./templates/domain-activated.js";
import { renderDomainFailed } from "./templates/domain-failed.js";
import { renderDomainDeleted } from "./templates/domain-deleted.js";

export function renderEmail(event: EmailEvent): RenderedEmail {
  switch (event.type) {
    case "user.created":
      return renderUserCreated(event);
    case "user.updated":
      return renderUserUpdated(event);
    case "user.deleted":
      return renderUserDeleted(event);
    case "project.created":
      return renderProjectCreated(event);
    case "project.updated":
      return renderProjectUpdated(event);
    case "project.deleted":
      return renderProjectDeleted(event);
    case "deployment.succeeded":
      return renderDeploymentSucceeded(event);
    case "deployment.failed":
      return renderDeploymentFailed(event);
    case "domain.created":
      return renderDomainCreated(event);
    case "domain.activated":
      return renderDomainActivated(event);
    case "domain.failed":
      return renderDomainFailed(event);
    case "domain.deleted":
      return renderDomainDeleted(event);
  }
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function shellHtml(title: string, body: string): string {
  return `<!doctype html><html><body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif; color: #111; background: #fafafa; padding: 24px;">
  <div style="max-width: 560px; margin: 0 auto; background: #fff; border: 1px solid #e5e7eb; border-radius: 8px; padding: 24px;">
    <h1 style="font-size: 18px; margin: 0 0 16px;">${escapeHtml(title)}</h1>
    ${body}
  </div>
</body></html>`;
}
