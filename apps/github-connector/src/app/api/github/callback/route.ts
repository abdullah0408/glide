import { NextRequest, NextResponse } from "next/server";
import { connections } from "../../../../lib/connections";
import { githubApp } from "../../../../lib/github-app";
import { fail } from "../../../../lib/http";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const url = new URL(request.url);
    const state = url.searchParams.get("state")?.trim();
    const installationId = url.searchParams.get("installation_id")?.trim();

    if (!state || !installationId) {
      return fail("state and installation_id are required");
    }

    const session = await connections.consumeSession(state);

    if (!session) {
      return fail("Connector state expired or already used", 400);
    }

    const githubAccount = await githubApp.installationAccount(installationId);
    const connection = await connections.createConnection({
      installationId,
      githubAccount,
      instanceUrl: session.instanceUrl,
    });
    const returnUrl = new URL(session.returnUrl);

    returnUrl.searchParams.set("githubCallback", "1");
    returnUrl.searchParams.set("connectionId", connection.connectionId);
    returnUrl.searchParams.set("connectionSecret", connection.connectionSecret);
    returnUrl.searchParams.set("installationId", installationId);
    returnUrl.searchParams.set("state", session.glideState);

    if (githubAccount) {
      returnUrl.searchParams.set("githubAccount", githubAccount);
    }

    return NextResponse.redirect(returnUrl);
  } catch (error) {
    return fail(
      error instanceof Error ? error.message : "GitHub callback failed",
      502,
    );
  }
}
