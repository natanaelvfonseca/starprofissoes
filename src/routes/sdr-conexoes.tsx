import {createFileRoute} from "@tanstack/react-router";
import {SdrWorkspace} from "@/components/sdr/SdrWorkspace";
export const Route=createFileRoute("/sdr-conexoes")({head:()=>({meta:[{title:"Conexões · SDR Star"}]}),component:()=> <SdrWorkspace page="connections"/>});
