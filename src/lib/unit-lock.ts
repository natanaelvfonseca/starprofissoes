import type {UnitSummary} from "./auth-types.ts";
export function resolveUnitLock(input:{globalLocked:boolean;lockedUnitIds:readonly string[];primaryUnitId:string;activeUnitId:string|null;units:UnitSummary[];owner:boolean}){
 const locked=new Set(input.lockedUnitIds);
 const units=input.owner?input.units:input.units.filter(u=>!locked.has(u.id));
 const activeUnit=units.find(u=>u.id===input.activeUnitId)??units.find(u=>u.id===input.primaryUnitId)??units[0]??null;
 const systemLocked=input.globalLocked||(!input.owner&&locked.has(input.primaryUnitId))||!activeUnit||locked.has(activeUnit.id);
 return {units,activeUnit,systemLocked};
}
