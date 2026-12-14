export const SDR_MEDIA_MAX_BYTES=5*1024*1024;
export function mediaFormat(kind:string,mime:string){
 const m=mime.toLowerCase().split(";")[0].trim();
 if(kind==="audio"){
  const ext:Record<string,string>={"audio/ogg":"ogg","audio/opus":"ogg","audio/mpeg":"mp3","audio/mp4":"m4a","audio/wav":"wav","audio/x-wav":"wav","audio/webm":"webm","audio/flac":"flac"};
  const e=ext[m];return e?{mime:m==="audio/opus"?"audio/ogg":m,extension:e}:null;
 }
 if(kind==="image"&&["image/jpeg","image/png","image/webp"].includes(m))return {mime:m,extension:m==="image/jpeg"?"jpg":m.split("/")[1]};
 if(kind==="document"&&m==="application/pdf")return {mime:m,extension:"pdf"};
 return null;
}
export function validMediaSignature(bytes:Uint8Array,ext:string){
 const ascii=(start:number,end:number)=>String.fromCharCode(...bytes.slice(start,end));
 if(ext==="pdf")return ascii(0,5)==="%PDF-";
 if(ext==="png")return bytes[0]===137&&ascii(1,4)==="PNG"&&bytes[4]===13&&bytes[5]===10&&bytes[6]===26&&bytes[7]===10;
 if(ext==="jpg")return bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
 if(ext==="webp")return ascii(0,4)==="RIFF"&&ascii(8,12)==="WEBP";
 if(ext==="ogg")return ascii(0,4)==="OggS";
 if(ext==="wav")return ascii(0,4)==="RIFF"&&ascii(8,12)==="WAVE";
 if(ext==="m4a")return ascii(4,8)==="ftyp";
 if(ext==="mp3")return ascii(0,3)==="ID3"||bytes[0]===255&&(bytes[1]&224)===224;
 if(ext==="webm")return bytes[0]===26&&bytes[1]===69&&bytes[2]===223&&bytes[3]===163;
 return ext==="flac"&&ascii(0,4)==="fLaC";
}
export function mediaLabel(kind:string){return ({audio:"Áudio",image:"Imagem",document:"Documento",video:"Vídeo",sticker:"Figurinha"} as Record<string,string>)[kind]??"Arquivo"}
