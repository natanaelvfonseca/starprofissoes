export type RiskClass={class_id:string;name:string;overdue:number;today:number;next7:number;total:number};
export type RiskGroup="critical"|"collection"|"prevention"|"monitor";
export const riskOrder:RiskGroup[]=["prevention","critical","monitor","collection"];
export function nearDue(c:RiskClass){return c.today+c.next7;}
export function positiveMedian(values:number[]){
 const sorted=values.filter(v=>Number.isFinite(v)&&v>0).sort((a,b)=>a-b);
 if(!sorted.length)return null;
 const middle=Math.floor(sorted.length/2);
 return sorted.length%2?sorted[middle]:(sorted[middle-1]+sorted[middle])/2;
}
export function classRiskMatrix<T extends RiskClass>(rows:readonly T[]){
 const overdueCut=positiveMedian(rows.map(c=>c.overdue));
 const preventionCut=positiveMedian(rows.map(nearDue));
 const classify=(c:T):RiskGroup=>{
  const overdueHigh=overdueCut!==null&&c.overdue>0&&c.overdue>=overdueCut;
  const preventionHigh=preventionCut!==null&&nearDue(c)>0&&nearDue(c)>=preventionCut;
  return overdueHigh?(preventionHigh?"critical":"collection"):(preventionHigh?"prevention":"monitor");
 };
 const groups:Record<RiskGroup,T[]>={critical:[],collection:[],prevention:[],monitor:[]};
 for(const c of rows)groups[classify(c)].push(c);
 for(const key of riskOrder)groups[key].sort((a,b)=>
  key==="prevention"?nearDue(b)-nearDue(a)||b.overdue-a.overdue:
  key==="critical"?b.overdue+nearDue(b)-a.overdue-nearDue(a):
  key==="collection"?b.overdue-a.overdue:b.total-a.total);
 const collection=[...rows].filter(c=>c.overdue>0).sort((a,b)=>b.overdue-a.overdue).slice(0,5);
 const prevention=[...rows].filter(c=>nearDue(c)>0).sort((a,b)=>nearDue(b)-nearDue(a)).slice(0,5);
 return {overdueCut,preventionCut,groups,classify,collection,prevention};
}
