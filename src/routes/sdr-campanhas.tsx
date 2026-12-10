import {createFileRoute} from "@tanstack/react-router";
import {SdrWorkspace} from "@/components/sdr/SdrWorkspace";
export const Route=createFileRoute("/sdr-campanhas")({head:()=>({meta:[{title:"Campanhas · SDR Star"}]}),component:()=> <SdrWorkspace page="operations"/>});
