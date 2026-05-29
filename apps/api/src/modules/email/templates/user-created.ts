import type { EmailEvent, RenderedEmail } from "../email.types.js";
import { escapeHtml, shellHtml } from "../email.renderer.js";

export function renderUserCreated(
  event: Extract<EmailEvent, { type: "user.created" }>,
): RenderedEmail {
  const { newUser, actor } = event;
  const subject = `Your Glide account has been created`;
  const text = `Hi ${newUser.name},

Your Glide account has been created by ${actor.name} (${actor.email}).

Email: ${newUser.email}
Role: ${newUser.role}

Your administrator will share your password with you separately.

Sign in once you have your password.`;

  const html = shellHtml(
    "Your Glide account has been created",
    `<p>Hi ${escapeHtml(newUser.name)},</p>
    <p>Your Glide account has been created by <strong>${escapeHtml(actor.name)}</strong> (${escapeHtml(actor.email)}).</p>
    <table style="border-collapse: collapse; margin: 12px 0;">
      <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Email</td><td style="padding: 4px 0;">${escapeHtml(newUser.email)}</td></tr>
      <tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">Role</td><td style="padding: 4px 0;">${escapeHtml(newUser.role)}</td></tr>
    </table>
    <p>Your administrator will share your password with you separately.</p>`,
  );

  return { subject, text, html };
}
