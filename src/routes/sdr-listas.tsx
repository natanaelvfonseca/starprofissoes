import { createFileRoute } from "@tanstack/react-router";
import { SdrWorkspace } from "@/components/sdr/SdrWorkspace";
export const Route = createFileRoute("/sdr-listas")({head:()=>({meta:[{title:"SDR · Star Profissões"}]}),component:()=> <SdrWorkspace page="lists"/>});
