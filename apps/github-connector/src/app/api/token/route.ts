import { NextRequest } from "next/server";
import { connections } from "../../../lib/connections";
import { githubApp } from "../../../lib/github-app";
import { fail, ok, readJson, readString } from "../../../lib/http";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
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

  try {
    const owner = readString(body.owner, "owner");
    const repo = readString(body.repo, "repo");
    const installationToken = await githubApp.createInstallationToken(
      connection.installationId,
    );
    const repos = await githubApp.listRepositories(installationToken.token);
    const match = repos.find(
      (entry) =>
        entry.owner.toLowerCase() === owner.toLowerCase() &&
        entry.name.toLowerCase() === repo.toLowerCase(),
    );

    if (!match) {
      return fail("Repository is not accessible to this installation", 404);
    }

    return ok({
      token: installationToken.token,
      expiresAt: installationToken.expiresAt,
      cloneUrl: match.cloneUrl,
    });
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Token request failed");
  }
}
