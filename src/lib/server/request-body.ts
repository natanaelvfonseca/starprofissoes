/**
 * A server must enforce its own request-size limit. Content-Length can be
 * absent or falsified (chunked uploads), so we count actual streamed bytes.
 */
export class RequestBodyTooLarge extends Error {
  public readonly maxBytes:number;
  constructor(maxBytes:number) {
    super("Corpo da requisição acima do limite permitido.");
    this.maxBytes=maxBytes;
    this.name="RequestBodyTooLarge";
  }
}

export async function readLimitedBody(request:Request,maxBytes:number):Promise<Buffer> {
  if(!Number.isSafeInteger(maxBytes)||maxBytes<1)throw new TypeError("Limite inválido");
  const length=request.headers.get("content-length");
  if(length && /^\d+$/.test(length) && Number(length)>maxBytes)
    throw new RequestBodyTooLarge(maxBytes);
  if(!request.body)return Buffer.alloc(0);
  const reader=request.body.getReader();
  let total=0;
  const parts:Buffer[]=[];
  try {
    while(true){
      const next=await reader.read();
      if(next.done)break;
      total+=next.value.byteLength;
      if(total>maxBytes){
        await reader.cancel("Payload too large").catch(()=>undefined);
        throw new RequestBodyTooLarge(maxBytes);
      }
      parts.push(Buffer.from(next.value));
    }
    return Buffer.concat(parts,total);
  }finally{
    reader.releaseLock();
  }
}
export async function readLimitedJson(request:Request,maxBytes:number):Promise<unknown> {
  const body=await readLimitedBody(request,maxBytes);
  try{return JSON.parse(body.toString("utf8"));}
  catch{return null;}
}
