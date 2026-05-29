import { logger } from "../../config/logger.js";
import { userRepository } from "../user/user.repository.js";
import { emailRepository } from "./email.repository.js";
import { emailRecipients, dedupeEmails } from "./email.recipients.js";
import { renderEmail } from "./email.renderer.js";
import type { EmailEvent, EmailSettingsRecord } from "./email.types.js";
import { sendThroughProvider } from "./transports/index.js";

async function resolveRecipients(event: EmailEvent): Promise<string[]> {
  const adminEntries = await emailRecipients.getSuperAdmins();
  const adminEmails = adminEntries.map((entry) => entry.email);

  switch (event.type) {
    case "user.created":
      return dedupeEmails([event.newUser.email, ...adminEmails]);
    case "user.updated":
      return dedupeEmails([event.targetUser.email, ...adminEmails]);
    case "user.deleted":
      return dedupeEmails(adminEmails);
    case "project.created":
    case "project.updated":
    case "project.deleted":
      return dedupeEmails([event.actor.email, ...adminEmails]);
    case "deployment.succeeded":
    case "deployment.failed": {
      const triggerId = event.deployment.triggeredByUserId;
      const triggerEmail = triggerId
        ? (await userRepository.findById(triggerId))?.email ?? null
        : null;
      return dedupeEmails([triggerEmail, ...adminEmails]);
    }
    case "domain.created":
    case "domain.deleted":
      return dedupeEmails([event.actor.email, ...adminEmails]);
    case "domain.activated":
    case "domain.failed":
      return dedupeEmails([event.actor?.email ?? null, ...adminEmails]);
  }
}

function isReady(settings: EmailSettingsRecord): boolean {
  return Boolean(settings.enabled && settings.provider && settings.fromAddress);
}

export const emailDispatcher = {
  async dispatch(event: EmailEvent): Promise<void> {
    try {
      const settings = await emailRepository.get();

      if (!isReady(settings)) {
        logger.debug("email skipped: provider not ready", { type: event.type });
        return;
      }

      const recipients = await resolveRecipients(event);

      if (recipients.length === 0) {
        logger.debug("email skipped: no recipients", { type: event.type });
        return;
      }

      const rendered = renderEmail(event);

      await sendThroughProvider(settings, {
        to: recipients,
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
      });

      logger.info("email dispatched", {
        type: event.type,
        recipients: recipients.length,
      });
    } catch (error) {
      logger.error("email dispatch failed", {
        type: event.type,
        error,
      });
    }
  },

  invalidateRecipientsCache(): void {
    emailRecipients.invalidate();
  },
};
