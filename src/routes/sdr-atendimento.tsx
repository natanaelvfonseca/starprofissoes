import {createFileRoute} from "@tanstack/react-router";
import {SdrWorkspace} from "@/components/sdr/SdrWorkspace";
export const Route=createFileRoute("/sdr-atendimento")({head:()=>({meta:[{title:"Atendimento · SDR Star"}]}),component:()=> <SdrWorkspace page="attendance"/>});
