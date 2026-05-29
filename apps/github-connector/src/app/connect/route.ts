import { NextRequest, NextResponse } from "next/server";
import { connections } from "../../lib/connections";
import { githubApp } from "../../lib/github-app";
import { fail, requiredQuery } from "../../lib/http";

export const runtime = "nodejs";

function validateUrl(value: string, field: string): string {
  try {
    return new URL(value).toString();
  } catch {
    throw new Error(`${field} must be a valid URL`);
  }
}

export async function GET(request: NextRequest) {
  try {
    const url = new URL(request.url);
    const session = await connections.createSession({
      instanceUrl: validateUrl(requiredQuery(url, "instanceUrl"), "instanceUrl"),
      returnUrl: validateUrl(requiredQuery(url, "returnUrl"), "returnUrl"),
      glideState: requiredQuery(url, "state"),
    });

    return NextResponse.redirect(await githubApp.installationUrl(session.id));
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Invalid connect URL");
  }
}
