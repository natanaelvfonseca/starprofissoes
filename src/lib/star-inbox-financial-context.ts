// Exact, unit-scoped association only. A phone match is NOT identity verification.
export type MatchStatus="unidentified"|"not_found"|"ambiguous"|"candidate";
export function exactFinancialPhone(value:unknown):string|null{
 if(typeof value!=="string"||value.length>40||!/^\+?[0-9 ().-]+$/.test(value))return null;
 const digits=value.replace(/\D/g,"");
 return /^[1-9][0-9]{9,14}$/.test(digits)?digits:null;
}
export function matchFinancialPhone<T extends {phone:string|null}>(phone:unknown,rows:T[]):{status:MatchStatus;candidate:T|null}{
 const digits=exactFinancialPhone(phone);
 if(!digits)return {status:"unidentified",candidate:null};
 const matches=rows.filter(row=>exactFinancialPhone(row.phone)===digits);
 if(matches.length!==1)return {status:matches.length?"ambiguous":"not_found",candidate:null};
 return {status:"candidate",candidate:matches[0]};
}
export type FinancialContext={
 status:MatchStatus;
 identityVerified:false;
 canDisclose:false;
 candidate:null|{
  id:string;studentName:string;course:string|null;className:string|null;
  financialStatus:string;sourceStatus:string|null;amount:number|null;currency:string;
  dueDate:string|null;language:"pt"|"es"|null;stage:string;reviewReasons:string[];
  timeline:{id:string;kind:string;content:string;created_at:string}[];
 };
};
