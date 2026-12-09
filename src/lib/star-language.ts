export type FinancialLanguage="pt"|"es";
export type LanguageSource="preference"|"sheet"|"unknown";
export function resolveFinancialLanguage(argentine:unknown,preference:unknown):{language:FinancialLanguage|null;source:LanguageSource}{
 if(preference==="pt"||preference==="es")return {language:preference,source:"preference"};
 const flag=typeof argentine==="string"?argentine.normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase():"";
 if(["sim","si","yes","true","1"].includes(flag))return {language:"es",source:"sheet"};
 if(["nao","no","false","0"].includes(flag))return {language:"pt",source:"sheet"};
 return {language:null,source:"unknown"};
}
export function languageLabel(language:FinancialLanguage|null){return language==="es"?"Español (Argentina)":language==="pt"?"Português (Brasil)":"Confirmar idioma";}
