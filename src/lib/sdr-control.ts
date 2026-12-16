import {z} from "zod";
import {sdrCapacity} from "./sdr-capacity.ts";
export const sdrControlInput=z.object({
 enabled:z.boolean(),days:z.array(z.number().int().min(1).max(7)).min(1).max(7).refine(a=>new Set(a).size===a.length),
 startHour:z.number().int().min(0).max(23),endHour:z.number().int().min(1).max(24),
 hourlyAttempts:z.number().int().min(1).max(60),perUnitCycle:z.number().int().min(1).max(3),
 firstFollowupHours:z.number().int().min(1).max(168),minProactiveIntervalMinutes:z.number().int().min(0).max(60).optional()
}).strict().refine(p=>p.startHour<p.endHour,{message:"Horário final deve ser posterior ao inicial."});
export type SdrControl=z.infer<typeof sdrControlInput>;
export const sdrControlUpdate=z.object({revision:z.number().int().nonnegative(),settings:sdrControlInput}).strict();
export function canManageSdrControl(role:string){return ["DEV","CEO","DIRETOR","GERENTE"].includes(role)}
export function defaultSdrControl(env:Record<string,string|undefined>):SdrControl{
 const c=sdrCapacity(env);return {enabled:true,days:[1,2,3,4,5,6],startHour:8,endHour:19,hourlyAttempts:c.hourlyAttempts,perUnitCycle:c.perUnitCycle,firstFollowupHours:24};
}
export function effectiveSdrControl(raw:unknown,env:Record<string,string|undefined>):SdrControl{
 const parsed=sdrControlInput.safeParse(raw),defaults=defaultSdrControl(env);
 if(raw==null)return defaults;
 // A corrupt stored policy fails closed instead of silently resuming sends.
 if(!parsed.success)return {...defaults,enabled:false};
 return {...parsed.data,hourlyAttempts:Math.min(parsed.data.hourlyAttempts,defaults.hourlyAttempts),perUnitCycle:Math.min(parsed.data.perUnitCycle,defaults.perUnitCycle)};
}
export function sdrControlWindow(now:Date,p:Pick<SdrControl,"enabled"|"days"|"startHour"|"endHour">){
 if(!p.enabled)return false;
 const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/Sao_Paulo",hour:"numeric",hourCycle:"h23",weekday:"short"}).formatToParts(now);
 const hour=Number(parts.find(x=>x.type==="hour")?.value),day=["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].indexOf(parts.find(x=>x.type==="weekday")?.value??"")+1;
 return p.days.includes(day)&&hour>=p.startHour&&hour<p.endHour;
}
