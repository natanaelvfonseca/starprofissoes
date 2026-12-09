export type FinancialLanguage="pt"|"es";
export type LanguageSource="preference"|"sheet"|"unknown"|"default";
export function resolveFinancialLanguage(_legacyFlag:unknown,preference:unknown):{language:FinancialLanguage;source:LanguageSource}{
 if(preference==="pt"||preference==="es")return {language:preference,source:"preference"};
 return {language:"pt",source:"default"};
}
export function languageLabel(language:FinancialLanguage|null){return language==="es"?"Espanhol":language==="pt"?"Português (Brasil)":"Confirmar idioma";}
