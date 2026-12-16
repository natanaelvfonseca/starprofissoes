import test from "node:test";
import assert from "node:assert/strict";
import {sdrControlInput,defaultSdrControl,effectiveSdrControl,sdrControlWindow,canManageSdrControl} from "../src/lib/sdr-control.ts";
import {automaticFollowup} from "../src/lib/sdr-autonomous.ts";
const d=defaultSdrControl({});
test("controle mantém limites do servidor e desabilita configuração corrompida",()=>{
 assert.equal(d.hourlyAttempts,30);
 assert.equal(effectiveSdrControl({...d,hourlyAttempts:60,perUnitCycle:3},{}).hourlyAttempts,30);
 assert.equal(effectiveSdrControl({...d,days:[]},{}).enabled,false);
 assert.equal(sdrControlInput.safeParse({...d,startHour:19,endHour:8}).success,false);
 assert.equal(sdrControlInput.safeParse({...d,days:[1,1]}).success,false);
 assert.equal(canManageSdrControl("MARKETING"),false);
 assert.equal(canManageSdrControl("GERENTE"),true);
});
test("dias, horários e pausa em Brasília",()=>{
 const date=new Date("2026-12-14T13:00:00Z");
 assert.equal(sdrControlWindow(date,d),true);
 assert.equal(sdrControlWindow(date,{...d,enabled:false}),false);
 assert.equal(sdrControlWindow(date,{...d,days:[2]}),false);
 assert.equal(sdrControlWindow(date,{...d,startHour:11}),false);
 assert.equal(sdrControlWindow(date,{...d,endHour:10}),false);
});
test("intervalo padrão é aplicado sem substituir retorno explícito",()=>{
 const reply={reply:"Olá",action:"reply" as const,interest:"unknown" as const,summary:"",nextFollowupHours:null,evidence:[]};
 assert.equal(automaticFollowup(reply,"activation",0,2,48),48);
 assert.equal(automaticFollowup({...reply,action:"followup",nextFollowupHours:72},"inbound",0,2,48),72);
 assert.equal(automaticFollowup(reply,"activation",2,2,48),null);
});

test("intervalo proativo é opcional e rejeita configurações fora da faixa",()=>{
 assert.equal(sdrControlInput.safeParse(d).success,true);
 const p={...d,hourlyAttempts:5,perUnitCycle:1,minProactiveIntervalMinutes:12};
 assert.equal(effectiveSdrControl(p,{}).minProactiveIntervalMinutes,12);
 assert.equal(sdrControlInput.safeParse({...p,minProactiveIntervalMinutes:-1}).success,false);
 assert.equal(sdrControlInput.safeParse({...p,minProactiveIntervalMinutes:61}).success,false);
});
