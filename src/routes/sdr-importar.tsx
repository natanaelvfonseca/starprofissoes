import { createFileRoute } from "@tanstack/react-router";
import { SdrWorkspace } from "@/components/sdr/SdrWorkspace";
export const Route = createFileRoute("/sdr-importar")({head:()=>({meta:[{title:"SDR · Star Profissões"}]}),component:()=> <SdrWorkspace page="import"/>});
