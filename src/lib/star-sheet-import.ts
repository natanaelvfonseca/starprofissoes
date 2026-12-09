import { deriveCollectionExternalKey, deriveSheetPersonKey, normalizeCollectionStatus } from "./star-collection-identity.ts";

const accents=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"_").replace(/^_|_$/g,"");
const pick=(row:Record<string,string>,...names:string[])=>names.map(n=>row[accents(n)]??"").find(x=>x.trim())?.trim()??"";
const digits=(s:string)=>s.replace(/\D/g,"");
export type DebtCurrency = "BRL" | "ARS" | "UNKNOWN";

/** A coluna ARGENTINO da carteira identifica a moeda informada pela operação.
 *  Se houver coluna MOEDA explícita, ela tem prioridade. */
export function currencyForDebtRow(row:Record<string,string>,isStarDebtSheet:boolean):DebtCurrency {
  const named=pick(row,"moeda","currency","divisa").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase();
  if(["ARS","PESO ARGENTINO","PESOS ARGENTINOS","PESOS"].includes(named))return "ARS";
  if(["BRL","REAL","REAIS","REAL BRASILEIRO"].includes(named))return "BRL";
  if(named)return "UNKNOWN";
  const sourceAmount=pick(row,"deve","valor","valor parcela","valor original");
  if(/\bPESOS?(?:\s+ARGENTINOS?)?\s*$/i.test(sourceAmount))return "ARS";
  if(!isStarDebtSheet)return "BRL";
  const argentino=pick(row,"argentino").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase();
  if(argentino==="SIM")return "ARS";
  if(argentino==="NAO")return "BRL";
  return "UNKNOWN";
}

function amount(s:string){
 // Textos da carteira usam também 150.000 PESOS e $ 25,000.00 PESOS.
 // Remover apenas designadores inequívocos, nunca observações, parcelas ou expressões.
 const raw=s.trim()
   .replace(/^(?:R\$|ARS|BRL|\$)\s*/i,"")
   .replace(/\s*PESOS?(?:\s+ARGENTINOS?)?\s*$/i,"")
   .replace(/\s/g,"");
 if(!raw || !/^[0-9.,]+$/.test(raw))return NaN;
 const comma=raw.lastIndexOf(",");
 const dot=raw.lastIndexOf(".");
 let normalized:string;
 if(comma!==-1&&dot!==-1){
   // O separador decimal é o último: 1.234,56 ou 1,234.56.
   normalized=dot>comma?raw.replace(/,/g,""):raw.replace(/\./g,"").replace(",",".");
 }else if(comma!==-1){
   normalized=/^\d{1,3}(?:,\d{3})+$/.test(raw)?raw.replace(/,/g,""):raw.replace(",",".");
 }else if(dot!==-1){
   normalized=/^\d{1,3}(?:\.\d{3})+$/.test(raw)?raw.replace(/\./g,""):raw;
 }else normalized=raw;
 if(!/^[0-9]+(?:\.[0-9]+)?$/.test(normalized))return NaN;
 const parsed=Number(normalized);
 return Number.isFinite(parsed)&&parsed>=0?parsed:NaN;
}
function date(s:string){
 const clean=s.trim();
 const br=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(clean);
 const iso=br?`${br[3]}-${br[2]}-${br[1]}`:clean;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(iso))return null;
 const obj=new Date(iso+"T12:00:00Z");
 return Number.isNaN(obj.getTime())||obj.toISOString().slice(0,10)!==iso?null:iso;
}
export function parseCsv(source:string){
 const text=source.replace(/^\uFEFF/,"");
 const head=text.split(/\r?\n/,1)[0]??"";
 const delimiter=(head.match(/;/g)||[]).length>(head.match(/,/g)||[]).length?";":",";
 const rows:string[][]=[];
 let row:string[]=[],field="",quoted=false;
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(c==='"'){
   if(quoted&&text[i+1]==='"'){field+='"';i++;}else quoted=!quoted;
  }else if(c===delimiter&&!quoted){row.push(field);field="";}
  else if((c==="\n"||c==="\r")&&!quoted){if(c==="\r"&&text[i+1]==="\n")i++;row.push(field);if(row.some(v=>v.trim()))rows.push(row);row=[];field="";}
  else field+=c;
 }
 if(quoted)throw new Error("CSV possui aspas não fechadas.");
 row.push(field);if(row.some(v=>v.trim()))rows.push(row);
 if(rows.length<2)throw new Error("Planilha sem linhas de dados.");
 // Google pode exportar colunas vazias no final. Ignore somente colunas totalmente vazias.
 const headers=rows.shift()!;
 while(headers.length>0 && !headers.at(-1)?.trim() && rows.every(r=>!r[headers.length-1]?.trim()))headers.pop();
 const keys=headers.map(accents);
 if(keys.length>60)throw new Error("Planilha possui muitas colunas.");
 if(new Set(keys).size!==keys.length || keys.some(k=>!k))throw new Error("Cabeçalhos repetidos ou vazios na planilha. Corrija antes de importar.");
 return rows.map(values=>Object.fromEntries(keys.map((key,i)=>[key,values[i]??""])));
}
function normalize(row:Record<string,string>,source:"csv"|"google_sheets",sheetId:string){
 const student=pick(row,"aluno","nome aluno","nome do aluno","nome","estudante");
 const due=date(pick(row,"vencimento","data vencimento","data de vencimento","vencimento parcela"));
 const isStarDebtSheet=source==="google_sheets" && Object.hasOwn(row,"deve");
 const sourceAmount=pick(row,"valor","valor parcela","valor original","valor titulo","valor do titulo","deve");
 const parsedAmount=amount(sourceAmount);
 const openRaw=pick(row,"saldo","saldo devedor","valor em aberto","valor aberto","saldo em aberto","valor pendente");
 const parsedOpen=openRaw?amount(openRaw):parsedAmount;
 const original=isStarDebtSheet&&(!Number.isFinite(parsedAmount)||parsedAmount<=0)?null:parsedAmount;
 const open=isStarDebtSheet&&(!Number.isFinite(parsedOpen)||parsedOpen<=0)?null:parsedOpen;
 if(!student||(!due&&!isStarDebtSheet)||(!isStarDebtSheet&&(!Number.isFinite(parsedAmount)||parsedAmount<=0||!Number.isFinite(parsedOpen))))return null;
 const currency=currencyForDebtRow(row,isStarDebtSheet);
 const contract=pick(row,"contrato","matricula","codigo matricula","numero contrato");
 const installment=pick(row,"id titulo","codigo titulo","parcela","numero parcela","titulo","id parcela");
 const document=digits(pick(row,"cpf","cpf aluno","cpf responsavel","documento","cpf_cnpj"));
 const phone=digits(pick(row,"telefone","celular","whatsapp","telefone aluno","telefone responsavel"));
 const statusRaw=pick(row,"status","situacao","situacao pagamento","status pagamento");
 // O responsável confirmou que todos os registros da aba de cobranças exigem contato,
 // mesmo sem data. Sem vencimento não significa em atraso.
 const explicit=normalizeCollectionStatus(statusRaw);
 const status=isStarDebtSheet && explicit==="unverified" ? "open" : explicit;
 const course=pick(row,"curso","nome curso");
 const externalKey=isStarDebtSheet&&!contract&&!installment
   ? deriveSheetPersonKey({spreadsheetId:sheetId,name:student,phone,course})
   : deriveCollectionExternalKey({contract,installment,document,student,due:due??"",original:parsedAmount,
       course,className:pick(row,"turma","nome turma")});
 return {externalKey,contract,installment,document,phone,student,due,original,open,currency,status,statusRaw,rawDebt:sourceAmount,
  responsible:pick(row,"responsavel","nome responsavel","responsavel financeiro"),
  course:pick(row,"curso","nome curso"),className:pick(row,"turma","nome turma"),
  row
 };
}
/** Valida a planilha inteira sem gravar dados. Usado em testes e antes de transação. */
export function prepareCollectionImport(csv:string,source:"csv"|"google_sheets",sourceReference:string|null){
 if(Buffer.byteLength(csv,"utf8")>4_000_000)throw new Error("Arquivo acima de 4 MB.");
 const raw=parseCsv(csv);
 if(raw.length>10000)throw new Error("Limite de 10.000 linhas por importação.");
 const sheetId=sourceReference?.split("!")[0]??"";
 const isStarDebtSheet=source==="google_sheets"&&raw.every(row=>Object.hasOwn(row,"deve"));
 const ignored=0;
 const parsed=raw.map(row=>normalize(row,source,sheetId));
 const invalid=parsed.filter(x=>!x).length;
 if(invalid===raw.length)throw new Error("Nenhum registro válido. Confira os cabeçalhos e nomes dos alunos.");
 const keys=parsed.filter((p):p is NonNullable<typeof p>=>!!p).map(p=>p.externalKey);
 if(new Set(keys).size!==keys.length)throw new Error("A planilha contém parcelas com identificação repetida. Inclua número de contrato e parcela para evitar juntar cobranças diferentes.");
 if(source==="google_sheets"&&invalid>Math.max(3,Math.floor((raw.length-ignored)*.1))) throw new Error("Há muitas linhas inválidas na planilha; nenhuma parcela foi alterada. Revise o cabeçalho.");
 const amountToReview=parsed.filter(p=>p&&p.open===null).length;
 const currencyToReview=parsed.filter(p=>p&&p.currency==="UNKNOWN").length;
 return {total:raw.length,parsed,invalid,ignored,applied:keys.length,amountToReview,currencyToReview};
}
