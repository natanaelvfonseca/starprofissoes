import { randomBytes } from "node:crypto";
import { recoverPairing } from "@/lib/star-pairing";
import type { QueryResultRow } from "pg";
import { ensureRuntimeSchema, queryDb, withTransaction } from "@/lib/server/db";

/**
 * Canal exclusivo da Star no motor WAHA compartilhado com a Growup.
 * Nunca acessa dados ou sessões pertencentes à Growup.
 * NÃO habilita disparos de cobrança: o canal serve apenas para pareamento e status.
 */
type ChannelRow = QueryResultRow & {
  unit_id: string;
  session_name: string;
  state: "new" | "starting" | "ready" | "stopped" | "error";
  started_at: string | null;
  created_at: string;
};
type RemoteSession = {
  name?: string; status?: string; me?: { id?: string; pushName?: string; name?: string } | null;
};
let schemaReady: Promise<void> | null = null;

export function ensureStarWhatsappSchema() {
  schemaReady ??= ensureRuntimeSchema("star-whatsapp-qr-v1", `
    create table if not exists app_star_whatsapp_connections (
      unit_id uuid primary key references app_units(id) on delete restrict,
      session_name text not null unique,
      state text not null default 'new' check (state in ('new','starting','ready','stopped','error')),
      started_at timestamptz,
      created_by uuid not null references app_users(id),
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
  `).catch(error => { schemaReady = null; throw error; });
  return schemaReady;
}

function wahaConfiguration() {
  const raw = process.env.STAR_FINANCIAL_WAHA_BASE_URL?.trim() || "";
  const key = process.env.STAR_FINANCIAL_WAHA_API_KEY?.trim() || "";
  if (!raw || !key || key.length < 24) return null;
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  if (!["http:","https:"].includes(url.protocol) || url.username || url.password ||
      url.pathname !== "/" || url.search || url.hash) return null;
  return { baseUrl: url.origin, key };
}

type WahaResult = { response: Response; json: unknown };
async function waha(path: string, method: "GET" | "POST" | "PUT" | "DELETE" = "GET", body?: Record<string,unknown>): Promise<WahaResult> {
  const cfg = wahaConfiguration();
  if (!cfg) throw new Error("Integração WAHA indisponível: configure as credenciais no EasyPanel.");
  const response = await fetch(cfg.baseUrl + path, {
    method,
    headers: { "X-Api-Key": cfg.key, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(12_000),
    cache: "no-store",
  });
  const json = await response.json().catch(() => null);
  return { response, json };
}
function isSession(result: unknown, name: string): result is RemoteSession {
  return typeof result === "object" && result !== null &&
    (result as RemoteSession).name === name &&
    typeof (result as RemoteSession).status === "string";
}
function phoneFromSession(session: RemoteSession) {
  const id = session.me?.id || "";
  const digits = id.split("@")[0]?.replace(/\D/g,"") || "";
  return digits.length >= 10 && digits.length <= 15 ? "+" + digits : null;
}
async function readChannel(unitId:string) {
  const result = await queryDb<ChannelRow>(
    "select unit_id,session_name,state,started_at::text,created_at::text from app_star_whatsapp_connections where unit_id=$1 limit 1",
    [unitId],
  );
  return result.rows[0] || null;
}
function permittedName(name:string) { return /^star_[a-f0-9]{8}_[a-f0-9]{16}$/.test(name); }
export async function connectionStatus(unitId:string) {
  await ensureStarWhatsappSchema();
  const cfg = wahaConfiguration();
  const channel = await readChannel(unitId);
  const base = { configured: Boolean(cfg), hasSession: Boolean(channel),
    status:"NOT_CONNECTED", connected:false, phoneNumber:null as string|null,
    qrReady:false, messageSendingEnabled:false };
  if (!channel || !cfg) return base;
  if (!permittedName(channel.session_name)) return { ...base, status:"CONFIGURATION_ERROR" };
  try {
    const remote = await waha("/api/sessions/" + encodeURIComponent(channel.session_name));
    if (remote.response.status === 404) return { ...base, status:"NOT_CONNECTED" };
    if (!remote.response.ok || !isSession(remote.json, channel.session_name))
      return { ...base, status:"UNAVAILABLE" };
    const status = remote.json.status || "UNAVAILABLE";
    return { ...base, status, connected:status === "WORKING",
      phoneNumber:phoneFromSession(remote.json),
      qrReady:status==="SCAN_QR_CODE" || status==="STARTING" };
  } catch { return { ...base, status:"UNAVAILABLE" }; }
}

export async function startConnection(unitId:string,userId:string) {
  await ensureStarWhatsappSchema();
  if (!wahaConfiguration()) throw new Error("Configure o acesso ao WAHA no EasyPanel antes de conectar.");
  const name = await withTransaction(async client => {
    await client.query("select pg_advisory_xact_lock(hashtext($1))", ["star_waha_" + unitId]);
    await client.query(
      `insert into app_star_whatsapp_connections(unit_id,session_name,state,created_by)
       values($1,$2,'new',$3) on conflict(unit_id) do nothing`,
      [unitId,"star_"+unitId.replace(/-/g,"").slice(0,8)+"_"+randomBytes(8).toString("hex"),userId],
    );
    const claim = await client.query<ChannelRow>(
      `update app_star_whatsapp_connections set state='starting',started_at=now(),updated_at=now()
       where unit_id=$1 and (state<>'starting' or started_at<now()-interval '90 seconds')
       returning *`,[unitId],
    );
    if (!claim.rowCount) throw new Error("A conexão já está sendo preparada. Atualize o status.");
    return claim.rows[0].session_name;
  });
  if (!permittedName(name)) throw new Error("Identificador da sessão inválido.");
  try {
    const present = await waha("/api/sessions/" + encodeURIComponent(name));
    if (present.response.ok && !isSession(present.json,name)) throw new Error("Identidade remota inválida.");
    if (present.response.status !== 404 && !present.response.ok)
      throw new Error("O serviço WhatsApp não respondeu à consulta de sessão.");
    if (present.response.status === 404) {
      const created = await waha("/api/sessions","POST",{
        name,start:false,config:{ignore:{status:true,broadcast:true,channels:true,groups:true}},
      });
      // 422 = sessão já existente (apenas nome reservado no banco da Star).
      if (!created.response.ok && created.response.status !== 422)
        throw new Error("Não foi possível criar a sessão no serviço WhatsApp.");
      const after = await waha("/api/sessions/" + encodeURIComponent(name));
      if (!after.response.ok || !isSession(after.json,name))
        throw new Error("Sessão criada sem confirmação de identidade.");
    }
    const latest = await waha("/api/sessions/" + encodeURIComponent(name));
    if (!latest.response.ok || !isSession(latest.json,name))
      throw new Error("Não foi possível validar a conexão no WAHA.");
    const path = "/api/sessions/" + encodeURIComponent(name);
    await recoverPairing(latest.json.status ?? "", {
      read: async () => {
        const result = await waha(path);
        if (!result.response.ok || !isSession(result.json,name))
          throw new Error("Não foi possível validar a sessão no WAHA.");
        return result.json.status ?? "";
      },
      stop: async () => {
        const result = await waha(path + "/stop","POST",{});
        if (!result.response.ok && result.response.status !== 422)
          throw new Error("Não foi possível preparar a sessão para novo pareamento.");
      },
      start: async () => {
        const result = await waha(path + "/start","POST",{});
        if (!result.response.ok && result.response.status !== 422)
          throw new Error("Não foi possível iniciar a conexão.");
      },
      delay: () => new Promise(resolve => setTimeout(resolve, 600)),
    });
    await queryDb("update app_star_whatsapp_connections set state='ready',started_at=null,updated_at=now() where unit_id=$1 and session_name=$2",[unitId,name]);
  } catch (e) {
    await queryDb("update app_star_whatsapp_connections set state='error',started_at=null,updated_at=now() where unit_id=$1 and session_name=$2",[unitId,name]).catch(()=>undefined);
    throw e;
  }
  return connectionStatus(unitId);
}

export async function stopConnection(unitId:string) {
  await ensureStarWhatsappSchema();
  const channel = await readChannel(unitId);
  if (!channel) return connectionStatus(unitId);
  if (!permittedName(channel.session_name)) throw new Error("Identificador inválido.");
  const status = await waha("/api/sessions/" + encodeURIComponent(channel.session_name));
  if (status.response.ok && isSession(status.json,channel.session_name) && status.json.status !== "STOPPED") {
    const stopped = await waha("/api/sessions/" + encodeURIComponent(channel.session_name) + "/stop","POST",{});
    if (!stopped.response.ok && stopped.response.status !== 422)
      throw new Error("Não foi possível pausar a sessão.");
  } else if (status.response.status !== 404 && !status.response.ok) {
    throw new Error("WAHA não respondeu à solicitação de pausa.");
  }
  await queryDb("update app_star_whatsapp_connections set state='stopped',started_at=null,updated_at=now() where unit_id=$1",[unitId]);
  return connectionStatus(unitId);
}
export async function connectionQr(unitId:string) {
  await ensureStarWhatsappSchema();
  const channel = await readChannel(unitId);
  if (!channel || !permittedName(channel.session_name)) return null;
  const cfg = wahaConfiguration();
  if (!cfg) return null;
  const status = await waha("/api/sessions/" + encodeURIComponent(channel.session_name));
  if (!status.response.ok || !isSession(status.json,channel.session_name) ||
     !["SCAN_QR_CODE","STARTING"].includes(status.json.status??"")) return null;
  const response = await fetch(cfg.baseUrl+"/api/"+encodeURIComponent(channel.session_name)+"/auth/qr?format=image",{
    headers: { "X-Api-Key":cfg.key },
    signal:AbortSignal.timeout(12_000),cache:"no-store",
  });
  if (!response.ok) return null;
  const type = response.headers.get("content-type") || "";
  if (!type.startsWith("image/png") && !type.startsWith("image/jpeg")) return null;
  const buffer = await response.arrayBuffer();
  if (!buffer.byteLength || buffer.byteLength > 512_000) return null;
  return { bytes: buffer, type };
}

/** Read-only: one existing direct chat, no media, no seen receipt, no sending. */
export async function readExistingFinancialChat(unitId:string,phone:string){
 await ensureStarWhatsappSchema();
 if(!/^\d{10,15}$/.test(phone))throw Error("Telefone não confirmado.");
 const channel=await readChannel(unitId);
 if(!channel||channel.state==="stopped"||!permittedName(channel.session_name))throw Error("Conexão indisponível.");
 const remote=await waha("/api/sessions/"+encodeURIComponent(channel.session_name));
 if(!remote.response.ok||!isSession(remote.json,channel.session_name)||remote.json.status!=="WORKING")throw Error("Conexão indisponível.");
 const params=new URLSearchParams({limit:"100",downloadMedia:"false","filter.timestamp.gte":String(Math.floor(Date.now()/1000)-30*86400)});
 const result=await waha("/api/"+encodeURIComponent(channel.session_name)+"/chats/"+encodeURIComponent(phone+"@c.us")+"/messages?"+params.toString());
 if(!result.response.ok||!Array.isArray(result.json))throw Error("Não foi possível consultar esta conversa.");
 return {session:channel.session_name,messages:result.json};
}

// Configure only the already-bound Star session. Preserve every existing setting.
export async function configureReceivedWebhook(unitId:string,name:string,key:string){
 const channel=await readChannel(unitId);
 if(!channel||channel.session_name!==name||!permittedName(name))throw Error("Sessão inválida.");
 const path="/api/sessions/"+encodeURIComponent(name);
 const existing=await waha(path);
 if(!existing.response.ok||!isSession(existing.json,name)||existing.json.status!=="WORKING")throw Error("WhatsApp não conectado.");
 const config=(existing.json as RemoteSession & {config?:Record<string,unknown>}).config;
 if(!config||typeof config!=="object"||Array.isArray(config))throw Error("Configuração remota não confirmada.");
 const hooks=config.webhooks??[];
 if(!Array.isArray(hooks))throw Error("Webhooks existentes não confirmados.");
 const url="https://crm.starprofissoes.com.br/api/webhooks/star-inbox";
 const previous=hooks.find(h=>h&&typeof h==="object"&&h.url===url);
 const webhooks=hooks.filter(h=>!h||typeof h!=="object"||h.url!==url);
 webhooks.push({...previous,url,events:["message","message.any","message.ack"],hmac:{key}});
 const result=await waha(path,"PUT",{config:{...config,webhooks}});
 if(!result.response.ok)throw Error("WAHA não confirmou a configuração da caixa de entrada.");
}

// Growup contact lookup: use LID as the profile-picture address, never its digits as a phone.
export async function readInboxContact(unitId:string,session:string,chat:string){
 const channel=await readChannel(unitId);
 if(!channel||channel.session_name!==session||channel.state==="stopped"||!permittedName(session)||!/^\d{5,24}@(c\.us|lid)$/.test(chat))return null;
 const r=await waha("/api/sessions/"+encodeURIComponent(session));
 if(!r.response.ok||!isSession(r.json,session)||r.json.status!=="WORKING")return null;
 const q=new URLSearchParams({session,contactId:chat});
 const [mapping,contact,avatar]=await Promise.all([
  chat.endsWith("@lid")?waha("/api/"+encodeURIComponent(session)+"/lids/"+encodeURIComponent(chat.split("@")[0])).catch(()=>null):Promise.resolve(null),
  waha("/api/contacts?"+q).catch(()=>null),
  waha("/api/contacts/profile-picture?"+q).catch(()=>null),
 ]);
 const obj=(r:WahaResult|null)=>r?.response.ok&&r.json&&typeof r.json==="object"?r.json as Record<string,unknown>:{};
 return {phoneJid:obj(mapping).pn,displayName:obj(contact).pushname??obj(contact).pushName??obj(contact).name,avatarUrl:obj(avatar).profilePictureURL};
}

// Scope limited to a previously recorded inbound reply to the five-contact pilot.
export async function replyToStarPilot(unitId:string,session:string,chat:string,body:string){
 const channel=await readChannel(unitId);
 if(!channel||channel.session_name!==session||channel.state!=="ready"||!permittedName(session)||!/^\d{10,15}@c\.us$/.test(chat))throw Error("Canal indisponível");
 const status=await waha("/api/sessions/"+encodeURIComponent(session));
 if(!status.response.ok||!isSession(status.json,session)||status.json.status!=="WORKING")throw Error("Canal indisponível");
 return waha("/api/sendText","POST",{session,chatId:chat,text:body});
}
