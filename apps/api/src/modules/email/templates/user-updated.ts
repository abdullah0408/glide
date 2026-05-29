import type { EmailEvent, RenderedEmail } from "../email.types.js";
import { escapeHtml, shellHtml } from "../email.renderer.js";

export function renderUserUpdated(
  event: Extract<EmailEvent, { type: "user.updated" }>,
): RenderedEmail {
  const { targetUser, actor } = event;
  const subject = `Your Glide account was updated`;
  const text = `Hi ${targetUser.name},

Your Glide account was updated by ${actor.name} (${actor.email}).

Current role: ${targetUser.role}
Permissions: ${targetUser.permissions.length}

If you did not expect this change, contact your administrator.`;

  const html = shellHtml(
    "Your Glide account was updated",
    `<p>Hi ${escapeHtml(targetUser.name)},</p>
    <p>Your Glide account was updated by <strong>${escapeHtml(actor.name)}</strong> (${escapeHtml(actor.email)}).</p>
    <table style="border-collapse: collapse; margin: 12px 0;">
      <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Role</td><td style="padding: 4px 0;">${escapeHtml(targetUser.role)}</td></tr>
      <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Permissions</td><td style="padding: 4px 0;">${targetUser.permissions.length}</td></tr>
    </table>
    <p>If you did not expect this change, contact your administrator.</p>`,
  );

  return { subject, text, html };
}
