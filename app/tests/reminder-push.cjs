const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const handlers={},notices=[],closed=[],urls=[],messages=[];
let now=Date.parse('2026-11-17T15:45:00+01:00'),windows=[];
class Clock extends Date{static now(){return now}}
const self={
 addEventListener:(name,fn)=>handlers[name]=fn,
 registration:{scope:'https://example.test/lidt/',getNotifications:async()=>notices,showNotification:async(title,options)=>notices.push({title,...options,close:()=>closed.push(options.tag)})},
 clients:{matchAll:async()=>windows,openWindow:async url=>urls.push(url)}
};
vm.runInNewContext(fs.readFileSync(__dirname+'/../public/sw.js','utf8'),{self,Date:Clock,URL});
function trigger(name,event){let task;handlers[name]({...event,waitUntil:promise=>task=promise});return task}
const home={id:'home-1',period:'home',day:'2026-11-17',eventId:'event-1',expiresAt:now/1000+600,title:'Hjemturen',body:'Afgang kl. 16.03'};
(async()=>{
 await trigger('push',{data:{json:()=>home}});
 assert.equal(notices[0].body,home.body);
 await trigger('notificationclick',{notification:notices[0]});const link=new URL(urls[0]);assert.equal(link.searchParams.get('checkin'),'home');assert.equal(link.searchParams.get('event'),'event-1');
 now=Date.parse('2026-11-17T20:00:00+01:00');
 await trigger('push',{data:{json:()=>({...home,id:'evening',period:'evening',expiresAt:now/1000+7200,title:'Rund dagen af',body:'I morgen kl. 07.00'})}});
 assert(closed.includes(home.id)&&notices.at(-1).title==='Rund dagen af');
 await trigger('push',{data:{json:()=>home}});assert.equal(notices.at(-1).data.period,'overview');assert(!notices.at(-1).body.includes('16.03'));
 windows=[{focus:async()=>{},postMessage:data=>messages.push(data)}];
 await trigger('notificationclick',{notification:notices[0]});assert.equal(messages[0].period,'overview');assert(!messages[0].eventId);
 await trigger('push',{data:{json:()=>({period:'leave',body:'Gå hjemmefra nu'})}});assert(!notices.at(-1).body.includes('hjemmefra'));
 console.log('Service worker checks passed for timely delivery, expiry, replacement and both click paths');
})().catch(e=>{console.error(e);process.exitCode=1});

