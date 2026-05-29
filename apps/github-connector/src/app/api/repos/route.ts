import { NextRequest } from "next/server";
import { connections } from "../../../lib/connections";
import { githubApp } from "../../../lib/github-app";
import { fail, ok, readJson } from "../../../lib/http";

export const runtime = "nodejs";

async function authenticate(request: NextRequest) {
  const body = await readJson(request);
  const connectionId =
    request.headers.get("x-glide-connection-id") ??
    (typeof body.connectionId === "string" ? body.connectionId : "");
  const connectionSecret =
    request.headers.get("x-glide-connection-secret") ??
    (typeof body.connectionSecret === "string" ? body.connectionSecret : "");

  if (!connectionId || !connectionSecret) {
    return null;
  }

  return connections.authenticate({ connectionId, connectionSecret });
}

export async function POST(request: NextRequest) {
  const connection = await authenticate(request);

  if (!connection) {
    return fail("Invalid connector credentials", 401);
  }

  try {
    const installationToken = await githubApp.createInstallationToken(
      connection.installationId,
    );
    const repos = await githubApp.listRepositories(installationToken.token);

    return ok(repos);
  } catch (error) {
    return fail(
      error instanceof Error ? error.message : "Repository listing failed",
      502,
    );
  }
}
