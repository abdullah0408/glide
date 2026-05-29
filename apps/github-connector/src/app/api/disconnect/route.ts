import { NextRequest } from "next/server";
import { connections } from "../../../lib/connections";
import { fail, ok, readJson } from "../../../lib/http";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const body = await readJson(request);
    const connectionId =
      request.headers.get("x-glide-connection-id") ??
      (typeof body.connectionId === "string" ? body.connectionId : "");
    const connectionSecret =
      request.headers.get("x-glide-connection-secret") ??
      (typeof body.connectionSecret === "string" ? body.connectionSecret : "");

    if (!connectionId || !connectionSecret) {
      return fail("Invalid connector credentials", 401);
    }

    const connection = await connections.authenticate({
      connectionId,
      connectionSecret,
    });

    if (!connection) {
      return fail("Invalid connector credentials", 401);
    }

    await connections.disable(connection.connectionId);

    return ok({ disconnected: true });
  } catch (error) {
    return fail(
      error instanceof Error ? error.message : "Disconnect failed",
      502,
    );
  }
}
