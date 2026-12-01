'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {read}=require('../public/coach-stream.js');
const reply={text:'Æøå, du kan godt.',complete:true,options:['Okay']};
const frame=(event,data)=>`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
let checks=0;
async function check(label,fn){await fn();checks++;console.log('ok '+label)}
function streamed(text,size=1,onCancel=()=>{}){const bytes=new TextEncoder().encode(text);return new Response(new ReadableStream({start(controller){for(let at=0;at<bytes.length;at+=size)controller.enqueue(bytes.slice(at,at+size));controller.close()},cancel:onCancel}),{headers:{'Content-Type':'text/event-stream; charset=utf-8'}})}
(async()=>{
 const progress={id:'tool-0-1',phase:'search_memory',state:'working',label:'Søger i hukommelsen…'};
 await check('one-byte chunks preserve UTF-8 and separate progress from the answer',async()=>{const events=[];assert.deepEqual(await read(streamed(': heartbeat\n\n'+frame('progress',progress)+frame('reply',reply)),e=>events.push(e)),reply);assert.deepEqual(events,[progress])});
 await check('CRLF and multiline data frames are supported',async()=>{const text='event: reply\r\ndata: {"text":"Hej",\r\ndata: "complete":true,"options":[]}\r\n\r\n';assert.deepEqual(await read(streamed(text,3)),{text:'Hej',complete:true,options:[]})});
 await check('old JSON servers remain compatible',async()=>assert.deepEqual(await read(new Response(JSON.stringify(reply),{headers:{'Content-Type':'application/json'}})),reply));
 await check('authentication errors are preserved',async()=>assert.rejects(()=>read(new Response('{"error":"Log ind først"}',{status:401})),/Log ind først/));
 await check('server errors inside a stream remain retryable',async()=>assert.rejects(()=>read(streamed(frame('progress',progress)+frame('error',{error:'Dine ord er gemt. Prøv igen.'}),8)),/Dine ord er gemt/));
 await check('a connection closing before the answer is an error',async()=>assert.rejects(()=>read(streamed(frame('progress',progress))),/afbrudt/));
 await check('an incomplete answer frame is rejected',async()=>assert.rejects(()=>read(streamed(frame('reply',reply).slice(0,-2))),/afbrudt/));
 await check('invalid JSON frames are rejected',async()=>assert.rejects(()=>read(streamed('event: reply\ndata: {broken}\n\n')),/afbrudt/));
 await check('duplicate answers are rejected',async()=>assert.rejects(()=>read(streamed(frame('reply',reply)+frame('reply',reply))),/kunne ikke læses/));
 await check('invalid response shapes are rejected',async()=>assert.rejects(()=>read(streamed(frame('reply',{text:'Hej'}))),/kunne ikke læses/));
 await check('heartbeats and unknown event types do not become answers',async()=>assert.deepEqual(await read(streamed(': keep-alive\n\n'+frame('future',{ignored:true})+frame('reply',reply),17)),reply));
 await check('network loss has a clear Danish error',async()=>{const response=new Response(new ReadableStream({start(c){c.error(new TypeError('terminated'))}}),{headers:{'Content-Type':'text/event-stream'}});await assert.rejects(()=>read(response),/Dine ord er gemt/)});
 await check('non-streaming browser fallback still returns a valid answer',async()=>assert.deepEqual(await read({ok:true,headers:new Headers({'Content-Type':'text/event-stream'}),body:null,text:async()=>frame('reply',reply)}),reply));
 await check('reader locks are released on errors',async()=>{const response=streamed(frame('error',{error:'Fejl'}));await assert.rejects(()=>read(response),/Fejl/);assert.equal(response.body.locked,false)});

 const app=fs.readFileSync(require.resolve('../public/app.js'),'utf8');const start=app.indexOf('// Activity is attached');const end=app.indexOf('\nfunction toast(',start);assert(start>=0&&end>start);
 let clock=1000;const timers=new Map(),nodes=[];const escaped=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const context={crypto:{randomUUID:()=> 'activity-test'},Date:{now:()=>clock},setInterval:fn=>{timers.set(1,fn);return 1},clearInterval:id=>timers.delete(id),document:{querySelectorAll:()=>nodes},esc:escaped};
 vm.createContext(context);vm.runInContext(app.slice(start,end)+'\nthis.activityTest={startCoachActivity,paintCoachActivity,finishCoachActivity,coachActivityHTML};',context);
 const ui=context.activityTest;
 await check('activity is request-scoped and starts a real elapsed timer',async()=>{const a=ui.startCoachActivity('conversation-a');assert.equal(a.sourceId,'conversation-a');assert.equal(timers.size,1);clock+=3000;assert.match(ui.coachActivityHTML(a),/>3 s</);ui.finishCoachActivity(a);assert.equal(timers.size,0)});
 await check('status rendering escapes server text and keeps only three completed steps',async()=>{const a=ui.startCoachActivity();ui.paintCoachActivity(a,{...progress,label:'<img onerror=alert(1)>'});for(let i=0;i<5;i++)ui.paintCoachActivity(a,{id:'step-'+i,phase:'search_memory',state:'done',label:'Læs '+i});const html=ui.coachActivityHTML(a);assert(!html.includes('<img'));assert(html.includes('&lt;img'));assert.equal((html.match(/<li>/g)||[]).length,3);ui.finishCoachActivity(a)});
 await check('finished activity ignores late events and releases its timer',async()=>{const a=ui.startCoachActivity();ui.finishCoachActivity(a);ui.paintCoachActivity(a,{...progress,label:'Late'});assert.notEqual(a.label,'Late');assert.equal(timers.size,0)});
 console.log(`${checks} checks passed`);
})().catch(error=>{console.error(error);process.exitCode=1});
