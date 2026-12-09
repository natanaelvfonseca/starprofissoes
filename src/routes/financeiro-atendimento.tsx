import {createFileRoute} from "@tanstack/react-router";
import {useAuth} from "@/lib/auth";
import {canViewFinancial} from "@/lib/auth-types";
import {FinancialWorkspace} from "@/components/star/FinancialWorkspace";
import {PageHeader} from "@/components/layout/PageHeader";
export const Route=createFileRoute("/financeiro-atendimento")({head:()=>({meta:[{title:"Atendimento IA · Financeiro Star"}]}),component:FinancialAttendance});
function FinancialAttendance(){
 const {session}=useAuth();
 if(!session||!canViewFinancial(session.user.role))return <p>Acesso restrito à equipe financeira autorizada.</p>;
 const unitId=session.activeUnit?.id;
 if(!unitId)return <p>Selecione uma unidade.</p>;
 return <div className="space-y-4"><PageHeader eyebrow="Financeiro" title="Atendimento IA" description="Conversas do WhatsApp exclusivo da cobrança."/><FinancialWorkspace key={unitId} unitId={unitId}/></div>;
}
