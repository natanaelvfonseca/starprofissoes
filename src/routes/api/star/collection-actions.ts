import { createFileRoute } from "@tanstack/react-router";
import { canViewFinancial } from "@/lib/auth-types";
import { getSessionFromRequest } from "@/lib/server/auth";
import { getUnitFromBody, getUnitFromRequest, isUuid } from "@/lib/server/commercial-schema";
import { ensureStarCollectionsSchema } from "@/lib/server/star-collections";
import { queryDb } from "@/lib/server/db";
import { readLimitedJson, RequestBodyTooLarge } from "@/lib/server/request-body";
import { isSameOriginMutation } from "@/lib/request-security";

type RequestData = {unitId?:unknown;titleId?:unknown;actionType?:unknown;description?:unknown;promisedAmount?:unknown;promisedDate?:unknown;requestId?:unknown};
export const Route = createFileRoute("/api/star/collection-actions")({server:{handlers:{
 GET:async({request})=>{
  const session=await getSessionFromRequest(request);
  if(!session)return Response.json({error:"Não autenticado."},{status:401});
  if(!canViewFinancial(session.user.role))return Response.json({error:"Acesso negado."},{status:403});
  const unit=getUnitFromRequest(session,request);
  const titleId=new URL(request.url).searchParams.get("titleId")??"";
  if(!unit||!isUuid(titleId))return Response.json({error:"Identificação inválida."},{status:400});
  await ensureStarCollectionsSchema();
  const rows=await queryDb(`select a.id,a.action_type,a.description,a.promised_amount::float8 as promised_amount,
    a.promised_date::text,a.currency_code,a.created_at::text,u.name as user_name
    from app_star_collection_actions a inner join app_users u on u.id=a.created_by
    inner join app_star_collection_titles t on t.id=a.title_id
    where a.unit_id=$1 and a.title_id=$2 and t.unit_id=$1 order by a.created_at desc limit 100`,[unit.id,titleId]);
  return Response.json({actions:rows.rows},{headers:{"Cache-Control":"no-store"}});
 },
 POST:async({request})=>{
  const session=await getSessionFromRequest(request);
  if(!session)return Response.json({error:"Não autenticado."},{status:401});
  if(!canViewFinancial(session.user.role))return Response.json({error:"Acesso negado."},{status:403});
  if(!isSameOriginMutation(request))return Response.json({error:"Origem não permitida."},{status:403});
  let raw:unknown;
  try { raw=await readLimitedJson(request,5000); }
  catch(error) { return Response.json({error:"Requisição muito grande ou inválida."},{status:error instanceof RequestBodyTooLarge?413:400}); }
  const body=raw && typeof raw==="object" && !Array.isArray(raw) ? raw as RequestData : null;
  const unit=getUnitFromBody(session,body?.unitId);
  const titleId=typeof body?.titleId==="string"?body.titleId:"";
  const actionType=typeof body?.actionType==="string"?body.actionType:"";
  const description=typeof body?.description==="string"?body.description.trim():"";
  if(!unit||!isUuid(titleId)||!["contact","note","promise"].includes(actionType)||
    description.length<4||description.length>1500)
    return Response.json({error:"Informe o título, a ação e uma descrição válida."},{status:400});
  const requestId=typeof body?.requestId==="string"?body.requestId:null;
  if(body?.requestId!==undefined&&(!requestId||!isUuid(requestId)))return Response.json({error:"Identificação da ação inválida."},{status:400});
  let promisedAmount:number|null=null;let promisedDate:string|null=null;
  if(actionType==="promise"){
    promisedAmount=Number(body?.promisedAmount);
    promisedDate=typeof body?.promisedDate==="string"?body.promisedDate:"";
    if(!Number.isFinite(promisedAmount)||promisedAmount<=0||promisedAmount>1_000_000_000||
      !/^\d{4}-\d{2}-\d{2}$/.test(promisedDate)||Number.isNaN(Date.parse(promisedDate+"T12:00:00Z"))||new Date(promisedDate+"T12:00:00Z").toISOString().slice(0,10)!==promisedDate)
      return Response.json({error:"Informe valor e data válidos para a promessa."},{status:400});
  }
  await ensureStarCollectionsSchema();
  const result=await queryDb(`insert into app_star_collection_actions
    (unit_id,title_id,action_type,description,promised_amount,promised_date,created_by,currency_code,request_id)
    select $1,t.id,$3,$4,$5,$6,$7,t.currency_code,$8 from app_star_collection_titles t
    where t.unit_id=$1 and t.id=$2 and ($3<>'promise' or (t.currency_code in ('BRL','ARS') and t.status='open' and t.source_status is distinct from 'not_returned' and t.open_amount>0 and $5::numeric<=t.open_amount)) on conflict(unit_id,request_id) do nothing returning id,created_at::text`,
    [unit.id,titleId,actionType,description,promisedAmount,promisedDate,session.user.id,requestId]);
  if(!result.rowCount&&requestId){
   const duplicate=await queryDb(`select id,created_at::text from app_star_collection_actions where unit_id=$1 and title_id=$2 and request_id=$3
    and created_by=$4 and action_type=$5 and description=$6 and promised_amount is not distinct from $7::numeric and promised_date is not distinct from $8::date`,
    [unit.id,titleId,requestId,session.user.id,actionType,description,promisedAmount,promisedDate]);
   if(duplicate.rowCount)return Response.json({ok:true,action:duplicate.rows[0]});
  }
  if(!result.rowCount)return Response.json({error:"Título não encontrado ou promessa incompatível com a situação, moeda ou saldo."},{status:404});
  return Response.json({ok:true,action:result.rows[0]},{status:201});
 }
}}});
