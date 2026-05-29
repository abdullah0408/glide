import { Pool } from "pg";
import {
  hashSecret,
  randomId,
  randomSecret,
  safeEqual,
} from "./crypto";

type ConnectorSession = {
  id: string;
  instanceUrl: string;
  returnUrl: string;
  glideState: string;
};

export type ConnectorConnection = {
  connectionId: string;
  installationId: string;
  githubAccount: string | null;
  instanceUrl: string;
};

type SessionRow = {
  id: string;
  instance_url: string;
  return_url: string;
  glide_state: string;
};

type ConnectionRow = {
  connection_id: string;
  secret_hash: string;
  installation_id: string;
  github_account: string | null;
  instance_url: string;
};

declare global {
  // eslint-disable-next-line no-var
  var glideConnectorPool: Pool | undefined;
}

function databaseUrl(): string {
  const url = process.env.CONNECTOR_DATABASE_URL;

  if (!url) {
    throw new Error("CONNECTOR_DATABASE_URL is required");
  }

  return url;
}

function pool(): Pool {
  globalThis.glideConnectorPool ??= new Pool({
    connectionString: databaseUrl(),
  });

  return globalThis.glideConnectorPool;
}

let schemaReady: Promise<void> | null = null;

async function ensureSchema(): Promise<void> {
  schemaReady ??= (async () => {
    await pool().query(`
      CREATE TABLE IF NOT EXISTS connector_sessions (
        id text PRIMARY KEY,
        instance_url text NOT NULL,
        return_url text NOT NULL,
        glide_state text NOT NULL,
        expires_at timestamptz NOT NULL,
        used_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT NOW()
      );
    `);

    await pool().query(`
      CREATE TABLE IF NOT EXISTS connector_connections (
        connection_id text PRIMARY KEY,
        secret_hash text NOT NULL,
        installation_id text NOT NULL,
        github_account text,
        instance_url text NOT NULL,
        disabled_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT NOW(),
        updated_at timestamptz NOT NULL DEFAULT NOW()
      );
    `);
  })();

  return schemaReady;
}

function toSession(row: SessionRow): ConnectorSession {
  return {
    id: row.id,
    instanceUrl: row.instance_url,
    returnUrl: row.return_url,
    glideState: row.glide_state,
  };
}

function toConnection(row: ConnectionRow): ConnectorConnection {
  return {
    connectionId: row.connection_id,
    installationId: row.installation_id,
    githubAccount: row.github_account,
    instanceUrl: row.instance_url,
  };
}

export const connections = {
  async createSession(input: {
    instanceUrl: string;
    returnUrl: string;
    glideState: string;
  }): Promise<ConnectorSession> {
    await ensureSchema();

    const id = randomId("state");
    const rows = await pool().query<SessionRow>(
      `
        INSERT INTO connector_sessions (
          id,
          instance_url,
          return_url,
          glide_state,
          expires_at
        )
        VALUES ($1, $2, $3, $4, NOW() + interval '10 minutes')
        RETURNING id, instance_url, return_url, glide_state
      `,
      [id, input.instanceUrl, input.returnUrl, input.glideState],
    );

    return toSession(rows.rows[0] as SessionRow);
  },

  async consumeSession(id: string): Promise<ConnectorSession | null> {
    await ensureSchema();

    const rows = await pool().query<SessionRow>(
      `
        UPDATE connector_sessions
        SET used_at = NOW()
        WHERE id = $1
          AND used_at IS NULL
          AND expires_at > NOW()
        RETURNING id, instance_url, return_url, glide_state
      `,
      [id],
    );

    const row = rows.rows[0];
    return row ? toSession(row) : null;
  },

  async createConnection(input: {
    installationId: string;
    githubAccount: string | null;
    instanceUrl: string;
  }): Promise<ConnectorConnection & { connectionSecret: string }> {
    await ensureSchema();

    const connectionId = randomId("conn");
    const connectionSecret = randomSecret();
    const rows = await pool().query<ConnectionRow>(
      `
        INSERT INTO connector_connections (
          connection_id,
          secret_hash,
          installation_id,
          github_account,
          instance_url
        )
        VALUES ($1, $2, $3, $4, $5)
        RETURNING
          connection_id,
          secret_hash,
          installation_id,
          github_account,
          instance_url
      `,
      [
        connectionId,
        hashSecret(connectionSecret),
        input.installationId,
        input.githubAccount,
        input.instanceUrl,
      ],
    );

    return {
      ...toConnection(rows.rows[0] as ConnectionRow),
      connectionSecret,
    };
  },

  async authenticate(input: {
    connectionId: string;
    connectionSecret: string;
  }): Promise<ConnectorConnection | null> {
    await ensureSchema();

    const rows = await pool().query<ConnectionRow>(
      `
        SELECT
          connection_id,
          secret_hash,
          installation_id,
          github_account,
          instance_url
        FROM connector_connections
        WHERE connection_id = $1
          AND disabled_at IS NULL
      `,
      [input.connectionId],
    );

    const row = rows.rows[0];

    if (!row || !safeEqual(row.secret_hash, hashSecret(input.connectionSecret))) {
      return null;
    }

    return toConnection(row);
  },

  async disable(connectionId: string): Promise<void> {
    await ensureSchema();

    await pool().query(
      `
        UPDATE connector_connections
        SET disabled_at = NOW(),
            updated_at = NOW()
        WHERE connection_id = $1
      `,
      [connectionId],
    );
  },
};
