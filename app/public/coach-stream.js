'use strict';
// Small fetch/SSE reader shared by text chat, spoken replies and the coach card.
const CoachStream=(()=>{
 function validReply(value){if(!value||typeof value.text!=='string'||typeof value.complete!=='boolean'||!Array.isArray(value.options))throw new Error('Coachsvar kunne ikke læses. Dine ord er gemt. Prøv igen.');return value}
 async function read(response,onProgress=()=>{}){
  if(!response.ok){let data;try{data=await response.json()}catch{}throw new Error(data?.error||'Coachen kunne ikke svare. Dine ord er gemt. Prøv igen.')}
  if(!(response.headers.get('Content-Type')||'').includes('text/event-stream'))return validReply(await response.json());
  let buffer='',reply=null;
  const frame=text=>{
   let event='message';const lines=[];
   for(const line of text.split(/\r?\n/)){if(line.startsWith('event:'))event=line.slice(6).trim();else if(line.startsWith('data:'))lines.push(line.slice(5).replace(/^ /,''))}
   if(!lines.length)return;
   let data;try{data=JSON.parse(lines.join('\n'))}catch{throw new Error('Forbindelsen til coachen blev afbrudt. Dine ord er gemt. Prøv igen.')}
   if(event==='progress'){if(typeof data.label==='string'&&typeof data.id==='string'&&['working','done','error'].includes(data.state))onProgress(data)}
   else if(event==='error')throw new Error(typeof data.error==='string'?data.error:'Coachen kunne ikke svare. Dine ord er gemt. Prøv igen.');
   else if(event==='reply'){if(reply)throw new Error('Coachsvar kunne ikke læses. Prøv igen.');reply=validReply(data)}
  };
  const append=text=>{
   buffer+=text;if(buffer.length>1000000)throw new Error('Coachsvar blev for langt. Dine ord er gemt. Prøv igen.');
   let match;while((match=/\r?\n\r?\n/.exec(buffer))){frame(buffer.slice(0,match.index));buffer=buffer.slice(match.index+match[0].length)}
  };
  if(response.body?.getReader){
   const reader=response.body.getReader(),decoder=new TextDecoder();
   try{while(true){const {value,done}=await reader.read();if(done){append(decoder.decode());break}append(decoder.decode(value,{stream:true}))}}
   catch(error){try{await reader.cancel()}catch{}if(['TypeError','AbortError','NetworkError'].includes(error?.name))throw new Error('Forbindelsen til coachen blev afbrudt. Dine ord er gemt. Prøv igen.');throw error}
   finally{reader.releaseLock()}
  }else append(await response.text());
  if(!reply||buffer.trim()&&!buffer.trim().startsWith(':'))throw new Error('Forbindelsen til coachen blev afbrudt. Dine ord er gemt. Prøv igen.');
  return reply;
 }
 return {read};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=CoachStream;
