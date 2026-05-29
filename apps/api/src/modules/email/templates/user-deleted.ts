import type { EmailEvent, RenderedEmail } from "../email.types.js";
import { escapeHtml, shellHtml } from "../email.renderer.js";

export function renderUserDeleted(
  event: Extract<EmailEvent, { type: "user.deleted" }>,
): RenderedEmail {
  const { targetUser, actor } = event;
  const subject = `User deleted: ${targetUser.email}`;
  const text = `${actor.name} (${actor.email}) deleted the user ${targetUser.name} <${targetUser.email}>.

Role at time of deletion: ${targetUser.role}`;

  const html = shellHtml(
    "User deleted",
    `<p><strong>${escapeHtml(actor.name)}</strong> (${escapeHtml(actor.email)}) deleted the following user:</p>
    <table style="border-collapse: collapse; margin: 12px 0;">
      <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Name</td><td style="padding: 4px 0;">${escapeHtml(targetUser.name)}</td></tr>
      <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Email</td><td style="padding: 4px 0;">${escapeHtml(targetUser.email)}</td></tr>
      <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Role</td><td style="padding: 4px 0;">${escapeHtml(targetUser.role)}</td></tr>
    </table>`,
  );

  return { subject, text, html };
}
