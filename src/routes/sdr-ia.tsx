import {createFileRoute} from "@tanstack/react-router";
import {SdrWorkspace} from "@/components/sdr/SdrWorkspace";
export const Route=createFileRoute("/sdr-ia")({head:()=>({meta:[{title:"Minha IA · SDR Star"}]}),component:()=> <SdrWorkspace page="agent"/>});
