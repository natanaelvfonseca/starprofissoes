import {IntegrationSettings} from "./financeiro";
import {canManageFinancialIntegration} from "@/lib/auth-types";
import {createFileRoute} from "@tanstack/react-router";
import {useAuth} from "@/lib/auth";
import {canViewFinancial,canManageWhatsappConnection,canImportCollections} from "@/lib/auth-types";
import {WhatsappCobrancaConnection} from "@/components/star/WhatsappCobrancaConnection";
import {GoogleSheetsSettings} from "@/components/star/GoogleSheetsSettings";
import {PageHeader} from "@/components/layout/PageHeader";
export const Route=createFileRoute("/financeiro-conexoes")({head:()=>({meta:[{title:"Conexões · Financeiro Star"}]}),component:FinancialConnections});
function FinancialConnections(){
 const {session}=useAuth();
 if(!session||!canViewFinancial(session.user.role))return <p>Acesso restrito à equipe financeira autorizada.</p>;
 const unitId=session.activeUnit?.id;
 if(!unitId)return <p>Selecione uma unidade.</p>;
 return <div className="space-y-5"><PageHeader eyebrow="Financeiro" title="Conexões" description="Gerencie o WhatsApp financeiro, Google Sheets e integração CAEZ por unidade."/>
 <WhatsappCobrancaConnection key={unitId+"-whatsapp"} unitId={unitId} canManage={canManageWhatsappConnection(session.user.role)}/>
 <GoogleSheetsSettings key={unitId+"-sheets"} unitId={unitId} canConfigure={canImportCollections(session.user.role)} onImported={()=>{}}/>
 {canManageFinancialIntegration(session.user.role) && <IntegrationSettings key={unitId+"-caez"} unitId={unitId} onSync={async()=>{}}/>}
 </div>;
}
