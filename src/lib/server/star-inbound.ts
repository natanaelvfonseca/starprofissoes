import {ensureWorkspace,listFinancialWorkspace} from "@/lib/server/star-financial-workspace";
import {readExistingFinancialChat} from "@/lib/server/star-evolution";
import {withTransaction} from "@/lib/server/db";
import {parseExistingChatMessages} from "@/lib/star-inbound";
export async function importFinancialChat(unitId:string,titleId:string,userId:string){
 await ensureWorkspace();
 const list=await listFinancialWorkspace(unitId);
 const row=list.rows.find(r=>r.id===titleId);
 if(!row||row.phone_count!==1||!row.phone||!/^[+0-9 ()-]+$/.test(row.phone))throw Error("Telefone precisa de conferência.");
 const phone=row.phone.replace(/\D/g,"");
 if(!/^\d{10,15}$/.test(phone))throw Error("Telefone precisa de conferência.");
 const data=await readExistingFinancialChat(unitId,phone);
 const parsed=parseExistingChatMessages(data.messages,phone);
 return withTransaction(async c=>{
  await c.query("select pg_advisory_xact_lock(hashtext($1))",["star-qualification:"+unitId+":"+titleId]);
  const current=await c.query(`select t.id from app_star_collection_titles t join app_star_whatsapp_connections w on w.unit_id=t.unit_id
   where t.unit_id=$1 and t.id=$2 and regexp_replace(coalesce(t.phone,''),'[^0-9]','','g')=$3
   and w.session_name=$4 and w.state<>'stopped' and
   (select count(*) from app_star_collection_titles x where x.unit_id=t.unit_id and regexp_replace(coalesce(x.phone,''),'[^0-9]','','g')=$3)=1`,[unitId,titleId,phone,data.session]);
  if(!current.rowCount)throw Error("Cadastro ou sessão mudou; atualize antes de importar.");
  let imported=0;
  for(const m of parsed.messages){
   const r=await c.query(`insert into app_star_imported_messages(unit_id,title_id,session_name,provider_id,phone_digits,direction,content,intent,message_at,imported_by)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict(session_name,provider_id) do nothing returning id`,[unitId,titleId,data.session,m.id,phone,m.direction,m.body,m.intent,m.at,userId]);
   imported+=r.rowCount??0;
  }
  return {imported,ignored:parsed.ignored,duplicates:parsed.messages.length-imported,possiblyIncomplete:data.messages.length===100,sendingEnabled:false};
 });
}
