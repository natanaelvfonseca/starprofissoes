function bounded(value:string|undefined,fallback:number,min:number,max:number){
 const n=value?.trim()?Number(value):NaN;
 return Number.isSafeInteger(n)&&n>=min&&n<=max?n:fallback;
}
export function sdrCapacity(env:Record<string,string|undefined>){
 return {perUnitCycle:bounded(env.STAR_SDR_TASKS_PER_UNIT,2,1,3),unitWorkers:bounded(env.STAR_SDR_UNIT_WORKERS,2,1,3),hourlyAttempts:bounded(env.STAR_SDR_HOURLY_ATTEMPTS,30,1,60)};
}
export const SDR_RETRY_LIMIT=3;
export function sdrRetryDelay(attempts:number){return Math.min(30,2**Math.max(1,attempts))}
