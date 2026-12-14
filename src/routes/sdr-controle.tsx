import {createFileRoute} from "@tanstack/react-router";
import {SdrWorkspace} from "@/components/sdr/SdrWorkspace";
export const Route=createFileRoute("/sdr-controle")({head:()=>({meta:[{title:"Controle · SDR Star"}]}),component:()=> <SdrWorkspace page="control"/>});
