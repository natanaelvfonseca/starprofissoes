// Presentation-only: never use cached connection state to authorize a send.
export function createSdrReadCache<T>(ttlMs:number,maxEntries=100,clock=Date.now){
 const cache=new Map<string,{value:T;expires:number}>();
 const pending=new Map<string,Promise<T>>();
 return {
  async read(key:string,load:()=>Promise<T>):Promise<T>{
   const entry=cache.get(key);
   if(entry&&entry.expires>clock())return entry.value;
   const existing=pending.get(key);if(existing)return existing;
   const promise=Promise.resolve().then(load).then(value=>{
    // An invalidation during the request must not repopulate stale data.
    if(pending.get(key)===promise){
     cache.delete(key);cache.set(key,{value,expires:clock()+ttlMs});
     while(cache.size>maxEntries){const first=cache.keys().next().value;if(first===undefined)break;cache.delete(first)}
    }
    return value;
   }).finally(()=>{if(pending.get(key)===promise)pending.delete(key)});
   pending.set(key,promise);return promise;
  },
  invalidate(key:string){cache.delete(key);pending.delete(key)}
 };
}
