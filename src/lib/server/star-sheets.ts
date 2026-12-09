import { createSign } from "node:crypto";
import type { QueryResultRow } from "pg";
import { ensureRuntimeSchema, queryDb } from "@/lib/server/db";
import { importCollectionCsv } from "@/lib/server/star-collections";

type SheetSettings = QueryResultRow & {
  id: string; spreadsheet_id: string; range_a1: string; active: boolean;
  last_synced_at: string | null; last_success_at: string | null; last_error: string | null;
  sync_status: string; sync_started_at: string | null;
};
type Credentials = { client_email: string; private_key: string };
let schemaPromise: Promise<void> | null = null;
let accessCache: { email: string; token: string; expires: number } | null = null;
const scopes = "https://www.googleapis.com/auth/spreadsheets.readonly";

export function ensureStarSheetsSchema() {
  schemaPromise ??= ensureRuntimeSchema("star-sheets-v1", `
    create table if not exists app_star_sheets_sources (
      id uuid primary key default gen_random_uuid(),
      unit_id uuid not null unique references app_units(id) on delete restrict,
      spreadsheet_id text not null,
      range_a1 text not null default 'A1:AZ10000',
      active boolean not null default true,
      sync_status text not null default 'idle' check (sync_status in ('idle','running','error')),
      sync_started_at timestamptz,
      last_synced_at timestamptz,
      last_success_at timestamptz,
      last_error text,
      created_by uuid references app_users(id) on delete set null,
      updated_at timestamptz not null default now()
    );
  `).catch(e => { schemaPromise = null; throw e; });
  return schemaPromise;
}
function readCredentials(): Credentials | null {
  const rawB64 = process.env.STAR_FINANCIAL_GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON_BASE64?.trim();
  const raw = rawB64 ? Buffer.from(rawB64, "base64").toString("utf8") :
    process.env.STAR_FINANCIAL_GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) return null;
  try {
    const creds = JSON.parse(raw) as Record<string, unknown>;
    if (typeof creds.client_email !== "string" ||
        !creds.client_email.endsWith(".gserviceaccount.com") ||
        typeof creds.private_key !== "string" ||
        !creds.private_key.includes("BEGIN PRIVATE KEY")) return null;
    return { client_email: creds.client_email, private_key: creds.private_key };
  } catch { return null; }
}

export function normalizeSpreadsheetId(value: string) {
  const input = value.trim();
  const link = /^https:\/\/docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]{20,128})(?:\/[^?#]*)?(?:[?#].*)?$/i.exec(input);
  const id = link?.[1] ?? (/^[A-Za-z0-9_-]{20,128}$/.test(input) ? input : "");
  if (!id) throw new Error("Informe um link válido do Google Sheets.");
  return id;
}
export function validateRange(value: string) {
  const range = value.trim() || "A1:AZ10000";
  if (range.length > 120 || !/^[a-zA-Z0-9 _'!:$-]+$/.test(range) ||
      /[\r\n]/.test(range)) throw new Error("Intervalo A1 inválido.");
  return range;
}
export async function getSheetSettings(unitId: string) {
  await ensureStarSheetsSchema();
  const result = await queryDb<SheetSettings>(
    `select * from app_star_sheets_sources where unit_id=$1 limit 1`, [unitId]
  );
  const source = result.rows[0];
  const creds = readCredentials();
  return {
    configured: !!source, credentialsReady: !!creds,
    serviceAccountEmail: creds?.client_email ?? null,
    spreadsheetId: source?.spreadsheet_id ?? null, range: source?.range_a1 ?? "A1:AZ10000",
    active: source?.active ?? false, status: source?.sync_status ?? "idle",
    lastSyncedAt: source?.last_synced_at ?? null, lastSuccessAt: source?.last_success_at ?? null,
    lastError: source?.last_error ?? null,
  };
}
export async function saveSheetSettings(unitId: string, userId: string, sheetUrl: string, range: string) {
  const id = normalizeSpreadsheetId(sheetUrl);
  const a1 = validateRange(range);
  await ensureStarSheetsSchema();
  await queryDb(`insert into app_star_sheets_sources(unit_id,spreadsheet_id,range_a1,created_by,active)
    values($1,$2,$3,$4,true)
    on conflict(unit_id) do update set spreadsheet_id=excluded.spreadsheet_id,
    range_a1=excluded.range_a1,active=true,sync_status='idle',sync_started_at=null,
    last_error=null,updated_at=now()`, [unitId,id,a1,userId]);
  return getSheetSettings(unitId);
}

async function getAccessToken(credentials: Credentials) {
  if (accessCache?.email === credentials.client_email && accessCache.expires > Date.now() + 90_000)
    return accessCache.token;
  const now = Math.floor(Date.now()/1000);
  const encode = (obj: Record<string, unknown>) => Buffer.from(JSON.stringify(obj)).toString("base64url");
  const jwtBody = encode({ iss: credentials.client_email, scope: scopes,
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now+3300 });
  const jwtHead = encode({ alg: "RS256", typ: "JWT" });
  const unsigned = jwtHead + "." + jwtBody;
  const signer = createSign("RSA-SHA256"); signer.update(unsigned);
  const signature = signer.sign(credentials.private_key).toString("base64url");
  const form = new URLSearchParams({
    grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    assertion: unsigned + "." + signature,
  });
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", body: form,
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) throw new Error("Credenciais do Google Sheets recusadas. Verifique a conta de serviço.");
  const result = await response.json() as { access_token?: string; expires_in?: number };
  if (!result.access_token) throw new Error("Google Sheets não retornou uma sessão válida.");
  accessCache = { email: credentials.client_email, token: result.access_token,
    expires: Date.now() + Math.min(3300, result.expires_in ?? 3600)*1000 };
  return result.access_token;
}
function toCsv(values: unknown[][]) {
  return values.map(row => row.map(cell => {
    const raw = typeof cell === "string" ? cell : cell == null ? "" : String(cell);
    return '"' + raw.replace(/"/g, '""') + '"';
  }).join(",")).join("\n");
}
async function readSheet(creds: Credentials, sheet: SheetSettings) {
  const token = await getAccessToken(creds);
  const url = new URL(`https://sheets.googleapis.com/v4/spreadsheets/${sheet.spreadsheet_id}/values/${encodeURIComponent(sheet.range_a1)}`);
  url.searchParams.set("valueRenderOption", "FORMATTED_VALUE");
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 403 || res.status === 404)
    throw new Error("Planilha indisponível. Compartilhe-a com o e-mail da conta de serviço (Leitor).");
  if (!res.ok) throw new Error("Não foi possível consultar a planilha no Google Sheets.");
  const data = await res.json() as { values?: unknown[][] };
  const rows = data.values ?? [];
  if (rows.length < 2) throw new Error("A planilha deve ter cabeçalho e ao menos um aluno.");
  if (rows.length > 10_001) throw new Error("Limite de 10 mil linhas por sincronização.");
  if (!Array.isArray(rows) || rows.some(row => !Array.isArray(row) || row.length > 60))
    throw new Error("Formato de planilha incompatível.");
  return toCsv(rows);
}
export async function syncSheet(unitId: string, userId: string|null) {
  await ensureStarSheetsSchema();
  const creds = readCredentials();
  if (!creds) throw new Error("Configure a variável STAR_FINANCIAL_GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON_BASE64 no EasyPanel.");
  const claimed = await queryDb<SheetSettings>(
    `update app_star_sheets_sources set sync_status='running',sync_started_at=now(),
      last_error=null,updated_at=now()
    where unit_id=$1 and active and (
      sync_status<>'running' or sync_started_at < now() - interval '15 minutes')
    returning *`, [unitId]
  );
  const sheet = claimed.rows[0];
  if (!sheet) throw new Error("Planilha não configurada ou uma sincronização já está em andamento.");
  try {
    const csv = await readSheet(creds, sheet);
    const result = await importCollectionCsv(
      unitId,userId,csv,"google_sheets",sheet.spreadsheet_id + "!" + sheet.range_a1
    );
    await queryDb(`update app_star_sheets_sources set sync_status='idle',sync_started_at=null,
      last_synced_at=now(),last_success_at=now(),last_error=null,updated_at=now()
      where unit_id=$1`,[unitId]);
    return result;
  } catch (error) {
    const description = error instanceof Error ? error.message.slice(0,250) : "Falha de sincronização.";
    await queryDb(`update app_star_sheets_sources set sync_status='error',sync_started_at=null,
      last_synced_at=now(),last_error=$2,updated_at=now() where unit_id=$1`,
      [unitId,description]).catch(() => undefined);
    throw error;
  }
}
