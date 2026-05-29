import { ok } from "../../../lib/http";

export const runtime = "nodejs";

export function GET() {
  return ok({
    service: "github-connector",
    status: "ok",
  });
}
