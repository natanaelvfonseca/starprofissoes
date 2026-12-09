import { createFileRoute } from "@tanstack/react-router";
import { canViewFinancial, canImportCollections } from "@/lib/auth-types";
import { getSessionFromRequest } from "@/lib/server/auth";
import { getUnitFromRequest, getUnitFromBody, isUuid } from "@/lib/server/commercial-schema";
import { getCollections, importCollectionCsv } from "@/lib/server/star-collections";
import { listCommunicationQueue, prepareCommunicationDraft } from "@/lib/server/star-communication";
import { readLimitedJson, RequestBodyTooLarge } from "@/lib/server/request-body";
import { isSameOriginMutation } from "@/lib/request-security";

export const Route=createFileRoute("/api/star/collections")({
 server:{handlers:{
  GET:async({request})=>{
   const session=await getSessionFromRequest(request);
   if(!session)return Response.json({error:"Não autenticado."},{status:401});
   if(!canViewFinancial(session.user.role))return Response.json({error:"Acesso não autorizado ao financeiro."},{status:403});
   const unit=getUnitFromRequest(session,request);
   if(!unit)return Response.json({error:"Unidade não autorizada."},{status:403});
   const url=new URL(request.url);
   if(url.searchParams.get("queue")==="1"){
    try{return Response.json(await listCommunicationQueue(unit.id),{headers:{"Cache-Control":"no-store"}});}
    catch{return Response.json({error:"Falha ao consultar a fila financeira."},{status:500});}
   }
   const summaryOnly=url.searchParams.get("summary")==="1";
   const search=url.searchParams.get("search")??"";
   const onlyOverdue=url.searchParams.get("overdueOnly")==="1";
   const currency=url.searchParams.get("currency")??"";
   const page=Number(url.searchParams.get("page")??1);
   try{return Response.json(await getCollections(unit.id,{summaryOnly,search,overdueOnly:onlyOverdue,currency,page:Number.isFinite(page)?page:1}),{headers:{"Cache-Control":"no-store"}});}
   catch{return Response.json({error:"Não foi possível consultar a carteira."},{status:500});}
  },
  POST:async({request})=>{
   const session=await getSessionFromRequest(request);
   if(!session)return Response.json({error:"Não autenticado."},{status:401});
   if(!canImportCollections(session.user.role))return Response.json({error:"Somente a direção pode importar títulos financeiros."},{status:403});
   if(!isSameOriginMutation(request))return Response.json({error:"Origem da requisição não permitida."},{status:403});
   let raw:unknown;
   try{raw=await readLimitedJson(request,4_200_000);}
   catch(e){return Response.json({error:"Arquivo inválido ou grande demais."},{status:e instanceof RequestBodyTooLarge?413:400});}
   const body=raw && typeof raw==="object" && !Array.isArray(raw) ? raw as Record<string,unknown> : null;
   if(body?.action==="prepare_draft"){
    const unit=getUnitFromBody(session,body.unitId);
    if(!unit)return Response.json({error:"Unidade não autorizada."},{status:403});
    const titleId=typeof body.titleId==="string"?body.titleId:"";
    const language=body.language;
    if(!isUuid(titleId)||(language!=="pt"&&language!=="es"))return Response.json({error:"Dados inválidos."},{status:400});
    try{
     const result=await prepareCommunicationDraft(unit.id,session.user.id,titleId,language);
     return result.ok?Response.json(result,{status:result.existing?200:201}):Response.json({error:result.reason},{status:409});
    }catch{return Response.json({error:"Falha ao preparar rascunho."},{status:500});}
   }
   if(!body||body.action!=="import_csv"||typeof body.csv!=="string")return Response.json({error:"Importação inválida."},{status:400});
   const unit=getUnitFromBody(session,body.unitId);
   if(!unit)return Response.json({error:"Unidade não autorizada."},{status:403});
   try{
    const result=await importCollectionCsv(unit.id,session.user.id,body.csv,"csv",null);
    return Response.json({ok:true,result},{status:201});
   }catch(err){return Response.json({error:err instanceof Error?err.message:"Falha na importação."},{status:400});}
  }
 }}
});
