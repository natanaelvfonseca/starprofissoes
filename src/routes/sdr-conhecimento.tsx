import { createFileRoute } from "@tanstack/react-router";
import { SdrWorkspace } from "@/components/sdr/SdrWorkspace";
export const Route = createFileRoute("/sdr-conhecimento")({head:()=>({meta:[{title:"SDR · Star Profissões"}]}),component:()=> <SdrWorkspace page="knowledge"/>});
