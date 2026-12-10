import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { handleApi } from "../../../../lib/api";
import { MemoryDb, type Db } from "../../../../lib/db";
import { SupabaseDb } from "../../../../lib/db-supabase";
import { env, hasDatabase, localMode } from "../../../server/context";

const g = globalThis as unknown as { __smqrLocalDb?: MemoryDb };

/** The token API. No cookies are read here: the bearer token is the only credential. */
async function serve({ request }: { request: Request }) {
  let db: Db;
  if (localMode()) db = g.__smqrLocalDb ??= new MemoryDb();
  else if (hasDatabase()) db = new SupabaseDb(createClient(env.SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } }));
  else return new Response(JSON.stringify({ error: { code: "unavailable", message: "The database is not connected yet." } }), { status: 503, headers: { "content-type": "application/json" } });
  return handleApi(request, { db, codes: { put: (k, v) => env.CODES.put(k, v), delete: (k) => env.CODES.delete(k) }, scanBase: env.SCAN_BASE_URL });
}

export const Route = createFileRoute("/api/v1/$")({ server: { handlers: { GET: serve, POST: serve, PATCH: serve, PUT: serve, DELETE: serve } } });
