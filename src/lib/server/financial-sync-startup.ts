import {caezAgentConfigured,runCaezAgentReplies} from "./star-caez-agent";
import { resumePendingFinancialSyncs } from "./financial-sync-worker";

export default function financialSyncStartup() {
  if (!process.env.DATABASE_URL) return;
  if(caezAgentConfigured()){const run=()=>void runCaezAgentReplies().catch(()=>console.error("[star-caez-agent] rotina indisponível"));const timer=setInterval(run,20000);timer.unref?.();}
  void resumePendingFinancialSyncs().catch(() => console.error("[caez-sync] pending run recovery unavailable"));
}
