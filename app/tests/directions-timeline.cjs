const fs=require('fs'),vm=require('vm'),assert=require('assert');
// The event sheet shows a short journey: walks collapsed, lines named the Danish way, one time per leg.
const c={URL,Date,Intl,Map,JSON,Object,Number,String,Array,console,esc:s=>String(s??'').replace(/</g,'&lt;'),records:[]};
vm.createContext(c);vm.runInContext(fs.readFileSync(__dirname+'/../public/directions.js','utf8'),c);
const run=s=>vm.runInContext(s,c);let checks=0;const check=(v,n)=>{assert(v,n);checks++};
const t=s=>`2026-11-21T${s}:00+01:00`;
c.route={departure:t('17:16'),arrival:t('17:49'),seconds:1980,steps:[
 {mode:'WALK',instruction:'Gå mod nord',seconds:120,meters:150},{mode:'WALK',instruction:'Drej til venstre',seconds:180,meters:220},
 {mode:'TRANSIT',line:'B',vehicle:'COMMUTER_TRAIN',color:'#4ca22f',headsign:'Nordby',from:'Sydby St.',to:'Torvet St.',departure:t('17:21'),arrival:t('17:34'),stops:4},
 {mode:'WALK',seconds:20,meters:15},{mode:'WALK',seconds:100,meters:90},
 {mode:'TRANSIT',line:'M3',vehicle:'SUBWAY',headsign:'Cityringen',from:'Torvet St.',to:'Kongens Nytorv St.',departure:t('17:38'),arrival:t('17:40'),stops:1},
 {mode:'WALK',seconds:300,meters:350}]};
const legs=run('directionsJourney(route)');
check(legs.length===6,'two walks, two lines, a final walk and arrival');
check(legs[0].title==='Gå 5 min til Sydby St.'&&run('directionsTime('+JSON.stringify(legs[0].time)+')')==='17:16','first walk is collapsed and ends at the train');
check(legs[1].title==='B-tog mod Nordby'&&legs[1].sub==='Stå af ved Torvet St. · 4 stop','S-train is named like on the platform');
check(legs[2].title==='Gå 2 min til Torvet St.','transfer walk is merged');
check(legs[3].title==='Metro M3 mod Cityringen','metro line name');
check(legs[4].title==='Gå 5 min'&&legs[5].title==='Fremme','last walk and arrival');
const html=run('directionsJourneyHTML(route)');
check(html.includes('--line-color:#4ca22f')&&!html.includes('Drej til venstre'),'line colour is used and turn-by-turn text is hidden');
check(run('directionsLineName({line:"5C",vehicle:"BUS"})')==='Bus 5C'&&run('directionsLineName({line:"Bus 5C",vehicle:"BUS"})')==='Bus 5C','bus naming');
const parts=run('directionsPlaceParts("Dahl & Dahl\\nDronningens Tværgade 6, 1302 København K, Denmark")');
check(parts.name==='Dahl & Dahl'&&parts.detail==='Dronningens Tværgade 6, 1302 København K','calendar location splits into name and address');
console.log(`${checks} timeline checks passed`);
// Clock-aware view: legs behind you fade, the current one is marked; an appointment under way offers the way home.
(()=>{
 const c2={URL,Intl,Map,JSON,Object,Number,String,Array,console,esc:s=>String(s??''),records:[],today:()=> '2026-11-21'};
 let now=Date.parse('2026-11-21T17:25:00+01:00');class Clock extends Date{constructor(...a){super(...(a.length?a:[now]))}static now(){return now}}c2.Date=Clock;
 vm.createContext(c2);vm.runInContext(fs.readFileSync(__dirname+'/../public/directions.js','utf8'),c2);c2.route=c.route;
 const r=s=>vm.runInContext(s,c2);
 const html=r('directionsJourneyHTML(route,Date.now())');
 check(/is-walk is-done/.test(html)&&/is-transit is-current/.test(html),'on the train at 17:25: the walk is done, the B-train is current');
 check(!r('directionsJourneyHTML(route)').includes('is-current'),'without a clock nothing is marked');
 c2.ev={id:'x',date:'2026-11-21',time:'18:00',end:'22:00',location:'Dahl & Dahl'};
 check(!r('directionsOngoing(ev)')&&!r('directionsEntryHTML(ev)').includes('data-home-now'),'before the start the sheet shows the trip there');
 now=Date.parse('2026-11-21T20:30:00+01:00');
 check(r('directionsOngoing(ev)')&&r('directionsEntryHTML(ev)').includes('data-home-now'),'during the appointment the sheet offers Jeg vil hjem');
 c2.late={id:'y',date:'2026-11-21',time:'21:00',end:'01:00'};now=Date.parse('2026-11-22T00:30:00+01:00');check(r('directionsOngoing(late)'),'an appointment past midnight is still under way');
 now=Date.parse('2026-11-21T20:30:00+01:00');
 c2.data={status:'ready',result:{fetchedAt:new Date(now).toISOString(),routes:[{...c.route,departure:'2026-11-21T20:36:00+01:00',arrival:'2026-11-21T21:09:00+01:00'},{...c.route,departure:'2026-11-21T20:51:00+01:00'},{...c.route,departure:'2026-11-21T20:44:00+01:00'}]}};
 const home=r('directionsHomeNowHTML(data)');
 check(home.includes('Gå om 6 min')&&home.includes('Hjemme 21:09')&&home.includes('senere afgange 20:44, 20:51'),'home now: countdown, arrival and later departures in order');
 check(!/opdat/i.test(home),'no refresh button to keep checking');
 check(r('directionsHomeNowHTML({status:"missing-address",message:"Tilføj din hjemmeadresse"})').includes('Tilføj din hjemmeadresse'),'a missing address explains itself');
 // Lookups are spent where they help: within twelve hours, and kept longer while departure is far off.
 now=Date.parse('2026-11-21T10:00:00+01:00');c2.party={id:'p',date:'2026-11-21',time:'18:00'};c2.monday={id:'m',date:'2026-11-23',time:'09:45'};
 c2.sunday={id:'s',date:'2026-11-22',time:'10:00'};
 check(r('directionsAutoSoon(party)')&&r('directionsAutoSoon(sunday)')&&!r('directionsAutoSoon(monday)'),'today and tomorrow are looked up; Monday waits until Sunday');
 c2.records=[{id:'directions-settings',kind:'settings',payload:{automatic:true}}];r('directionsAutoSignature=directionsAutoFingerprint()');
 r(`directionsAutoEntries.set('p|outbound',{pending:false,at:Date.now(),data:{status:'ready',context:{previous:null},result:{routes:[route]}}})`);
 check(r('directionsCompactHTML("p")').includes('Gå 5 min · B-tog · Gå 2 min · Metro M3 · Gå 5 min · fremme 17:49'),'an event card gets one compact line');
 check(r('directionsCompactHTML("m")')==='','no route, no line in the card');
 console.log(`${checks} timeline checks passed`);
})();
