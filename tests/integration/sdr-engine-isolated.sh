#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
PGBIN="${PG_BINDIR:-$(pg_config --bindir)}"
# Local-only, empty database. No production credentials or real network calls.
test -f .output/server/index.mjs || { echo "Run npm run build first"; exit 1; }
work=$(mktemp -d "${TMPDIR:-/tmp}/star-sdr-engine-test.XXXXXX")
read -r dbport appport < <(python3 -c 'import socket; a=socket.socket(); b=socket.socket(); a.bind(("127.0.0.1",0)); b.bind(("127.0.0.1",0)); print(a.getsockname()[1],b.getsockname()[1])')
echo "ISOLATED_TEST=$work"
app=""
cleanup(){ if [ -n "$app" ]; then kill "$app" 2>/dev/null || true; fi; "$PGBIN/pg_ctl" -D "$work/db" -m immediate stop >/dev/null 2>&1 || true; }
trap cleanup EXIT
"$PGBIN/initdb" -D "$work/db" -U sdrtest -A trust --no-locale -E UTF8 >"$work/init.log"
"$PGBIN/pg_ctl" -D "$work/db" -l "$work/postgres.log" -o "-h 127.0.0.1 -p $dbport -k $work" start >/dev/null
export PGHOST=127.0.0.1 PGPORT="$dbport" PGUSER=sdrtest PGDATABASE=postgres
psql="$PGBIN/psql"
"$psql" -v ON_ERROR_STOP=1 -q -f db/migrations/001_auth_multitenancy.sql
"$psql" -v ON_ERROR_STOP=1 -q <<'SQL'
insert into app_units(id,name,slug) values('11111111-1111-4111-8111-111111111111','SDR QA','sdr-qa');
insert into app_users(id,email,name,role,primary_unit_id,password_hash) values('22222222-2222-4222-8222-222222222222','qa@example.invalid','QA','CEO','11111111-1111-4111-8111-111111111111','not-a-real-password');
SQL
cat > "$work/mock.mjs" <<'JS'
import {appendFileSync} from "node:fs";
// Fix only the send-window formatter for deterministic tests at any local time.
const formatter=Intl.DateTimeFormat;
Intl.DateTimeFormat=function(locale,options){
 if(options?.timeZone==="America/Sao_Paulo"&&options?.hourCycle==="h23"&&options?.weekday==="short")return {formatToParts:()=>[{type:"weekday",value:"Mon"},{type:"hour",value:"10"}]};
 return new formatter(locale,options);
};
Intl.DateTimeFormat.prototype=formatter.prototype;
Intl.DateTimeFormat.supportedLocalesOf=formatter.supportedLocalesOf;
globalThis.fetch=async(input,init)=>{
 const url=typeof input==="string"?input:input instanceof URL?input.href:input.url;
 if(url==="https://api.openai.com/v1/audio/transcriptions"){
  if(!(init.body instanceof FormData))throw Error("expected multipart");
  return Response.json({text:"Qual o valor do curso?"});
 }
 if(url==="https://api.openai.com/v1/responses"){
  const req=JSON.parse(init.body),attachment=req.input[0].content[1];
  if(req.store!==false||!["input_file","input_image"].includes(attachment.type))throw Error("bad media request");
  return Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:"Gostaria de saber a data da turma."}]}]});
 }
 if(url.startsWith("https://api.openai.com/")){
  const req=JSON.parse(init.body),ctx=JSON.parse(req.messages[1].content);
  if(ctx.message.includes("QA_FAIL_MODEL"))return new Response("isolated model failure",{status:503});
  const handoff=ctx.message.includes("matrícula");
  const decision={reply:"Olá! Sou a assistente virtual da Star.",action:handoff?"handoff":"reply",interest:handoff?"high":"medium",summary:"Teste isolado",nextFollowupHours:null,evidence:[]};
  return Response.json({choices:[{message:{content:JSON.stringify(decision)}}]});
 }
 if(url.startsWith("http://sdr-test.invalid/")){
  if(url.includes("/instance/connectionState/"))return Response.json({instance:{state:url.includes("deadbeefdeadbeef")?"close":"open"}});
  if(url.includes("/chat/getBase64FromMediaMessage/")){
   const req=JSON.parse(init.body),id=req.message.key.id;
   if(req.message.key.fromMe!==false||!req.message.key.remoteJid.endsWith("@s.whatsapp.net"))throw Error("bad media key");
   const raw=id==="qa-media-audio"?Buffer.from("OggS synthetic"):id==="qa-media-image"?Buffer.from([255,216,255,0]):id==="qa-media-pdf"?Buffer.from("%PDF-1.7 synthetic"):Buffer.from("MZ");
   return Response.json({base64:raw.toString("base64")});
  }
  if(url.includes("/message/sendText/")){
   const payload=JSON.parse(init.body);
   appendFileSync(process.env.SDR_TEST_SEND_LOG,JSON.stringify(payload)+"\n");
   if((payload.number.endsWith("2222")||payload.number.endsWith("4444")))return Response.json({status:"unknown"});
   return Response.json({key:{id:"mock-provider-1",fromMe:true}});
  }
  return Response.json({});
 }
 throw Error("External network denied in isolated test");
};
JS
export SDR_TEST_SEND_LOG="$work/sends.jsonl"
env -i PATH="$PATH" HOME="$HOME" PORT="$appport" HOST=127.0.0.1 NODE_ENV=production DATABASE_URL="postgresql://sdrtest@127.0.0.1:$dbport/postgres" CRON_SECRET="isolated-test-secret" OPENAI_API_KEY="mock-only" EVOLUTION_API_URL="http://sdr-test.invalid" EVOLUTION_API_KEY="mock-only" STAR_SDR_HOURLY_ATTEMPTS=6 SDR_TEST_SEND_LOG="$work/sends.jsonl" node --import "$work/mock.mjs" .output/server/index.mjs >"$work/app.log" 2>&1 &
app=$!
for n in 1 2 3 4 5 6 7 8; do curl -s -o /dev/null http://127.0.0.1:$appport/ && break; sleep 1; done
cron(){ curl -fsS -X POST -H 'Authorization: Bearer isolated-test-secret' "http://127.0.0.1:$appport/api/cron/sdr-review"; echo; }
echo INITIAL; cron
"$psql" -v ON_ERROR_STOP=1 -q <<'SQL'
update app_system_settings set value='false' where key='system_locked';
insert into app_courses(id,unit_id,name,value) values('33333333-3333-4333-8333-333333333333','11111111-1111-4111-8111-111111111111','Curso QA',300);
insert into app_course_attendances(id,unit_id,course_id,city,city_normalized,state,class_date) values('44444444-4444-4444-8444-444444444444','11111111-1111-4111-8111-111111111111','33333333-3333-4333-8333-333333333333','QA','qa','SP',current_date+10);
insert into app_sdr_lists(id,unit_id,attendance_id,course_id,name,source,goal,request_id,payload_hash,input_count,invalid_count,duplicate_count) values('55555555-5555-4555-8555-555555555555','11111111-1111-4111-8111-111111111111','44444444-4444-4444-8444-444444444444','33333333-3333-4333-8333-333333333333','QA','Teste fictício','activation',gen_random_uuid(),'qa',2,0,0);
insert into app_sdr_agent_versions(id,unit_id,version,name,instructions,max_followups,status) values('66666666-6666-4666-8666-666666666666','11111111-1111-4111-8111-111111111111',1,'QA','Teste isolado da IA',2,'published');
insert into app_sdr_campaigns(id,unit_id,list_id,agent_version_id,status,autonomous) values('77777777-7777-4777-8777-777777777777','11111111-1111-4111-8111-111111111111','55555555-5555-4555-8555-555555555555','66666666-6666-4666-8666-666666666666','planning',true);
insert into app_sdr_list_contacts(id,unit_id,list_id,full_name,phone,source_row,state,reason) values('88888888-8888-4888-8888-888888888881','11111111-1111-4111-8111-111111111111','55555555-5555-4555-8555-555555555555','Pessoa fictícia A','5511999991111',1,'ready','qa'),('88888888-8888-4888-8888-888888888882','11111111-1111-4111-8111-111111111111','55555555-5555-4555-8555-555555555555','Pessoa fictícia B','5511999992222',2,'ready','qa');
insert into app_sdr_members(id,unit_id,campaign_id,contact_id,phone,permission_ref,human_paused) values('99999999-9999-4999-8999-999999999991','11111111-1111-4111-8111-111111111111','77777777-7777-4777-8777-777777777777','88888888-8888-4888-8888-888888888881','5511999991111','Permissão fictícia de teste',false),('99999999-9999-4999-8999-999999999992','11111111-1111-4111-8111-111111111111','77777777-7777-4777-8777-777777777777','88888888-8888-4888-8888-888888888882','5511999992222','Permissão fictícia de teste',true);
insert into app_sdr_jobs(unit_id,member_id,kind,due_at) values('11111111-1111-4111-8111-111111111111','99999999-9999-4999-8999-999999999991','activation',now()),('11111111-1111-4111-8111-111111111111','99999999-9999-4999-8999-999999999992','activation',now());
insert into app_sdr_whatsapp_connections(unit_id,session_name,enabled,created_by,webhook_token,webhook_configured_at) values('11111111-1111-4111-8111-111111111111','star_sdr_11111111111141118111111111111111_abcdef0123456789',true,'22222222-2222-4222-8222-222222222222',repeat('a',64),now());
SQL
"$psql" -v ON_ERROR_STOP=1 -q -c "update app_sdr_campaigns set autonomous=false;"
echo PREPARATION_ONLY; cron
test ! -e "$work/sends.jsonl"
"$psql" -v ON_ERROR_STOP=1 -q -c "update app_sdr_campaigns set autonomous=true; update app_system_settings set value='true' where key='system_locked';"
echo LOCKED; cron
test ! -e "$work/sends.jsonl"
"$psql" -v ON_ERROR_STOP=1 -q -c "update app_system_settings set value='false' where key='system_locked';"
echo FIRST_SEND; cron
echo NO_DUPLICATE_OR_PAUSED; cron
"$psql" -At -c "select state,count(*) from app_sdr_dispatches group by state; select kind,state,count(*) from app_sdr_jobs group by kind,state order by kind,state;"
test "$(wc -l < "$work/sends.jsonl" | tr -d ' ')" = 1
test "$("$psql" -At -c "select count(*) from app_sdr_dispatches where state='sent'")" = 1
# Trigger inbound twice using the same fictional provider id.
payload=$(python3 -c 'import json,time;print(json.dumps({"event":"messages.upsert","instance":"star_sdr_11111111111141118111111111111111_abcdef0123456789","data":{"key":{"id":"qa-inbound-1","remoteJid":"123456789012345@lid","remoteJidAlt":"551199991111@s.whatsapp.net","fromMe":False},"message":{"conversation":"Quero fazer a matrícula"},"messageTimestamp":int(time.time())}}))')
curl -fsS -o /dev/null -w 'INBOUND_LID=%{http_code}\n' -X POST -H 'Content-Type: application/json' --data "$payload" "http://127.0.0.1:$appport/api/webhooks/sdr-inbound?token=$(printf '%064d' 0 | tr 0 a)"
# The same provider message may later arrive with the canonical PN.
canonical=$(python3 -c 'import json,sys; x=json.loads(sys.argv[1]);x["data"]["key"]["remoteJid"]="5511999991111@s.whatsapp.net";x["data"]["key"].pop("remoteJidAlt");print(json.dumps(x))' "$payload")
curl -fsS -o /dev/null -w 'INBOUND_PN_REPLAY=%{http_code}\n' -X POST -H 'Content-Type: application/json' --data "$canonical" "http://127.0.0.1:$appport/api/webhooks/sdr-inbound?token=$(printf '%064d' 0 | tr 0 a)"
test "$("$psql" -At -c "select count(*) from app_sdr_inbound_messages")" = 1
echo HANDOFF; cron
test "$("$psql" -At -c "select handoff_ack_state from app_sdr_dispatches where state='handoff'")" = sent
test "$("$psql" -At -c "select count(*) from app_leads where observations like '%Última solicitação: Quero fazer a matrícula%' and observations like '%Resumo da IA:%'")" = 1
test "$("$psql" -At -c "select count(*) from app_leads l join app_pipeline_columns p on p.id=l.pipeline_column_id where l.acquisition_channel_name_snapshot='SDR WhatsApp' and l.shared_queue and p.semantic_stage='Qualificado'")" = 1
"$psql" -v ON_ERROR_STOP=1 -q -c "update app_sdr_members set human_paused=false,updated_at=now() where id='99999999-9999-4999-8999-999999999992';"
echo UNCERTAIN; cron
echo NO_REPLAY; cron
test "$("$psql" -At -c "select count(*) from app_sdr_dispatches where state='uncertain'")" = 1
test "$(wc -l < "$work/sends.jsonl" | tr -d ' ')" = 3
# Authenticated read-only UI routes using a session in the isolated database.
"$psql" -v ON_ERROR_STOP=1 -q <<'SQL'
insert into app_sessions(user_id,token_hash,active_unit_id,expires_at)
 values('22222222-2222-4222-8222-222222222222',translate(rtrim(encode(digest('sdr-local-test-session','sha256'),'base64'),'='),'+/','-_'),'11111111-1111-4111-8111-111111111111',now()+interval '1 hour');
SQL
base="http://127.0.0.1:$appport/api/sdr/attendance?unitId=11111111-1111-4111-8111-111111111111"
cookie='star_session=sdr-local-test-session'
curl -fsS -b "$cookie" "$base&view=inbox" >"$work/inbox.json"
curl -fsS -b "$cookie" "$base&view=inbox&stage=transferred" >"$work/kanban.json"
curl -fsS -b "$cookie" "$base&view=thread&member=99999999-9999-4999-8999-999999999991" >"$work/thread.json"
curl -fsS -b "$cookie" "$base&view=metrics" >"$work/metrics.json"
python3 - "$work" <<'PYTEST'
import json,sys,pathlib
p=pathlib.Path(sys.argv[1])
get=lambda name:json.loads((p/(name+".json")).read_text())
assert get("inbox")["total"]==2
assert get("kanban")["total"]==1
t=get("thread")
assert t["contact"]["state"]=="transferred"
assert sum(x["kind"]=="inbound" for x in t["messages"])==1
assert sum(x["kind"]=="outbound" for x in t["messages"])==2
assert t["contact"]["handoff_ack_state"]=="sent"
assert any("encaminhado à equipe comercial" in x["body"] for x in t["messages"] if x["kind"]=="outbound")
assert sum(x["kind"]=="event" for x in t["messages"])==1
m=get("metrics")
assert [m[k] for k in ("imported","contacted","replied","qualified","transferred","enrolled","uncertain")]==[2,1,1,1,1,0,1],m
print("INBOX_KANBAN_METRICS_OK")
PYTEST
test "$(curl -s -o /dev/null -w '%{http_code}' "$base&view=metrics")" = 401
test "$(curl -s -b "$cookie" -o /dev/null -w '%{http_code}' "$base&view=thread&member=99999999-9999-4999-8999-999999999999")" = 404
# Manual chat: independent ledger, human pause, confirmed and uncertain provider outcomes.
"$psql" -v ON_ERROR_STOP=1 -q <<'SQL'
insert into app_sdr_list_contacts(id,unit_id,list_id,full_name,phone,source_row,state,reason) values
('88888888-8888-4888-8888-888888888883','11111111-1111-4111-8111-111111111111','55555555-5555-4555-8555-555555555555','Pessoa fictícia C','5511999993333',3,'ready','qa'),
('88888888-8888-4888-8888-888888888884','11111111-1111-4111-8111-111111111111','55555555-5555-4555-8555-555555555555','Pessoa fictícia D','5511999994444',4,'ready','qa');
insert into app_sdr_members(id,unit_id,campaign_id,contact_id,phone,permission_ref) values
('99999999-9999-4999-8999-999999999993','11111111-1111-4111-8111-111111111111','77777777-7777-4777-8777-777777777777','88888888-8888-4888-8888-888888888883','5511999993333','Permissão fictícia de teste'),
('99999999-9999-4999-8999-999999999994','11111111-1111-4111-8111-111111111111','77777777-7777-4777-8777-777777777777','88888888-8888-4888-8888-888888888884','5511999994444','Permissão fictícia de teste');
insert into app_sdr_jobs(unit_id,member_id,kind,due_at) values
('11111111-1111-4111-8111-111111111111','99999999-9999-4999-8999-999999999993','activation',now()),
('11111111-1111-4111-8111-111111111111','99999999-9999-4999-8999-999999999994','activation',now());
SQL
post="http://127.0.0.1:$appport/api/sdr/attendance"
manual(){ curl -fsS -b "$cookie" -H 'Content-Type: application/json' -X POST --data "$1" "$post"; }
send3='{"unitId":"11111111-1111-4111-8111-111111111111","action":"sendManual","memberId":"99999999-9999-4999-8999-999999999993","requestId":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3","message":"Mensagem humana fictícia"}'
send4='{"unitId":"11111111-1111-4111-8111-111111111111","action":"sendManual","memberId":"99999999-9999-4999-8999-999999999994","requestId":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4","message":"Teste de envio incerto"}'
manual "$send3" >"$work/manual3.json"
manual "$send3" >"$work/replay3.json"
manual "$send4" >"$work/manual4.json"
manual "$send4" >"$work/replay4.json"
test "$(wc -l < "$work/sends.jsonl" | tr -d ' ')" = 5
test "$("$psql" -At -c "select human_paused from app_sdr_members where id='99999999-9999-4999-8999-999999999993'")" = t
test "$("$psql" -At -c "select state from app_sdr_jobs where member_id='99999999-9999-4999-8999-999999999993'")" = cancelled
test "$(curl -s -b "$cookie" -H 'Content-Type: application/json' -o /dev/null -w '%{http_code}' -X POST --data "$send3" -H 'Origin: https://untrusted.invalid' "$post")" = 403
test "$(curl -s -H 'Content-Type: application/json' -o /dev/null -w '%{http_code}' -X POST --data "$send3" "$post")" = 401
test "$(curl -s -b "$cookie" -H 'Content-Type: application/json' -o /dev/null -w '%{http_code}' -X POST --data "${send4/aaaaaaaaaaa4/aaaaaaaaaaa5}" "$post")" = 409
curl -fsS -b "$cookie" "$base&view=thread&member=99999999-9999-4999-8999-999999999993" >"$work/humanthread.json"
curl -fsS -b "$cookie" "$base&view=thread&member=99999999-9999-4999-8999-999999999994" >"$work/uncertainthread.json"
python3 - "$work" <<'PYMANUAL'
import json,sys,pathlib
p=pathlib.Path(sys.argv[1])
get=lambda name:json.loads((p/(name+".json")).read_text())
assert get("manual3")["status"]=="sent",get("manual3")
assert get("replay3")["replayed"]==True
assert get("manual4")["status"]=="uncertain",get("manual4")
assert get("replay4")["replayed"]==True
t=get("humanthread")
assert t["contact"]["human_paused"]==True
assert sum(x["kind"]=="human" for x in t["messages"])==1
assert sum(x["kind"]=="note" for x in t["messages"])==0
assert get("uncertainthread")["contact"]["manual_attention"]["state"]=="uncertain"
print("MANUAL_CHAT_LEDGER_OK")
PYMANUAL
echo NO_AI_WHILE_HUMAN; cron
test "$(wc -l < "$work/sends.jsonl" | tr -d ' ')" = 5
# Uncertain manual delivery must block resume before reconciliation.
resume4='{"unitId":"11111111-1111-4111-8111-111111111111","action":"resumeContact","campaignId":"77777777-7777-4777-8777-777777777777","contactId":"88888888-8888-4888-8888-888888888884"}'
test "$(curl -s -b "$cookie" -H 'Content-Type: application/json' -o /dev/null -w '%{http_code}' -X POST --data "$resume4" "http://127.0.0.1:$appport/api/sdr/operations")" = 409
resolve_id=$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["id"])' "$work/manual4.json")
manual "{\"unitId\":\"11111111-1111-4111-8111-111111111111\",\"action\":\"resolveManual\",\"memberId\":\"99999999-9999-4999-8999-999999999994\",\"messageId\":\"$resolve_id\",\"resolution\":\"verified_not_sent\"}" >"$work/resolved.json"
test "$("$psql" -At -c "select state from app_sdr_manual_messages where id='$resolve_id'")" = verified_not_sent
echo MANUAL_RESOLUTION_OK
# Prepare a large fictional list atomically, preserving live CRM and suppression exclusions.
"$psql" -v ON_ERROR_STOP=1 -q <<'SQL'
insert into app_sdr_lists(id,unit_id,attendance_id,course_id,name,source,goal,request_id,payload_hash,input_count,invalid_count,duplicate_count)
 values('55555555-5555-4555-8555-555555555556','11111111-1111-4111-8111-111111111111','44444444-4444-4444-8444-444444444444','33333333-3333-4333-8333-333333333333','Lote QA','Origem fictícia verificada','activation',gen_random_uuid(),'qa-batch',600,0,0);
insert into app_sdr_campaigns(id,unit_id,list_id,agent_version_id,status,autonomous) values('77777777-7777-4777-8777-777777777778','11111111-1111-4111-8111-111111111111','55555555-5555-4555-8555-555555555556','66666666-6666-4666-8666-666666666666','draft',false);
insert into app_sdr_list_contacts(unit_id,list_id,full_name,phone,source_row,state,reason)
 select '11111111-1111-4111-8111-111111111111','55555555-5555-4555-8555-555555555556','Pessoa fictícia '||i,'5511980'||lpad(i::text,6,'0'),i,'review','new' from generate_series(1,599) i;
insert into app_sdr_list_contacts(unit_id,list_id,full_name,phone,source_row,state,reason)
 values('11111111-1111-4111-8111-111111111111','55555555-5555-4555-8555-555555555556','Duplicado de outra campanha','5511999993333',600,'review','new');
insert into app_sdr_suppressions(unit_id,phone,reason) values('11111111-1111-4111-8111-111111111111','5511980000001','qa-optout');
-- Existing enrolled/assigned/ambiguous CRM records are seeded via the live table.
insert into app_leads(unit_id,full_name,phone,stage) values
('11111111-1111-4111-8111-111111111111','Matriculado QA','5511980000002','Matriculado'),
('11111111-1111-4111-8111-111111111111','Ambíguo A','5511980000004','Novo lead'),
('11111111-1111-4111-8111-111111111111','Ambíguo B','11980000004','Novo lead');
insert into app_leads(unit_id,full_name,phone,stage,created_by) values
('11111111-1111-4111-8111-111111111111','Atribuído QA','5511980000003','Novo lead','22222222-2222-4222-8222-222222222222');
SQL
ops="http://127.0.0.1:$appport/api/sdr/operations"
batch='{"unitId":"11111111-1111-4111-8111-111111111111","action":"approveBatch","campaignId":"77777777-7777-4777-8777-777777777778","requestId":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","permissionRef":"Permissão fictícia para QA em lote","permissionConfirmed":true}'
batchpost(){ curl -fsS -b "$cookie" -H 'Content-Type: application/json' -X POST --data "$1" "$ops"; }
emptyplan='{"unitId":"11111111-1111-4111-8111-111111111111","action":"plan","campaignId":"77777777-7777-4777-8777-777777777778"}'
test "$(curl -s -b "$cookie" -H 'Content-Type: application/json' -o "$work/emptyplan.json" -w '%{http_code}' -X POST --data "$emptyplan" "$ops")" = 409
grep -q 'Nenhum contato preparado' "$work/emptyplan.json"
echo EMPTY_CAMPAIGN_BLOCKED
batchpost "$batch" >"$work/batch.json"
batchpost "$batch" >"$work/batchreplay.json"
curl -fsS -b "$cookie" "$ops?unitId=11111111-1111-4111-8111-111111111111&campaignId=77777777-7777-4777-8777-777777777778" >"$work/batchdetail.json"
python3 - "$work" <<'PYBATCH'
import json,sys,pathlib
p=pathlib.Path(sys.argv[1])
get=lambda name:json.loads((p/(name+".json")).read_text())
r=get("batch")
assert (r["examined"],r["prepared"],r["skipped"])==(600,595,5),r
assert r["reasons"]=={"suppressed":1,"enrolled":1,"assigned":1,"ambiguous":1,"active_campaign":1},r
assert get("batchreplay")["replayed"]==True
assert get("batchdetail")["batch"]["prepared"]==595
assert get("batchdetail")["batch"]["pending"]==4
print("BATCH_600_CONTACTS_OK")
PYBATCH
test "$("$psql" -At -c "select count(*) from app_sdr_members where campaign_id='77777777-7777-4777-8777-777777777778'")" = 595
test "$("$psql" -At -c "select count(*) from app_sdr_jobs j join app_sdr_members m on m.id=j.member_id and m.unit_id=j.unit_id where m.campaign_id='77777777-7777-4777-8777-777777777778'")" = 595
test "$("$psql" -At -c "select count(*) from app_sdr_preparation_batches")" = 1
test "$(curl -s -b "$cookie" -H 'Content-Type: application/json' -o /dev/null -w '%{http_code}' -X POST --data "${batch/true/false}" "$ops")" = 400
echo BATCH_NO_SEND; cron
test "$(wc -l < "$work/sends.jsonl" | tr -d ' ')" = 5
# Enable the already prepared synthetic batch, and create a second independent unit.
"$psql" -v ON_ERROR_STOP=1 -q <<'SQL'
update app_sdr_campaigns set status='planning',autonomous=true where id='77777777-7777-4777-8777-777777777778';
insert into app_units(id,name,slug) values('11111111-1111-4111-8111-111111111112','SDR QA 2','sdr-qa-2');
insert into app_courses(id,unit_id,name,value) values('33333333-3333-4333-8333-333333333334','11111111-1111-4111-8111-111111111112','Curso QA 2',500);
insert into app_course_attendances(id,unit_id,course_id,city,city_normalized,state,class_date) values('44444444-4444-4444-8444-444444444445','11111111-1111-4111-8111-111111111112','33333333-3333-4333-8333-333333333334','QA','qa','SP',current_date+10);
insert into app_sdr_lists(id,unit_id,attendance_id,course_id,name,source,goal,request_id,payload_hash,input_count,invalid_count,duplicate_count) values('55555555-5555-4555-8555-555555555557','11111111-1111-4111-8111-111111111112','44444444-4444-4444-8444-444444444445','33333333-3333-4333-8333-333333333334','QA 2','Teste fictício','activation',gen_random_uuid(),'qa2',10,0,0);
insert into app_sdr_agent_versions(id,unit_id,version,name,instructions,max_followups,status) values('66666666-6666-4666-8666-666666666667','11111111-1111-4111-8111-111111111112',1,'QA 2','Teste isolado da IA',2,'published');
insert into app_sdr_campaigns(id,unit_id,list_id,agent_version_id,status,autonomous) values('77777777-7777-4777-8777-777777777779','11111111-1111-4111-8111-111111111112','55555555-5555-4555-8555-555555555557','66666666-6666-4666-8666-666666666667','planning',true);
insert into app_sdr_list_contacts(unit_id,list_id,full_name,phone,source_row,state,reason)
 select '11111111-1111-4111-8111-111111111112','55555555-5555-4555-8555-555555555557','Pessoa fictícia QA2 '||i,'5521980'||lpad(i::text,6,'0'),i,'ready','qa' from generate_series(1,10) i;
insert into app_sdr_members(unit_id,campaign_id,contact_id,phone,permission_ref)
 select unit_id,'77777777-7777-4777-8777-777777777779',id,phone,'Permissão fictícia de teste' from app_sdr_list_contacts where list_id='55555555-5555-4555-8555-555555555557';
insert into app_sdr_jobs(unit_id,member_id,kind,due_at)
 select unit_id,id,case when phone='5521980000010' then 'inbound' else 'activation' end,now() from app_sdr_members where campaign_id='77777777-7777-4777-8777-777777777779';
insert into app_sdr_whatsapp_connections(unit_id,session_name,enabled,created_by,webhook_token,webhook_configured_at) values('11111111-1111-4111-8111-111111111112','star_sdr_11111111111141118111111111111112_abcdef0123456789',true,'22222222-2222-4222-8222-222222222222',repeat('b',64),now());
insert into app_sdr_inbound_messages(unit_id,member_id,session_name,provider_id,phone,body,received_at)
 select unit_id,id,'star_sdr_11111111111141118111111111111112_abcdef0123456789','qa-priority-inbound',phone,'Quanto custa?',now() from app_sdr_members where campaign_id='77777777-7777-4777-8777-777777777779' and phone='5521980000010';
SQL
echo PARALLEL_UNITS; cron
test "$(wc -l < "$work/sends.jsonl" | tr -d ' ')" = 9
test "$("$psql" -At -c "select count(*) from app_sdr_dispatches where unit_id='11111111-1111-4111-8111-111111111112' and state='sent'")" = 2
test "$("$psql" -At -c "select count(*) from app_sdr_dispatches d join app_sdr_jobs j on j.id=d.job_id where d.unit_id='11111111-1111-4111-8111-111111111112' and j.kind='inbound' and d.state='sent'")" = 1
echo HOURLY_QUOTA_FIRST; cron
test "$(wc -l < "$work/sends.jsonl" | tr -d ' ')" = 12
# A durable lease prevents another worker from starting the same unit.
"$psql" -v ON_ERROR_STOP=1 -q -c "update app_sdr_worker_state set lease=gen_random_uuid(),lease_until=now()+interval '2 minutes' where unit_id='11111111-1111-4111-8111-111111111112';"
echo LEASE_AND_QUOTA; cron
test "$(wc -l < "$work/sends.jsonl" | tr -d ' ')" = 12
"$psql" -v ON_ERROR_STOP=1 -q -c "update app_sdr_worker_state set lease=null,lease_until=null where unit_id='11111111-1111-4111-8111-111111111112';"
echo INDEPENDENT_QUOTA; cron
test "$(wc -l < "$work/sends.jsonl" | tr -d ' ')" = 14
echo BOTH_QUOTAS; cron
test "$(wc -l < "$work/sends.jsonl" | tr -d ' ')" = 14
test "$("$psql" -At -c "select count(*) from (select unit_id from app_sdr_dispatches where state in ('sent','uncertain') or handoff_ack_state='sent' group by unit_id having count(*)=6) x")" = 2
curl -fsS -b "$cookie" "$base&view=metrics" >"$work/capacity.json"
python3 - "$work/capacity.json" <<'PYCAP'
import json,sys
d=json.load(open(sys.argv[1]))
assert d["hourly_attempts"]==d["hourly_limit"]==6,d
assert d["cycle_limit"]==2,d
assert d["worker_last_run"] and d["worker_channel"]=="connected",d
print("CAPACITY_METRICS_OK")
PYCAP
# Simulate time passing in the isolated ledger, then disconnect one channel.
"$psql" -v ON_ERROR_STOP=1 -q -c "update app_sdr_dispatches set created_at=now()-interval '2 hours',handoff_ack_attempt_at=case when handoff_ack_attempt_at is not null then now()-interval '2 hours' else null end; update app_sdr_whatsapp_connections set session_name='star_sdr_11111111111141118111111111111112_deadbeefdeadbeef' where unit_id='11111111-1111-4111-8111-111111111112';"
echo DISCONNECTED_UNIT_ISOLATED; cron
test "$(wc -l < "$work/sends.jsonl" | tr -d ' ')" = 16
test "$("$psql" -At -c "select channel_state from app_sdr_worker_state where unit_id='11111111-1111-4111-8111-111111111112'")" = disconnected
echo UNIT_QUEUES_QUOTA_PRIORITY_OK
# Fail the model before any send; prove bounded retries and isolation from other jobs.
"$psql" -v ON_ERROR_STOP=1 -q <<'SQL'
update app_sdr_dispatches set created_at=now()-interval '2 hours',handoff_ack_attempt_at=case when handoff_ack_attempt_at is not null then now()-interval '2 hours' else null end;
with candidate as (
 select j.id from app_sdr_jobs j join app_sdr_members m on m.id=j.member_id and m.unit_id=j.unit_id
 where j.unit_id='11111111-1111-4111-8111-111111111111' and j.state='review' and j.kind='activation' and m.campaign_id='77777777-7777-4777-8777-777777777778' order by j.id limit 1
), updated as (
 update app_sdr_jobs set kind='inbound' where id in(select id from candidate) returning unit_id,member_id
)
insert into app_sdr_inbound_messages(unit_id,member_id,session_name,provider_id,phone,body,received_at)
 select x.unit_id,x.member_id,'star_sdr_11111111111141118111111111111111_abcdef0123456789','qa-failed-model',m.phone,'QA_FAIL_MODEL',now()
 from updated x join app_sdr_members m on m.id=x.member_id;
SQL
fail_job=$("$psql" -At -c "select j.id from app_sdr_jobs j join app_sdr_inbound_messages i on i.member_id=j.member_id and i.unit_id=j.unit_id where i.provider_id='qa-failed-model' and j.kind='inbound'")
for n in 1 2 3; do
 echo "MODEL_FAILURE_ATTEMPT=$n"; cron
 test "$("$psql" -At -c "select attempts from app_sdr_worker_retries where job_id='$fail_job'")" = "$n"
 "$psql" -v ON_ERROR_STOP=1 -q -c "update app_sdr_worker_retries set next_attempt_at=now()-interval '1 minute' where job_id='$fail_job'; update app_sdr_response_drafts set created_at=now()-interval '2 minutes' where job_id='$fail_job';"
done
test "$("$psql" -At -c "select needs_review from app_sdr_worker_retries where job_id='$fail_job'")" = t
echo HUMAN_REVIEW_AFTER_FAILURE; cron
test "$("$psql" -At -c "select attempts from app_sdr_worker_retries where job_id='$fail_job'")" = 3
test "$("$psql" -At -c "select count(*) from app_sdr_dispatches where job_id='$fail_job'")" = 0
echo RETRY_LIMIT_OK
# Authenticated control settings must affect the actual worker, not merely the UI.
control="http://127.0.0.1:$appport/api/sdr/control"
unit1=11111111-1111-4111-8111-111111111111
curl -fsS -b "$cookie" "$control?unitId=$unit1" > "$work/control-default.json"
python3 - "$work/control-default.json" <<'PYCONTROL'
import json,sys
d=json.load(open(sys.argv[1]))
assert d["revision"]==0 and d["settings"]["hourlyAttempts"]==6 and d["settings"]["enabled"] is True,d
assert d["canManage"] is True and d["history"]==[],d
PYCONTROL
controlpost(){ curl -fsS -b "$cookie" -H 'Content-Type: application/json' -X POST --data "$1" "$control"; }
policy='{"unitId":"11111111-1111-4111-8111-111111111111","revision":0,"settings":{"enabled":false,"days":[1,2,3,4,5,6],"startHour":8,"endHour":19,"hourlyAttempts":1,"perUnitCycle":1,"firstFollowupHours":48}}'
test "$(curl -s -o /dev/null -w '%{http_code}' "$control?unitId=$unit1")" = 401
test "$(curl -s -b "$cookie" -H 'Origin: https://untrusted.invalid' -H 'Content-Type: application/json' -X POST -o /dev/null -w '%{http_code}' --data "$policy" "$control")" = 403
over=$(python3 -c 'import json,sys;d=json.loads(sys.argv[1]);d["settings"]["hourlyAttempts"]=60;print(json.dumps(d))' "$policy")
test "$(curl -s -b "$cookie" -H 'Content-Type: application/json' -X POST -o /dev/null -w '%{http_code}' --data "$over" "$control")" = 400
controlpost "$policy" >"$work/control-paused.json"
test "$(curl -s -b "$cookie" -H 'Content-Type: application/json' -X POST -o /dev/null -w '%{http_code}' --data "$policy" "$control")" = 409
"$psql" -v ON_ERROR_STOP=1 -q -c "update app_sdr_dispatches set created_at=now()-interval '2 hours',handoff_ack_attempt_at=case when handoff_ack_attempt_at is not null then now()-interval '2 hours' else null end; update app_sdr_whatsapp_connections set session_name='star_sdr_11111111111141118111111111111112_abcdef0123456789' where unit_id='11111111-1111-4111-8111-111111111112';"
before=$(wc -l < "$work/sends.jsonl" | tr -d ' ')
echo CONTROL_PAUSE_UNIT_ONLY; cron
test "$(wc -l < "$work/sends.jsonl" | tr -d ' ')" = "$((before+2))"
test "$("$psql" -At -c "select count(*) from app_sdr_dispatches where unit_id='$unit1' and created_at>now()-interval '1 hour'")" = 0
"$psql" -v ON_ERROR_STOP=1 -q -c "update app_sdr_whatsapp_connections set session_name='star_sdr_11111111111141118111111111111112_deadbeefdeadbeef' where unit_id='11111111-1111-4111-8111-111111111112';"
# The mock clock is Monday at 10h Brasília; a start of 11h prevents dispatch.
outside=$(python3 -c 'import json,sys;d=json.loads(sys.argv[1]);d["revision"]=1;d["settings"]["enabled"]=True;d["settings"]["startHour"]=11;print(json.dumps(d))' "$policy")
controlpost "$outside" > "$work/control-outside.json"
before=$(wc -l < "$work/sends.jsonl" | tr -d ' ')
echo CONTROL_OUTSIDE_WINDOW; cron
test "$(wc -l < "$work/sends.jsonl" | tr -d ' ')" = "$before"
inside=$(python3 -c 'import json,sys;d=json.loads(sys.argv[1]);d["revision"]=2;d["settings"]["startHour"]=8;print(json.dumps(d))' "$outside")
controlpost "$inside" >"$work/control-active.json"
echo CONTROL_CUSTOM_QUOTA; cron
test "$(wc -l < "$work/sends.jsonl" | tr -d ' ')" = "$((before+1))"
test "$("$psql" -At -c "select count(*) from app_sdr_dispatches d join app_sdr_jobs j on j.id=d.job_id join app_sdr_jobs f on f.member_id=j.member_id and f.unit_id=j.unit_id where d.unit_id='$unit1' and d.created_at>now()-interval '1 hour' and d.state='sent' and j.kind='activation' and f.kind='followup' and f.state='queued' and abs(extract(epoch from (f.due_at-d.completed_at))-172800)<60")" = 1
echo CONTROL_QUOTA_EXHAUSTED; cron
test "$(wc -l < "$work/sends.jsonl" | tr -d ' ')" = "$((before+1))"
curl -fsS -b "$cookie" "$base&view=metrics" >"$work/control-metrics.json"
python3 - "$work/control-active.json" "$work/control-metrics.json" <<'PYCONTROL2'
import json,sys
c=json.load(open(sys.argv[1]));m=json.load(open(sys.argv[2]))
assert c["revision"]==3 and len(c["history"])==3 and c["settings"]["firstFollowupHours"]==48,c
assert m["hourly_attempts"]==m["hourly_limit"]==m["cycle_limit"]==1,m
print("CONTROL_SETTINGS_RUNTIME_OK")
PYCONTROL2
# Restore after a real (mocked) manual delivery, preserving configured delay and limits.
resume3='{"unitId":"11111111-1111-4111-8111-111111111111","action":"resumeContact","campaignId":"77777777-7777-4777-8777-777777777777","contactId":"88888888-8888-4888-8888-888888888883"}'
resumepost(){ curl -fsS -b "$cookie" -H 'Content-Type: application/json' -X POST --data "$1" "$ops"; }
before=$(wc -l < "$work/sends.jsonl" | tr -d ' ')
resumepost "$resume3" > "$work/resume3.json"
resumepost "$resume3" > "$work/resume3-replay.json"
test "$(wc -l < "$work/sends.jsonl" | tr -d ' ')" = "$before"
test "$("$psql" -At -c "select human_paused from app_sdr_members where id='99999999-9999-4999-8999-999999999993'")" = f
test "$("$psql" -At -c "select count(*) from app_sdr_jobs where member_id='99999999-9999-4999-8999-999999999993' and kind='followup' and state='queued'")" = 1
test "$("$psql" -At -c "select count(*) from app_sdr_jobs j join app_sdr_manual_messages h on h.member_id=j.member_id and h.unit_id=j.unit_id where j.member_id='99999999-9999-4999-8999-999999999993' and j.kind='followup' and h.state='sent' and abs(extract(epoch from (j.due_at-h.completed_at))-172800)<60")" = 1
resumepost "$resume4" > "$work/resume4.json"
python3 - "$work" <<'PYRESUME'
import json,sys,pathlib
p=pathlib.Path(sys.argv[1])
g=lambda n:json.loads((p/(n+".json")).read_text())
assert g("resume3")["resume"]=="scheduled" and g("resume3")["kind"]=="followup",g("resume3")
assert g("resume3-replay")["resume"]=="already_active"
assert g("resume4")["resume"]=="existing" and g("resume4")["kind"]=="activation",g("resume4")
print("HUMAN_RESUME_FOLLOWUP_OK")
PYRESUME
# A previously scheduled return cancelled by human message is reused, not duplicated.
"$psql" -v ON_ERROR_STOP=1 -q -c "update app_sdr_members set human_paused=true where id='99999999-9999-4999-8999-999999999993'; update app_sdr_jobs set state='cancelled',reason='human_message',completed_at=now() where member_id='99999999-9999-4999-8999-999999999993' and kind='followup';"
resumepost "$resume3" > "$work/resume3-reuse.json"
test "$("$psql" -At -c "select count(*) from app_sdr_jobs where member_id='99999999-9999-4999-8999-999999999993' and kind='followup'")" = 1
test "$("$psql" -At -c "select state from app_sdr_jobs where member_id='99999999-9999-4999-8999-999999999993' and kind='followup'")" = queued
# An inbound received while paused supersedes an old cancelled task.
"$psql" -v ON_ERROR_STOP=1 -q <<'SQL'
update app_sdr_members set human_paused=true where id='99999999-9999-4999-8999-999999999993';
update app_sdr_jobs set state='cancelled',reason='inbound_received',completed_at=now() where member_id='99999999-9999-4999-8999-999999999993' and kind='followup';
insert into app_sdr_inbound_messages(unit_id,member_id,session_name,provider_id,phone,body,received_at) values('11111111-1111-4111-8111-111111111111','99999999-9999-4999-8999-999999999993','star_sdr_11111111111141118111111111111111_abcdef0123456789','qa-resume-inbound','5511999993333','Quero mais informações',now());
SQL
resumepost "$resume3" > "$work/resume-inbound.json"
test "$("$psql" -At -c "select kind from app_sdr_jobs where member_id='99999999-9999-4999-8999-999999999993' and state in ('queued','review')")" = inbound
test "$(wc -l < "$work/sends.jsonl" | tr -d ' ')" = "$before"
echo HUMAN_RESUME_INBOUND_AND_REUSE_OK
# Treat the restored inbound as already answered, and simulate a subsequent
# confirmed manual reply. A cap or class deadline must not create another task.
"$psql" -v ON_ERROR_STOP=1 -q <<'SQL'
update app_sdr_jobs set state='done',completed_at=now() where member_id='99999999-9999-4999-8999-999999999993' and kind='inbound' and state in ('queued','review');
update app_sdr_manual_messages set completed_at=now()+interval '1 second' where member_id='99999999-9999-4999-8999-999999999993' and state='sent';
update app_sdr_members set human_paused=true where id='99999999-9999-4999-8999-999999999993';
update app_sdr_agent_versions set max_followups=0 where id='66666666-6666-4666-8666-666666666666';
SQL
resumepost "$resume3" > "$work/resume-limit.json"
test "$("$psql" -At -c "select count(*) from app_sdr_jobs where member_id='99999999-9999-4999-8999-999999999993' and state in ('queued','review')")" = 0
"$psql" -v ON_ERROR_STOP=1 -q <<'SQL'
update app_sdr_agent_versions set max_followups=2 where id='66666666-6666-4666-8666-666666666666';
update app_sdr_members set human_paused=true where id='99999999-9999-4999-8999-999999999993';
update app_course_attendances set class_date=(now() at time zone 'America/Sao_Paulo')::date where id='44444444-4444-4444-8444-444444444444';
SQL
resumepost "$resume3" > "$work/resume-class-date.json"
python3 - "$work" <<'PYRESUMEGUARD'
import json,sys,pathlib
p=pathlib.Path(sys.argv[1])
assert json.loads((p/"resume-limit.json").read_text())["resume"]=="limit"
assert json.loads((p/"resume-class-date.json").read_text())["resume"]=="class_date"
print("HUMAN_RESUME_LIMIT_AND_CLASS_DATE_OK")
PYRESUMEGUARD
test "$("$psql" -At -c "select count(*) from app_sdr_jobs where member_id='99999999-9999-4999-8999-999999999993' and state in ('queued','review')")" = 0
test "$(wc -l < "$work/sends.jsonl" | tr -d ' ')" = "$before"
# Confirmation is separate from CRM transfer. Exhausted quota must not lose the lead;
# uncertain provider response must not re-send, and existing lead notes must survive.
"$psql" -v ON_ERROR_STOP=1 -q <<'SQL'
update app_sdr_campaigns set status='paused',autonomous=false where id='77777777-7777-4777-8777-777777777778';
update app_sdr_members set human_paused=true where campaign_id='77777777-7777-4777-8777-777777777777' and state not in ('qualified','closed');
update app_course_attendances set class_date=current_date+10 where id='44444444-4444-4444-8444-444444444444';
insert into app_sdr_list_contacts(id,unit_id,list_id,full_name,phone,source_row,state,reason) values
('88888888-8888-4888-8888-888888888885','11111111-1111-4111-8111-111111111111','55555555-5555-4555-8555-555555555555','QA limite','5511999985555',5,'conversation','qa'),
('88888888-8888-4888-8888-888888888886','11111111-1111-4111-8111-111111111111','55555555-5555-4555-8555-555555555555','QA incerto','5511999984444',6,'conversation','qa');
insert into app_sdr_members(id,unit_id,campaign_id,contact_id,phone,permission_ref,state,human_paused) values
('99999999-9999-4999-8999-999999999995','11111111-1111-4111-8111-111111111111','77777777-7777-4777-8777-777777777777','88888888-8888-4888-8888-888888888885','5511999985555','Permissão fictícia de teste','conversation',false),
('99999999-9999-4999-8999-999999999996','11111111-1111-4111-8111-111111111111','77777777-7777-4777-8777-777777777777','88888888-8888-4888-8888-888888888886','5511999984444','Permissão fictícia de teste','conversation',true);
insert into app_leads(id,unit_id,full_name,phone,stage,observations,shared_queue) values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa86','11111111-1111-4111-8111-111111111111','QA incerto','5511999984444','Em contato','Anotação anterior preservada',true);
insert into app_sdr_inbound_messages(unit_id,member_id,session_name,provider_id,phone,body,received_at)
 select unit_id,id,'star_sdr_11111111111141118111111111111111_abcdef0123456789','qa-handoff-'||phone,phone,'Quero fazer a matrícula',now() from app_sdr_members where id in ('99999999-9999-4999-8999-999999999995','99999999-9999-4999-8999-999999999996');
insert into app_sdr_jobs(unit_id,member_id,kind,due_at) select unit_id,id,'inbound',now() from app_sdr_members where id in ('99999999-9999-4999-8999-999999999995','99999999-9999-4999-8999-999999999996');
SQL
before=$(wc -l < "$work/sends.jsonl" | tr -d ' ')
echo HANDOFF_QUOTA; cron
test "$("$psql" -At -c "select handoff_ack_state from app_sdr_dispatches where member_id='99999999-9999-4999-8999-999999999995'")" = not_sent
test "$("$psql" -At -c "select state from app_sdr_list_contacts where id='88888888-8888-4888-8888-888888888885'")" = transferred
test "$(wc -l < "$work/sends.jsonl" | tr -d ' ')" = "$before"
"$psql" -v ON_ERROR_STOP=1 -q -c "update app_sdr_dispatches set created_at=now()-interval '2 hours',handoff_ack_attempt_at=case when handoff_ack_attempt_at is not null then now()-interval '2 hours' else null end; update app_sdr_members set human_paused=false where id='99999999-9999-4999-8999-999999999996';"
echo HANDOFF_UNCERTAIN; cron
test "$("$psql" -At -c "select handoff_ack_state from app_sdr_dispatches where member_id='99999999-9999-4999-8999-999999999996'")" = uncertain
test "$("$psql" -At -c "select count(*) from app_leads where phone='5511999984444' and id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa86' and stage='Qualificado' and observations like 'Anotação anterior preservada%' and observations like '%Resumo da IA:%'")" = 1
test "$("$psql" -At -c "select state from app_sdr_list_contacts where id='88888888-8888-4888-8888-888888888886'")" = transferred
test "$(wc -l < "$work/sends.jsonl" | tr -d ' ')" = "$((before+1))"
echo HANDOFF_NO_REPLAY; cron
test "$(wc -l < "$work/sends.jsonl" | tr -d ' ')" = "$((before+1))"
test "$("$psql" -At -c "select count(*) from app_sdr_jobs where member_id in ('99999999-9999-4999-8999-999999999995','99999999-9999-4999-8999-999999999996') and state in ('queued','review')")" = 0
curl -fsS -b "$cookie" "$base&view=thread&member=99999999-9999-4999-8999-999999999996" > "$work/handoff-uncertain.json"
python3 - "$work/handoff-uncertain.json" <<'PYACK'
import json,sys
d=json.load(open(sys.argv[1]))
assert d["contact"]["handoff_ack_state"]=="uncertain"
assert d["contact"]["state"]=="transferred"
assert any("Confirmação de encaminhamento incerta" in x["body"] for x in d["messages"])
assert not any(x["kind"]=="outbound" for x in d["messages"])
print("HANDOFF_FAILURE_AND_CONTEXT_OK")
PYACK
# Four synthetic attachments via the actual authenticated webhook and engine.
"$psql" -v ON_ERROR_STOP=1 -q <<'SQL'
update app_sdr_control set settings=jsonb_set(jsonb_set(settings,'{hourlyAttempts}','6'),'{perUnitCycle}','2') where unit_id='11111111-1111-4111-8111-111111111111';
insert into app_sdr_list_contacts(unit_id,list_id,full_name,phone,source_row,state,reason)
 select '11111111-1111-4111-8111-111111111111','55555555-5555-4555-8555-555555555555','QA mídia '||n,'551199997000'||n,10+n,'ready','qa' from generate_series(1,4) n;
insert into app_sdr_members(unit_id,campaign_id,contact_id,phone,permission_ref)
 select unit_id,'77777777-7777-4777-8777-777777777777',id,phone,'Permissão fictícia de teste' from app_sdr_list_contacts where phone like '551199997000%';
SQL
mediahook(){ curl -fsS -o /dev/null -X POST -H 'Content-Type: application/json' --data "$1" "http://127.0.0.1:$appport/api/webhooks/sdr-inbound?token=$(printf '%064d' 0 | tr 0 a)"; }
for n in 1 2 3 4; do
 payload=$(python3 -c 'import json,time,sys;n=int(sys.argv[1]);kind,mime,tag=[("audioMessage","audio/ogg","audio"),("imageMessage","image/jpeg","image"),("documentMessage","application/pdf","pdf"),("documentMessage","application/pdf","bad")][n-1];print(json.dumps({"event":"messages.upsert","instance":"star_sdr_11111111111141118111111111111111_abcdef0123456789","data":{"key":{"id":"qa-media-"+tag,"remoteJid":"551199997000"+str(n)+"@s.whatsapp.net","fromMe":False},"message":{kind:{"mimetype":mime,"fileLength":20}},"messageTimestamp":int(time.time())}}))' "$n")
 mediahook "$payload"; mediahook "$payload"
done
test "$("$psql" -At -c "select count(*) from app_sdr_inbound_messages where provider_id like 'qa-media-%'")" = 4
echo MEDIA_PROCESSING
for n in 1 2 3 4 5 6; do cron; done
test "$("$psql" -At -c "select count(*) from app_sdr_inbound_messages where provider_id like 'qa-media-%' and media_status='ready'")" = 3
test "$("$psql" -At -c "select count(*) from app_sdr_inbound_messages i join app_sdr_members m on m.id=i.member_id where i.provider_id='qa-media-bad' and i.media_status='failed' and m.human_paused")" = 1
test "$("$psql" -At -c "select count(*) from app_sdr_dispatches d join app_sdr_members m on m.id=d.member_id where m.phone like '551199997000%' and d.state='sent'")" = 3
test "$("$psql" -At -c "select count(*) from app_sdr_dispatches d join app_sdr_members m on m.id=d.member_id where m.phone='5511999970004'")" = 0
echo MEDIA_AUDIO_IMAGE_PDF_AND_REVIEW_OK
# Recover a known pre-send failure after fixing the mock provider response.
"$psql" -v ON_ERROR_STOP=1 -q <<'SQL'
update app_sdr_campaigns set status='planning',autonomous=true where id='77777777-7777-4777-8777-777777777778';
update app_sdr_members set human_paused=true where campaign_id='77777777-7777-4777-8777-777777777778';
update app_sdr_dispatches set created_at=now()-interval '2 hours',handoff_ack_attempt_at=case when handoff_ack_attempt_at is not null then now()-interval '2 hours' else null end;
update app_sdr_jobs set state='cancelled',reason='qa_fixture',completed_at=now() where state in ('queued','review') and member_id in (select id from app_sdr_members where phone like '551199997000%');
SQL
fail_contact=$("$psql" -At -c "select m.contact_id from app_sdr_jobs j join app_sdr_members m on m.id=j.member_id where j.id='$fail_job'")
"$psql" -v ON_ERROR_STOP=1 -q -c "update app_sdr_members set human_paused=false where contact_id='$fail_contact'; update app_sdr_inbound_messages set body='Qual o valor?' where provider_id='qa-failed-model';"
retry=$(python3 -c 'import json,sys;print(json.dumps({"unitId":"11111111-1111-4111-8111-111111111111","action":"retryJob","campaignId":"77777777-7777-4777-8777-777777777778","contactId":sys.argv[1],"jobId":sys.argv[2],"requestId":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa91"}))' "$fail_contact" "$fail_job")
poststatus(){ curl -s -b "$cookie" -H 'Content-Type: application/json' -o /dev/null -w '%{http_code}' -X POST --data "$1" "$ops"; }
before=$(wc -l < "$work/sends.jsonl" | tr -d ' ')
resumepost "$retry" > "$work/recovery.json"
resumepost "$retry" > "$work/recovery-replay.json"
test "$("$psql" -At -c "select attempts||':'||needs_review from app_sdr_worker_retries where job_id='$fail_job'")" = "0:false"
test "$("$psql" -At -c "select count(*) from app_sdr_recovery_events where job_id='$fail_job' and action='retry' and prior->>'attempts'='3'")" = 1
test "$(wc -l < "$work/sends.jsonl" | tr -d ' ')" = "$before"
test "$(poststatus "${retry/aaaaaaaaaa91/aaaaaaaaaa92}")" = 409
echo RECOVERY_EXECUTION; cron
test "$("$psql" -At -c "select state from app_sdr_dispatches where job_id='$fail_job'")" = sent
test "$(wc -l < "$work/sends.jsonl" | tr -d ' ')" = "$((before+1))"
# The original uncertain send cannot use the retry path. Only a verified outcome
# unlocks human handling, without scheduling another automatic send.
uncertain_job=$("$psql" -At -c "select job_id from app_sdr_dispatches where member_id='99999999-9999-4999-8999-999999999992' and state='uncertain'")
resolution=$(python3 -c 'import json,sys;print(json.dumps({"unitId":"11111111-1111-4111-8111-111111111111","action":"resolveDispatch","campaignId":"77777777-7777-4777-8777-777777777777","contactId":"88888888-8888-4888-8888-888888888882","jobId":sys.argv[1],"requestId":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa93","resolution":"verified_not_sent","verified":True}))' "$uncertain_job")
badretry=$(python3 -c 'import json,sys;d=json.loads(sys.argv[1]);d["action"]="retryJob";d.pop("resolution");d.pop("verified");d["requestId"]="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa94";print(json.dumps(d))' "$resolution")
test "$(poststatus "$badretry")" = 409
unverified=$(python3 -c 'import json,sys;d=json.loads(sys.argv[1]);d["verified"]=False;print(json.dumps(d))' "$resolution")
test "$(poststatus "$unverified")" = 400
resumepost "$resolution" > "$work/resolved-auto.json"
resumepost "$resolution" > "$work/resolved-auto-replay.json"
test "$("$psql" -At -c "select state||':'||reason from app_sdr_dispatches where job_id='$uncertain_job'")" = "resolved:verified_not_sent"
test "$("$psql" -At -c "select state from app_sdr_jobs where id='$uncertain_job'")" = cancelled
test "$("$psql" -At -c "select human_paused from app_sdr_members where id='99999999-9999-4999-8999-999999999992'")" = t
test "$("$psql" -At -c "select count(*) from app_sdr_recovery_events where job_id='$uncertain_job'")" = 1
echo RECOVERY_NO_REPLAY; cron
test "$(wc -l < "$work/sends.jsonl" | tr -d ' ')" = "$((before+1))"
echo RECOVERY_AUDIT_AND_UNCERTAIN_OK
# Pace only synthetic proactive tasks. Mock provider prevents all real network traffic.
"$psql" -v ON_ERROR_STOP=1 -q <<'SQL'
update app_sdr_members set human_paused=true;
update app_sdr_jobs set state='cancelled',reason='qa_pacing_fixture',completed_at=now() where state in ('queued','review');
update app_sdr_dispatches set created_at=now()-interval '2 hours',completed_at=now()-interval '2 hours',handoff_ack_attempt_at=case when handoff_ack_attempt_at is not null then now()-interval '2 hours' else null end;
update app_sdr_control set settings=settings||'{"enabled":true,"hourlyAttempts":5,"perUnitCycle":1,"minProactiveIntervalMinutes":12}'::jsonb where unit_id='11111111-1111-4111-8111-111111111111';
update app_sdr_agent_versions set instructions='[ESTILO_CONVERSA_STAR_BH] QA' where id='66666666-6666-4666-8666-666666666666';
update app_sdr_campaigns set status='planning',autonomous=true where id='77777777-7777-4777-8777-777777777777';
insert into app_sdr_list_contacts(unit_id,list_id,full_name,phone,source_row,state,reason)
 select '11111111-1111-4111-8111-111111111111','55555555-5555-4555-8555-555555555555','QA intervalo '||n,'551199996000'||n,100+n,'ready','qa' from generate_series(1,2) n;
insert into app_sdr_members(unit_id,campaign_id,contact_id,phone,permission_ref)
 select unit_id,'77777777-7777-4777-8777-777777777777',id,phone,'Permissão fictícia de teste' from app_sdr_list_contacts where phone like '551199996000%';
insert into app_sdr_jobs(unit_id,member_id,kind,due_at)
 select unit_id,id,'activation',now() from app_sdr_members where phone like '551199996000%';
SQL
before=$(wc -l < "$work/sends.jsonl" | tr -d ' ')
echo PACED_FIRST; cron
test "$(wc -l < "$work/sends.jsonl" | tr -d ' ')" = "$((before+1))"
echo PACED_BLOCK_EARLY; cron
test "$(wc -l < "$work/sends.jsonl" | tr -d ' ')" = "$((before+1))"
test "$("$psql" -At -c "select count(*) from app_sdr_jobs j join app_sdr_members m on m.id=j.member_id where m.phone like '551199996000%' and j.kind='activation' and j.state='review'")" = 1
"$psql" -v ON_ERROR_STOP=1 -q -c "update app_sdr_dispatches set created_at=now()-interval '13 minutes',completed_at=now()-interval '13 minutes' where member_id in (select id from app_sdr_members where phone like '551199996000%');"
echo PACED_AFTER_INTERVAL; cron
test "$(wc -l < "$work/sends.jsonl" | tr -d ' ')" = "$((before+2))"
test "$("$psql" -At -c "select count(distinct d.body) from app_sdr_dispatches d join app_sdr_members m on m.id=d.member_id where m.phone like '551199996000%' and d.state='sent'")" = 2
echo PACING_AND_CONTEXTUAL_OPENING_OK
echo ISOLATED_E2E_OK
"$psql" -At -c "select state,count(*) from app_sdr_dispatches group by state order by state;"
# A closed campaign must not consume the list permanently; its members must
# never silently re-enter a new campaign, and the limited batch is replay-safe.
"$psql" -v ON_ERROR_STOP=1 -q <<'SQL'
insert into app_sdr_lists(id,unit_id,attendance_id,course_id,name,source,goal,request_id,payload_hash,input_count,invalid_count,duplicate_count)
 values('55555555-5555-4555-8555-555555555559','11111111-1111-4111-8111-111111111111','44444444-4444-4444-8444-444444444444','33333333-3333-4333-8333-333333333333','Reinício QA','Origem fictícia','activation',gen_random_uuid(),'qa-restart',8,0,0);
insert into app_sdr_campaigns(id,unit_id,list_id,agent_version_id,status,autonomous)
 values('77777777-7777-4777-8777-77777777777a','11111111-1111-4111-8111-111111111111','55555555-5555-4555-8555-555555555559','66666666-6666-4666-8666-666666666666','closed',false);
insert into app_sdr_list_contacts(unit_id,list_id,full_name,phone,source_row,state,reason)
 select '11111111-1111-4111-8111-111111111111','55555555-5555-4555-8555-555555555559','Reinício QA '||i,'551197777000'||i,i,'review','new' from generate_series(1,8) i;
insert into app_sdr_members(unit_id,campaign_id,contact_id,phone,permission_ref,state)
 select unit_id,'77777777-7777-4777-8777-77777777777a',id,phone,'Permissão fictícia antiga','closed' from app_sdr_list_contacts where list_id='55555555-5555-4555-8555-555555555559' and source_row=1;
SQL
curl -fsS -b "$cookie" "$ops?unitId=11111111-1111-4111-8111-111111111111" > "$work/restart-overview.json"
python3 - "$work/restart-overview.json" <<'PYQA'
import json,sys
r=json.load(open(sys.argv[1]))
assert any(x["id"]=="55555555-5555-4555-8555-555555555559" for x in r["lists"])
PYQA
create='{"unitId":"11111111-1111-4111-8111-111111111111","action":"create","listId":"55555555-5555-4555-8555-555555555559"}'
batchpost "$create" > "$work/restart-create.json"
batchpost "$create" > "$work/restart-create-replay.json"
newcampaign=$(python3 -c 'import json,sys; a=json.load(open(sys.argv[1]));b=json.load(open(sys.argv[2]));assert a["id"]==b["id"] and b["replayed"] and a["id"]!="77777777-7777-4777-8777-77777777777a";print(a["id"])' "$work/restart-create.json" "$work/restart-create-replay.json")
pilot=$(python3 -c 'import json,sys; print(json.dumps(dict(unitId="11111111-1111-4111-8111-111111111111",action="approveBatch",campaignId=sys.argv[1],requestId="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbc",permissionRef="Permissão fictícia piloto QA",permissionConfirmed=True,limit=5)))' "$newcampaign")
batchpost "$pilot" > "$work/restart-batch.json"
batchpost "$pilot" > "$work/restart-replay.json"
python3 - "$work" <<'PYQA'
import json,sys,pathlib
p=pathlib.Path(sys.argv[1])
a=json.loads((p/"restart-batch.json").read_text());b=json.loads((p/"restart-replay.json").read_text())
assert a["prepared"]==5 and a["reasons"]=={"prior_campaign":1} and a["requestedLimit"]==5,a
assert b["replayed"] and b["prepared"]==5,b
PYQA
test "$("$psql" -At -c "select count(*) from app_sdr_members where campaign_id='$newcampaign'")" = 5
test "$("$psql" -At -c "select count(*) from app_sdr_members where campaign_id='77777777-7777-4777-8777-77777777777a'")" = 1
test "$("$psql" -At -c "select count(*) from app_sdr_list_contacts where list_id='55555555-5555-4555-8555-555555555559' and state='review'")" = 3
changed=$(python3 -c 'import json,sys;x=json.loads(sys.argv[1]);x["limit"]=6;print(json.dumps(x))' "$pilot")
test "$(curl -s -b "$cookie" -H 'Content-Type: application/json' -o /dev/null -w '%{http_code}' -X POST --data "$changed" "$ops")" = 409
echo CLOSED_CAMPAIGN_RESTART_AND_LIMIT_OK
