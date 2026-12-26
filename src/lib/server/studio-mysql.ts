import { readFileSync } from "node:fs";
import mysql, { type PoolConnection, type ResultSetHeader, type RowDataPacket } from "mysql2/promise";
import type { InStatement, Row } from "@libsql/client";

export type StudioResult = { rows: Row[]; rowsAffected: number };
export interface StudioDatabase {
  dialect: "mysql" | "sqlite";
  execute(statement: InStatement): Promise<StudioResult>;
  batch(statements: InStatement[], mode?: "read" | "write"): Promise<StudioResult[]>;
  close(): void | Promise<void>;
}

// The MySQL server must allow packets large enough for Premium media and photos.
// The studio services also support explicit SQLite fixtures. Keep dialect handling
// here; the running application uses the same MySQL database as the backend.
function mysqlSql(sql: string) {
  return sql.replace(/ON CONFLICT\(owner_id\) DO UPDATE SET/gi, "ON DUPLICATE KEY UPDATE")
    .replace(/excluded\.(\w+)/g, "VALUES($1)")
    .replace(/MAX\(1,/gi, "GREATEST(1,")
    .replace(/ AS INTEGER\)/gi, " AS SIGNED)")
    .replace(/studio_rate_limits\(key,/g, "studio_rate_limits(`key`,");
}

export function openStudioMysql(): StudioDatabase {
  const database = process.env.DB_NAME || "wedora";
  const host = process.env.DB_HOST || "127.0.0.1";
  const caPath = process.env.DB_SSL_CA;
  if (/\.tidbcloud\.com$/i.test(host) && !caPath) {
    throw new Error("DB_SSL_CA is required for TiDB Cloud connections.");
  }
  const pool = mysql.createPool({
    host, port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root", password: process.env.DB_PASSWORD || "", database,
    ssl: caPath ? {
      ca: readFileSync(caPath), minVersion: "TLSv1.2", rejectUnauthorized: true, verifyIdentity: true,
    } : undefined,
    charset: "utf8mb4_unicode_ci", timezone: "Z", connectionLimit: 10,
    supportBigNumbers: true, bigNumberStrings: false,
  });

  async function execute(connection: PoolConnection, statement: InStatement): Promise<StudioResult> {
    let sql = typeof statement === "string" ? statement : statement.sql;
    const input = typeof statement === "string" ? [] : statement.args || [];
    if (!Array.isArray(input)) throw new Error("Studio queries require positional parameters.");
    const args = input.map(value => value instanceof Uint8Array ? Buffer.from(value) : value);
    // MySQL upserts react to every unique key. Reject a different owner's slug
    // before an owner upsert so URL collisions cannot update somebody else's draft.
    const upsert = /INSERT INTO (studio|basic|standard|premium)_invitations\(/.exec(sql);
    if (upsert) {
      const table = `${upsert[1]}_invitations`;
      const [taken] = await connection.query<RowDataPacket[]>(`SELECT id FROM ${table} WHERE slug=? AND owner_id<>?`, [args[2], args[1]]);
      if (taken.length) throw new Error("UNIQUE invitation URL");
      if (upsert[1] === "premium") {
        // Validate under the same write lock as the update. MariaDB 10.4 has no
        // SQLite json_each; checking the bounded table list here is equivalent.
        const [existing] = await connection.query<RowDataPacket[]>("SELECT id FROM premium_invitations WHERE owner_id=?", [args[1]]);
        if (existing[0]) {
          const [seated] = await connection.query<RowDataPacket[]>(`SELECT table_id,SUM(CASE WHEN status='declined' THEN 0 ELSE GREATEST(1,COALESCE(CAST(JSON_EXTRACT(reply,'$.headCount') AS SIGNED),1)) END) AS places FROM premium_guests WHERE invitation_id=? AND table_id<>'' GROUP BY table_id`, [existing[0].id]);
          const details = JSON.parse(String(args[3])) as { seatingTables: { id: string; capacity: number }[] };
          if (seated.some(row => !details.seatingTables.some(table => table.id === row.table_id && table.capacity >= Number(row.places)))) return { rows: [], rowsAffected: 0 };
        }
        sql = sql.replace(/\s+WHERE NOT EXISTS\(SELECT table_id[\s\S]*$/, "");
      }
    }
    // Preserve placeholder order while finding a seating capacity in MySQL JSON.
    sql = sql.replace(/SELECT CAST\(json_extract\(value,'\$\.capacity'\) AS INTEGER\) FROM premium_invitations,json_each\(draft_details,'\$\.seatingTables'\) WHERE premium_invitations.id=\? AND json_extract\(value,'\$\.id'\)=\?/g,
      `SELECT CAST(JSON_UNQUOTE(JSON_EXTRACT(draft_details,REPLACE(JSON_UNQUOTE(JSON_SEARCH(draft_details,'one',seat_params.table_key,NULL,'$.seatingTables[*].id')),'.id','.capacity'))) AS SIGNED) FROM premium_invitations CROSS JOIN (SELECT ? AS target_id, ? AS table_key) AS seat_params WHERE premium_invitations.id=seat_params.target_id`);
    try {
      const [result] = await connection.query(mysqlSql(sql), args);
      return Array.isArray(result)
        ? { rows: result as unknown as Row[], rowsAffected: 0 }
        : { rows: [], rowsAffected: (result as ResultSetHeader).affectedRows };
    } catch (error) {
      if ((error as { code?: string }).code === "ER_DUP_ENTRY") throw new Error("UNIQUE studio record already exists");
      throw error;
    }
  }

  async function batch(statements: InStatement[], mode: "read" | "write" = "write") {
    const connection = await pool.getConnection();
    let locked = false;
    try {
      if (mode === "write") {
        // Serialize quota/seat mutations across every Node process, including
        // concurrent RSVP requests. Lock scope is this database, not this process.
        const [rows] = await connection.query<RowDataPacket[]>("SELECT GET_LOCK(?,30) AS acquired", [`${database}:studios`]);
        if (Number(rows[0]?.acquired) !== 1) throw new Error("Studio database is busy. Please retry.");
        locked = true;
      }
      await connection.beginTransaction();
      const results: StudioResult[] = [];
      for (const statement of statements) results.push(await execute(connection, statement));
      await connection.commit();
      return results;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      if (locked) await connection.query("SELECT RELEASE_LOCK(?)", [`${database}:studios`]);
      connection.release();
    }
  }
  return { dialect: "mysql", batch, close: () => pool.end(), execute: async statement => (await batch([statement], /^\s*SELECT/i.test(typeof statement === "string" ? statement : statement.sql) ? "read" : "write"))[0] };
}
