import { query } from "../../database/query.js";

type AdminEmailRow = {
  email: string;
  name: string;
};

let cache: { entries: AdminEmailRow[]; expiresAt: number } | null = null;
const CACHE_TTL_MS = 60_000;

export const emailRecipients = {
  async getSuperAdmins(): Promise<AdminEmailRow[]> {
    const now = Date.now();

    if (cache && cache.expiresAt > now) {
      return cache.entries;
    }

    const rows = await query<AdminEmailRow>(`
      SELECT email, name
      FROM "User"
      WHERE role = 'super_admin'
    `);

    cache = { entries: rows, expiresAt: now + CACHE_TTL_MS };
    return rows;
  },

  invalidate(): void {
    cache = null;
  },
};

export function dedupeEmails(
  emails: ReadonlyArray<string | null | undefined>,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  for (const raw of emails) {
    if (!raw) continue;
    const normalized = raw.trim().toLowerCase();
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(raw.trim());
  }

  return out;
}
