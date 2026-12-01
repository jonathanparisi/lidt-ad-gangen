'use strict';
const $=id=>document.getElementById(id), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let status={},records=[],selected=dayKey(new Date()),conversation=null,busy=false,recorder=null,stream=null,peer=null,channel=null,voiceMessages=[],activeVoiceConversation=null,panelKind='',panelEvent='';
const defaults={morning:'08:00',midday:'13:00',evening:'20:00',notifications:false,middayEnabled:false,voiceMode:'conversation',taskReminders:true,detailedPush:true};
const checkIcon='<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',trashIcon='<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',chevron='<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>';
function dayKey(date){return new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Copenhagen'}).format(date)}
function dateFrom(key){return new Date(key+'T12:00:00')}
function move(key,n){const d=dateFrom(key);d.setDate(d.getDate()+n);return dayKey(d)}
function today(){return dayKey(new Date())}
function day(key=selected){return records.find(r=>r.id==='day-'+key)?.payload||{tasks:[]}}
function settings(){return {...defaults,...records.find(r=>r.id==='settings')?.payload}}
function weekday(key){return dateFrom(key).toLocaleDateString('da-DK',{weekday:'long'})}
function shortDate(key){return key===today()?'i dag':key===move(today(),1)?'i morgen':dateFrom(key).toLocaleDateString('da-DK',{weekday:'short',day:'numeric',month:'short'}).replace('.','')}
async function api(action,method='GET',data,attempt=0){const opts={method,headers:{'X-CSRF-Token':status.csrf}};if(data instanceof FormData)opts.body=data;else if(data!==undefined){opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(data)}let r;try{r=await fetch('api.php?action='+action,opts)}catch{throw new Error('Forbindelsen til serveren blev afbrudt. Prøv igen.')}let j;try{j=await r.json()}catch{throw new Error('Svaret fra serveren kunne ikke læses. Prøv igen.')}if(r.status===503&&j?.retryable===true&&method==='GET'&&attempt<2){await new Promise(resolve=>setTimeout(resolve,150*(attempt+1)));return api(action,method,data,attempt+1)}if(!r.ok)throw new Error(typeof j?.error==='string'?j.error:'Kunne ikke gennemføre. Prøv igen.');if(!j||typeof j!=='object')throw new Error('Svaret fra serveren kunne ikke læses. Prøv igen.');return j}
// Activity is attached to one request; repainting it never rebuilds the chat form or changes focus.
let chatActivity=null,overviewActivity=null;
function startCoachActivity(sourceId=''){const a={id:crypto.randomUUID(),sourceId,started:Date.now(),label:'Sender beskeden…',steps:[],finished:false};a.timer=setInterval(()=>paintCoachActivity(a),1000);return a}
function coachStepsHTML(a){return a.steps.slice(-3).map(s=>`<li><span aria-hidden="true">${s.state==='error'?'·':'✓'}</span> ${esc(s.label)}</li>`).join('')}
function coachActivityHTML(a){if(!a)return '<span>Coachen arbejder…</span>';return `<div class="coach-progress" data-coach-activity="${esc(a.id)}" aria-busy="true"><div class="coach-progress-current"><span class="coach-progress-dot" aria-hidden="true"></span><span data-coach-label role="status" aria-live="polite">${esc(a.label)}</span><span class="coach-progress-time" data-coach-time aria-hidden="true">${Math.floor((Date.now()-a.started)/1000)} s</span></div><ul data-coach-steps aria-label="Afsluttede trin">${coachStepsHTML(a)}</ul></div>`}
function paintCoachActivity(a,event){
 if(a.finished)return;
 if(event){if(event.state==='working')a.label=event.label;else if(event.phase!=='model'){const entry={id:event.id,label:event.label,state:event.state};const i=a.steps.findIndex(s=>s.id===entry.id);if(i<0)a.steps.push(entry);else a.steps[i]=entry}}
 for(const el of document.querySelectorAll(`[data-coach-activity="${a.id}"]`)){el.querySelector('[data-coach-label]').textContent=a.label;el.querySelector('[data-coach-time]').textContent=Math.floor((Date.now()-a.started)/1000)+' s';const list=el.querySelector('[data-coach-steps]');if(event)list.innerHTML=coachStepsHTML(a)}
}
function finishCoachActivity(a){a.finished=true;clearInterval(a.timer);for(const el of document.querySelectorAll(`[data-coach-activity="${a.id}"]`))el.setAttribute('aria-busy','false')}
async function requestCoach(source,key,activity){const response=await fetch('api.php?action=chat',{method:'POST',headers:{'X-CSRF-Token':status.csrf,'Content-Type':'application/json',Accept:'text/event-stream'},body:JSON.stringify({messages:source.payload.messages.map(({role,content})=>({role,content})),day:key,stream:true})});return CoachStream.read(response,event=>paintCoachActivity(activity,event))}
function toast(text){const t=$('toast');t.textContent=text;t.classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>t.classList.remove('show'),4000)}
async function save(id,kind,key,payload){await api('state','POST',{id,kind,day:key,payload});const r={id,kind,day:key,payload:structuredClone(payload),updated:Date.now()/1000};records=records.filter(x=>x.id!==id);records.unshift(r)}
async function saveDay(payload,key=selected){await save('day-'+key,'day',key,payload);render()}
async function reload(){const state=await api('state');records=state.records;awardsReady=true;render()}
const pageDays=Array.from({length:5},(_,i)=>move(today(),i));

// Appointments live in their own records. Each has at most one "get ready" item (the evening before) and a calculated departure time.
function events(){return records.filter(r=>r.kind==='event'&&!r.payload.ignored&&!r.payload.calendarMissing).map(r=>r.payload).sort((a,b)=>(a.date+(a.time||'99')).localeCompare(b.date+(b.time||'99')))}
function eventById(id){return events().find(e=>e.id===id)}
function placeName(e){return (e.place||'').trim()||e.title}
function prepItems(){return events().filter(e=>e.prep&&e.date>=today()).map(e=>({...e.prep,id:'prep-'+e.id,kind:'prep',event:e}))}
// A task that waits for something else (an answer, a delivery) is not on any day: it lives under "Venter på" until it can be done.
function taskItems(key){return day(key).tasks.filter(t=>!t.waitingFor).map(t=>({...t,kind:'task',day:key}))}
function overdue(){const from=move(today(),-7);return records.filter(r=>r.kind==='day'&&r.day<today()&&r.day>=from).flatMap(r=>taskItems(r.day)).filter(t=>!t.done&&!routineExpired(t)).map(t=>({...t,late:true}))}
function nudge(){return records.find(r=>r.id==='nudge-'+today())?.payload}
function nowMinutes(){const [h,m]=new Intl.DateTimeFormat('da-DK',{timeZone:'Europe/Copenhagen',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date()).split(/[.:]/).map(Number);return h*60+m}
function toMinutes(clock){const [h,m]=clock.split(':').map(Number);return h*60+m}
function inTime(mins){return mins<60?mins+' min':Math.floor(mins/60)+' t'+(mins%60?' '+mins%60+' min':'')}
function eventPhrase(e){return `${e.title} ${shortDate(e.date)}`}
function longDate(key){return dateFrom(key).toLocaleDateString('da-DK',{weekday:'long',day:'numeric',month:'long'})}
function prepWhen(p){return p.date===today()?'i aften':p.date===move(today(),1)?'i morgen aften':weekday(p.date)+' aften'}
function cssId(s){return 'v'+String(s).replace(/[^a-zA-Z0-9_-]/g,'')}
// ---------- The way home: route per place, live departures from Rejseplanen ----------
function placeKey(name){return String(name||'').trim().toLowerCase().replace(/æ/g,'ae').replace(/ø/g,'oe').replace(/å/g,'aa').replace(/é/g,'e').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')}
function placeOf(e){const k=placeKey(placeName(e));return records.find(r=>r.kind==='place'&&placeKey(r.payload.name)===k)?.payload}
function routeOf(e){const r=placeOf(e)?.route;return r?.to?r:null}
function homeAt(e){return e.end||routeOf(e)?.home||'15:30'}
function mapsLink(r){return `https://maps.apple.com/?saddr=${encodeURIComponent(r.from||r.to)}&daddr=${encodeURIComponent(r.to)}&dirflg=r`}
const transit={};
function wayHome(e){const entry=transit[e.id];return entry?.at>Date.now()-5*60000?entry.data:null}
// Fetched for today's appointments from three hours before the day ends; refreshed every two minutes.
function wantTransit(e){if(e.date!==today()||!routeOf(e))return false;const m=nowMinutes(),h=toMinutes(homeAt(e));return m>=h-180&&m<=h+90}
async function loadTransit(e){const c=transit[e.id];if(c?.busy||(c&&Date.now()-c.at<120000))return;transit[e.id]={...c,busy:true,at:Date.now()};try{const data=await api('transit','POST',{eventId:e.id});transit[e.id]={data,at:Date.now()};render()}catch(err){transit[e.id]={data:null,at:Date.now()};console.warn(err)}}
function tripLine(t){return `${esc(t.lines.join(' + '))} ${esc(t.rt||t.dep)}${t.rt?` <s>${esc(t.dep)}</s>`:''} → ${esc(t.to.replace(/ St\.$/,''))} ${esc(t.arr)}`}
function verb(mode){return {cykel:'Cykl',gå:'Gå',bil:'Kør'}[mode]||'Tag afsted'}

// ---------- Motion: changes morph in place instead of the page jumping ----------
// Only elements visible on the current page get a transition name, so off-screen items never fly over the dock.
function nameVisible(){const page=$('pages').children[currentPage+1];if(!page)return;const box=page.getBoundingClientRect();page.querySelectorAll('[data-vt]').forEach(el=>{const r=el.getBoundingClientRect();if(r.bottom>box.top&&r.top<box.bottom)el.style.viewTransitionName=el.dataset.vt})}
function update(change){if(!document.startViewTransition||document.hidden||matchMedia('(prefers-reduced-motion: reduce)').matches){change();return}nameVisible();const t=document.startViewTransition(()=>{change();nameVisible()});[t.ready,t.finished,t.updateCallbackDone].forEach(p=>p.catch(()=>{}))}
const wait=ms=>new Promise(r=>setTimeout(r,ms));

// ---------- Rows and cards ----------
function itemRow(item,page){
 const prep=item.kind==='prep',key=prep?item.date:item.day;
 const meta=prep?[item.time?'Kl. '+item.time:'I aften',...item.checklist].join(' · '):[item.time?'kl. '+item.time:'',item.note,item.late?'fra '+weekday(key):''].filter(Boolean).join(' · ');
 return `<div class="task ${item.done?'done':''} ${item.late?'overdue':''} ${prep?'prep':''}" data-vt="${cssId(page+'t'+item.id)}"><button class="task-check" role="checkbox" data-toggle="${esc(item.id)}" data-kind="${item.kind}" data-ref="${esc(prep?item.event.id:key)}" aria-checked="${!!item.done}" aria-label="${esc(item.title)}">${checkIcon}</button><button class="task-info" ${prep?`data-event="${esc(item.event.id)}"`:`data-edit="${esc(item.id)}" data-day="${key}"`}><span class="task-title">${esc(item.title)}</span>${meta?`<small>${esc(meta)}</small>`:''}</button></div>`;
}
function eventCard(e,page,withDay=false){
 const left=e.date===today()&&e.leave?toMinutes(e.leave)-nowMinutes():null;
 const go=e.leave?(e.date<today()||left!==null&&left<0?`Planlagt afgang var kl. ${esc(e.leave)}`:left!==null&&left>0&&left<=180?`Gå om ${inTime(left)} · kl. ${esc(e.leave)}`:`Gå hjemmefra kl. ${esc(e.leave)}`):esc(e.place||(directionsHomeDefault(e)?'Hjemme':''));
 const tag=e.allDay?'<span class="tag">Hele dagen</span>':!e.time?'<span class="tag warn">Mangler tid</span>':e.travel==null&&e.place&&!directionsHomeDefault(e)&&e.date>=today()?(directionsClientPreferences().automatic!==false?`<span class="tag" data-auto-travel-warning="${esc(e.id)}">Rute beregnes automatisk</span>`:`<span class="tag warn" data-auto-travel-warning="${esc(e.id)}">Mangler rejsetid</span>`):e.prep?(e.prep.done?'<span class="tag ok">Klar</span>':`<span class="tag">Gør klar ${esc(prepWhen(e.prep))}</span>`):'';
 const w=wantTransit(e)?wayHome(e):null,home=w?.trips?.[0]?`<small class="home-line">Hjem: ${tripLine(w.trips[0])}${w.setOff?` · ${verb(w.route.mode)} ${esc(w.setOff)}`:''}</small>`:'';
 return `<button class="card event-card" data-event="${esc(e.id)}" data-vt="${cssId(page+'e'+e.id)}"><span class="event-clock"><strong>${e.time?esc(e.time):'–'}</strong>${withDay?`<small>${esc(shortDate(e.date))}</small>`:''}</span><span class="event-body"><strong>${esc(e.title)}</strong>${go?`<small data-auto-departure="${esc(e.id)}">${go}</small>`:''}<span class="directions-auto-summary compact" data-auto-summary="${esc(e.id)}">${directionsCompactHTML(e.id)}</span>${e.until?`<small>Hjem ${esc(shortDate(e.until))}${e.end?' kl. '+esc(e.end):''}</small>`:''}${home}${tag}</span>${chevron}</button>`;
}
function prepCard(p,page){return `<div class="card prep-card ${p.done?'done':''}" data-vt="${cssId(page+'p'+p.id)}"><button class="task-check" role="checkbox" data-toggle="${esc(p.id)}" data-kind="prep" data-ref="${esc(p.event.id)}" aria-checked="${!!p.done}" aria-label="${esc(p.title)}">${checkIcon}</button><button class="task-info" data-event="${esc(p.event.id)}"><small class="eyebrow">${p.time?'Kl. '+esc(p.time):'I aften'} · ${esc(p.event.title)} ${esc(shortDate(p.event.date))}</small><span class="task-title">${esc(p.title)}</span><small>${esc(p.checklist.join(' · '))}</small></button></div>`}

// ---------- Wins: what you did although it was hard. Evidence kept for good; no points, no streaks ----------
const starIcon='<svg viewBox="0 0 24 24"><path d="M12 3.6l2.5 5.2 5.7.8-4.1 4 1 5.7L12 16.6l-5.1 2.7 1-5.7-4.1-4 5.7-.8z"/></svg>';
let freshWin='';
function wins(){return records.filter(r=>r.kind==='win').map(r=>({...r.payload,id:r.id,day:r.day})).sort((a,b)=>b.day.localeCompare(a.day)||(b.created||0)-(a.created||0))}
function addWins(list){for(const w of list){records=records.filter(r=>r.id!==w.id);records.push({id:w.id,kind:'win',day:w.day,payload:w,updated:Date.now()/1000});freshWin=w.id}setTimeout(()=>freshWin='',2000)}
function weekStart(key){return move(key,-((dateFrom(key).getDay()+6)%7))}
function isoWeek(key){const d=dateFrom(key);d.setDate(d.getDate()+3-(d.getDay()+6)%7);const jan4=new Date(d.getFullYear(),0,4,12);return 1+Math.round(((d-jan4)/864e5-3+(jan4.getDay()+6)%7)/7)}
// Today's wins stay on the overview; on other days the latest one is there to remember.
function winsHTML(){const all=wins();if(!all.length)return '';const now=today(),todays=all.filter(w=>w.day===now),week=all.filter(w=>w.day>=weekStart(now)).length,shown=todays.length?todays.slice(0,2):all.slice(0,1);
 return `<button class="card win-card${shown.some(w=>w.id===freshWin)?' fresh':''}" data-wins data-vt="vwins"><span class="win-mark">${starIcon}</span><span class="win-body"><small class="eyebrow">Det klarede du${week?' · '+week+' denne uge':''}</small>${shown.map(w=>`<strong>${esc(w.text)}</strong>`).join('')}${todays.length?'':`<small>${esc(shortDate(all[0].day))}</small>`}</span>${chevron}</button>`}
function winsPanel(){const all=wins(),start=weekStart(today()),groups=[];
 for(const w of all){const ws=weekStart(w.day),label=ws===start?'Denne uge':ws===move(start,-7)?'Sidste uge':'Uge '+isoWeek(w.day);let g=groups.at(-1);if(!g||g.label!==label)groups.push(g={label,list:[]});g.list.push(w)}
 panel('Det klarede du',`<p class="muted">Det du gjorde, selvom det var svært. Det er beviser, også på de dage hvor tvivlen siger noget andet.</p>${groups.map(g=>`<div class="memory-group"><h3>${esc(g.label)} · ${g.list.length}</h3>${g.list.map(w=>`<details class="win-item"><summary><span>${esc(w.text)}</span><small>${esc(shortDate(w.day))}${w.hard?' · '+esc(w.hard):''}</small></summary><button type="button" class="text-button danger" data-unwin="${esc(w.id)}">Fjern fra listen</button></details>`).join('')}</div>`).join('')||'<p class="muted" style="margin-top:20px">Her samles det, du klarer, selvom det er svært. Fortæl coachen, når du har gjort noget, der kostede noget.</p>'}`,'wins');
 $('panel-body').querySelectorAll('[data-unwin]').forEach(b=>b.onclick=async()=>{if(!confirm('Fjern den fra listen?'))return;try{await api('state','DELETE',{id:b.dataset.unwin});records=records.filter(r=>r.id!==b.dataset.unwin);render();winsPanel()}catch(e){toast(e.message)}});
}
// ---------- Badges: Apple Watch-style awards, earned from wins, appointments and trips. Never lost, no streaks ----------
const METALS={gold:['#fff6cf','#e9c45b','#a77d1f','#f6dd8d','#80590f'],silver:['#ffffff','#dde2e8','#8f99a6','#f1f3f6','#666f7b'],bronze:['#ffe3c7','#dc9d5f','#8b5523','#f2c493','#6a3c12'],locked:['#a1a1a6','#6d6d73','#3d3d42','#86868b','#2e2e33']};
const MONTH_NAMES=['januar','februar','marts','april','maj','juni','juli','august','september','oktober','november','december'],MONTH_ABBR=['JAN','FEB','MAR','APR','MAJ','JUN','JUL','AUG','SEP','OKT','NOV','DEC'];
const MONTH_COLORS=['#4fb7f0','#ff6fa8','#34c759','#7ccf4a','#b4d23c','#f5c518','#ff9f0a','#ff6b4a','#e0902f','#af52de','#6e5bef','#e5352b'];
const GLYPHS={
 star:'<path d="M60 29l9 18.3 20.2 2.9-14.6 14.3 3.4 20.1L60 75.1l-18 9.5 3.4-20.1L30.8 50.2 51 47.3z"/>',
 bolt:'<path d="M67 25L40 66h18l-5 29 28-43H63z"/>',
 plane:'<path d="M60 26c3.3 0 5.5 3.2 5.5 7.3v17.4l24 13.1v6.6l-24-7v16.4l7.7 5.6v5.6L60 87.7l-13.2 3.3v-5.6l7.7-5.6V63.4l-24 7v-6.6l24-13.1V33.3c0-4.1 2.2-7.3 5.5-7.3z"/>',
 summit:'<path d="M25 89l25-39 10 15 11-19 24 43z"/><path d="M71 47V26" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/><path d="M72.5 27l14 5-14 5z"/>',
 door:'<g fill="none" stroke="currentColor" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"><path d="M57 31H39v58h18"/><path d="M53 60h33M75 49l11 11-11 11"/></g>',
 check:'<path d="M36 61l16 16 33-34" fill="none" stroke="currentColor" stroke-width="10.5" stroke-linecap="round" stroke-linejoin="round"/>'
};
const BADGES=[
 {id:'first',name:'Første sejr',desc:'Din første sejr over tvivlen.',shape:'circle',metal:'gold',color:'#22b55a',glyph:'star'},
 {id:'wins5',name:'5 sejre',desc:'Fem gange har du gjort det, selvom det var svært.',shape:'hex',metal:'bronze',color:'#ff8a1f',text:'5',sub:'SEJRE',goal:5},
 {id:'wins10',name:'10 sejre',desc:'Ti beviser på, at du kan.',shape:'oct',metal:'silver',color:'#2f7fe0',text:'10',sub:'SEJRE',goal:10},
 {id:'wins25',name:'25 sejre',desc:'Femogtyve gange, hvor tvivlen ikke fik det sidste ord.',shape:'shield',metal:'gold',color:'#8b3fe0',text:'25',sub:'SEJRE',goal:25},
 {id:'wins50',name:'50 sejre',desc:'Halvtreds beviser. Det er ikke held.',shape:'seal',metal:'gold',color:'#e0303a',text:'50',sub:'SEJRE',goal:50},
 {id:'wins100',name:'100 sejre',desc:'Hundrede gange. Det er dig.',shape:'circle',metal:'gold',color:'#2c2c30',text:'100',textSize:31,sub:'SEJRE',ink:'#ffe08a',goal:100},
 {id:'week',name:'Stærk uge',desc:'Tre sejre i samme uge.',shape:'squircle',metal:'silver',color:'#0fb5e4',glyph:'bolt',repeat:true},
 {id:'anyway',name:'Tog afsted',desc:'Du gennemførte en aftale, der var svær på forhånd.',shape:'shield',metal:'gold',color:'#ff9f0a',glyph:'door',repeat:true},
 {id:'hard',name:'Gjort alligevel',desc:'Det var svært undervejs, og du gjorde det alligevel.',shape:'hexflat',metal:'silver',color:'#f0544a',glyph:'summit',repeat:true},
 {id:'trip',name:'Ude i verden',desc:'Du tog afsted på en rejse og kom hjem igen.',shape:'circle',metal:'silver',color:'#3ba7ff',glyph:'plane',repeat:true},
 {id:'prepared',name:'Forberedt',desc:'Fem gange gjort klar aftenen før.',shape:'squircle',metal:'gold',color:'#16b896',glyph:'check',goal:5},
 {id:'month',name:'Månedens sejre',desc:'Otte sejre i samme måned.',shape:'seal',metal:'gold',color:'#af52de',repeat:true,goal:8},
];
function monthBadge(ym){const m=+ym.slice(5,7);return {...BADGES.find(b=>b.id==='month'),id:'month-'+ym,name:MONTH_NAMES[m-1][0].toUpperCase()+MONTH_NAMES[m-1].slice(1)+' '+ym.slice(0,4),text:MONTH_ABBR[m-1],textSize:27,sub:ym.slice(0,4),color:MONTH_COLORS[m-1]}}
function shade(hex,amt){const n=parseInt(hex.slice(1),16),t=amt<0?0:255,p=Math.abs(amt);return '#'+[n>>16,(n>>8)&255,n&255].map(v=>Math.round((t-v)*p+v).toString(16).padStart(2,'0')).join('')}
function badgeShape(shape){
 const poly=(n,r,rot,inner)=>{const m=inner?n*2:n,pts=[];for(let i=0;i<m;i++){const a=rot+i*2*Math.PI/m,rr=inner&&i%2?r*inner:r;pts.push((60+rr*Math.cos(a)).toFixed(1)+' '+(60+rr*Math.sin(a)).toFixed(1))}return 'M'+pts.join('L')+'Z'};
 return {circle:'M60 5a55 55 0 1 0 .01 0Z',hex:poly(6,56,-Math.PI/2),hexflat:poly(6,56,0),oct:poly(8,56,Math.PI/8),seal:poly(16,57,-Math.PI/2,.9),squircle:'M60 6C99 6 114 21 114 60C114 99 99 114 60 114C21 114 6 99 6 60C6 21 21 6 60 6Z',shield:'M60 5L106 19V57C106 87 86 106 60 116C34 106 14 87 14 57V19Z'}[shape];
}
// A medal: metal rim, a coloured face lit from the top left, an embossed symbol and a gloss on the upper half.
function badgeSVG(b,locked=false){
 const id='bdg-'+b.id+(locked?'-l':''),m=METALS[locked?'locked':b.metal],base=locked?'#48484e':b.color,shape=badgeShape(b.shape),inner='translate(60 60) scale(.8) translate(-60 -60)',ink=locked?'#ffffff40':(b.ink||'#fff');
 const glyph=b.text?`<text x="60" y="${b.sub?67:73}" text-anchor="middle" font-size="${b.textSize||38}" font-weight="800" letter-spacing="-1" fill="${ink}" font-family="ui-rounded,'SF Pro Rounded',-apple-system,system-ui,sans-serif">${b.text}</text>${b.sub?`<text x="60" y="83" text-anchor="middle" font-size="9.5" font-weight="800" letter-spacing="2" fill="${ink}" opacity=".85" font-family="-apple-system,system-ui,sans-serif">${b.sub}</text>`:''}`:`<g fill="currentColor" style="color:${ink}">${GLYPHS[b.glyph]}</g>`;
 return `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120"><defs><linearGradient id="${id}-r" x1="0" y1="0" x2=".35" y2="1"><stop offset="0" stop-color="${m[0]}"/><stop offset=".3" stop-color="${m[1]}"/><stop offset=".55" stop-color="${m[2]}"/><stop offset=".8" stop-color="${m[3]}"/><stop offset="1" stop-color="${m[4]}"/></linearGradient><radialGradient id="${id}-f" cx=".35" cy=".22" r=".95"><stop offset="0" stop-color="${shade(base,.45)}"/><stop offset=".55" stop-color="${base}"/><stop offset="1" stop-color="${shade(base,-.55)}"/></radialGradient><clipPath id="${id}-c"><path d="${shape}" transform="${inner}"/></clipPath><filter id="${id}-s" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="1.6" stdDeviation="1.3" flood-color="#000" flood-opacity="${locked?.15:.42}"/></filter></defs><path d="${shape}" fill="url(#${id}-r)" stroke="url(#${id}-r)" stroke-width="4" stroke-linejoin="round"/><path d="${shape}" transform="${inner}" fill="url(#${id}-f)"/><path d="${shape}" transform="${inner}" fill="none" stroke="#000" stroke-opacity=".3" stroke-width="2.4"/><g filter="url(#${id}-s)">${glyph}</g>${locked?'':`<g clip-path="url(#${id}-c)"><path d="M0 0H120V47C92 37 28 37 0 53Z" fill="#fff" opacity=".2"/></g>`}</svg>`;
}
// Badges are shown as PNG bitmaps, drawn once from the SVG. Safari re-renders vector images (and the filters inside)
// on every frame of a 3D turn, so both inline SVG and SVG images lagged there; a bitmap is only moved by the GPU.
// Until a badge's bitmap is ready, its SVG image stands in.
const badgeSvgUrls=new Map(),badgeBitmaps=new Map(),badgeJobs=new Map();
const badgeKey=(b,locked)=>b.id+(locked?'-l':'');
function badgeSvgUrl(b,locked){const key=badgeKey(b,locked);if(!badgeSvgUrls.has(key))badgeSvgUrls.set(key,'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(badgeSVG(b,locked)));return badgeSvgUrls.get(key)}
function rasterize(b,locked=false){
 const key=badgeKey(b,locked);if(badgeBitmaps.has(key))return Promise.resolve(badgeBitmaps.get(key));if(badgeJobs.has(key))return badgeJobs.get(key);
 const job=(async()=>{const img=new Image();img.src=badgeSvgUrl(b,locked);await img.decode();const size=480,c=document.createElement('canvas');c.width=c.height=size;c.getContext('2d').drawImage(img,0,0,size,size);
  const blob=await new Promise(r=>c.toBlob(r,'image/png'));if(!blob)throw new Error('no bitmap');const url=URL.createObjectURL(blob);badgeBitmaps.set(key,url);
  document.querySelectorAll('img[data-badge]').forEach(i=>{if(i.dataset.badge===key)i.src=url});return url})().catch(()=>badgeSvgUrl(b,locked));
 badgeJobs.set(key,job);return job;
}
function badgeImg(b,locked=false){const key=badgeKey(b,locked),src=badgeBitmaps.get(key);if(!src)rasterize(b,locked);return `<img class="badge" data-badge="${esc(key)}" src="${src||badgeSvgUrl(b,locked)}" alt="" draggable="false" decoding="async">`}
// Start a spin only when the bitmap is in place and decoded, so no frame is spent drawing.
async function spinWhenReady(root,b,locked=false){const img=root.querySelector('.award-medal img');if(img){img.src=await rasterize(b,locked);await img.decode().catch(()=>{})}requestAnimationFrame(()=>root.classList.add('go'))}
// Every badge instance with the day it was earned, replayed from your own history.
function awards(){
 const ws=wins().slice().reverse(),evs=events(),out=[],add=(id,key,day,extra={})=>out.push({...BADGES.find(b=>b.id===id),...extra,key,day});
 if(ws.length)add('first','first',ws[0].day);
 for(const t of [5,10,25,50,100])if(ws.length>=t)add('wins'+t,'wins'+t,ws[t-1].day);
 const byWeek={},byMonth={};for(const w of ws){(byWeek[weekStart(w.day)]=byWeek[weekStart(w.day)]||[]).push(w);(byMonth[w.day.slice(0,7)]=byMonth[w.day.slice(0,7)]||[]).push(w)}
 for(const [k,l] of Object.entries(byWeek))if(l.length>=3)add('week','week:'+k,l[2].day);
 for(const [k,l] of Object.entries(byMonth))if(l.length>=8)out.push({...monthBadge(k),key:'month:'+k,day:l[7].day});
 const now=today();
 for(const e of evs){
  if(e.outcome&&e.concerns?.length)add('anyway','anyway:'+e.id,e.date,{note:e.title});
  if(e.outcome==='Svært')add('hard','hard:'+e.id,e.date,{note:e.title});
  if(e.until&&(e.until<now||(e.until===now&&toMinutes(e.end||'23:59')<=nowMinutes())))add('trip','trip:'+e.id,e.until,{note:e.title});
 }
 const preps=evs.filter(e=>e.prep?.done).map(e=>e.prep.date).sort();if(preps.length>=5)add('prepared','prepared',preps[4]);
 return out.sort((a,b)=>a.day.localeCompare(b.day));
}
function awardProgress(b){const ws=wins(),now=today();
 if(b.id.startsWith('wins'))return `${ws.length} af ${b.goal}`;
 if(b.id==='week')return `${ws.filter(w=>w.day>=weekStart(now)).length} af 3 denne uge`;
 if(b.id.startsWith('month'))return `${ws.filter(w=>w.day.startsWith(now.slice(0,7))).length} af 8 denne måned`;
 if(b.id==='prepared')return `${events().filter(e=>e.prep?.done).length} af 5`;
 return b.id==='first'?'Din første sejr venter':'Endnu ikke';
}
// The left page: a month calendar where days with a badge show it, and the trophy case below.
let calMonth=today().slice(0,7);
const chevronLeft='<svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg>';
function calendarHTML(all){
 const [y,m]=calMonth.split('-').map(Number),days=new Date(y,m,0).getDate(),lead=(new Date(y,m-1,1,12).getDay()+6)%7,byDay={},winDays=new Set(wins().map(w=>w.day)),now=today();
 for(const a of all)(byDay[a.day]=byDay[a.day]||[]).push(a);
 const cells=Array.from({length:lead},()=>'<span class="cal-cell"></span>');
 for(let d=1;d<=days;d++){const key=`${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`,list=byDay[key]||[],won=winDays.has(key);
  cells.push(`<button type="button" class="cal-cell${key===now?' today':''}${list.length?' has-badge':''}" data-cal="${key}"${list.length||won?'':' disabled'} aria-label="${d}. ${esc(MONTH_NAMES[m-1])}${list.length?': '+esc(list.map(a=>a.name).join(', ')):won?': en sejr':''}"><span class="cal-num">${d}</span>${list.length?`<span class="cal-badge">${badgeImg(list.at(-1))}</span>${list.length>1?`<span class="cal-more">+${list.length-1}</span>`:''}`:won?'<span class="cal-dot"></span>':''}</button>`)}
 return `<div class="card cal-card"><div class="cal-head"><button type="button" class="icon" data-cal-move="-1" aria-label="Forrige måned">${chevronLeft}</button><strong>${MONTH_NAMES[m-1]} ${y}</strong><button type="button" class="icon" data-cal-move="1" aria-label="Næste måned"${calMonth>=now.slice(0,7)?' disabled':''}>${chevron}</button></div><div class="cal-week">${['M','T','O','T','F','L','S'].map(d=>`<span>${d}</span>`).join('')}</div><div class="cal-grid">${cells.join('')}</div></div>`;
}
function trophyHTML(all){
 const tiles=[];
 for(const def of BADGES){
  if(def.id==='month'){const months=all.filter(a=>a.id.startsWith('month-'));for(const a of months.slice().reverse())tiles.push({b:a,earned:[a]});if(!months.some(a=>a.id==='month-'+today().slice(0,7)))tiles.push({b:monthBadge(today().slice(0,7)),earned:[]});continue}
  const earned=all.filter(a=>a.id===def.id);tiles.push({b:earned.at(-1)||def,earned});
 }
 tiles.sort((a,b)=>(b.earned.length?1:0)-(a.earned.length?1:0)||(b.earned.at(-1)?.day||'').localeCompare(a.earned.at(-1)?.day||''));
 return `<div class="award-grid">${tiles.map(t=>`<button type="button" class="award-tile${t.earned.length?'':' locked'}" data-award="${esc(t.b.id)}"><span class="medal">${badgeImg(t.b,!t.earned.length)}</span><strong>${esc(t.b.name)}</strong><small>${t.earned.length?(t.earned.length>1?'×'+t.earned.length:esc(shortDate(t.earned[0].day))):esc(awardProgress(t.b))}</small></button>`).join('')}</div>`;
}
function awardsHTML(){const all=awards();
 return `<section class="day-page awards-page" data-page="-1" aria-label="Badges"><div class="page-heading"><h1>Badges</h1><p>${all.length?all.length+' optjent':'De første er på vej'}</p></div>${calendarHTML(all)}<h2 class="cards-title">Dine badges</h2>${trophyHTML(all)}<p class="awards-note">Badges kan ikke mistes. De bygger på det, du har gjort, også når det var svært.</p></section>`}
function awardPanel(id){
 const earned=awards().filter(a=>a.id===id),b=earned.at(-1)||(id.startsWith('month-')?monthBadge(id.slice(6)):BADGES.find(x=>x.id===id));if(!b)return;
 panel(b.name,`<div class="award-detail${earned.length?'':' locked'}"><div class="award-spin"><div class="award-medal">${badgeImg(b,!earned.length)}</div></div><p class="award-desc">${esc(b.desc)}</p>${earned.length?`<div class="memory-group"><h3>${earned.length>1?'Optjent '+earned.length+' gange':'Optjent'}</h3>${earned.slice().reverse().map(a=>`<p class="concern">${esc(longDate(a.day))}${a.note?' · '+esc(a.note):''}</p>`).join('')}</div>`:`<p class="award-progress">${esc(awardProgress(b))}</p>`}</div>`,'award');
 if(earned.length)spinWhenReady(document.querySelector('.award-detail'),b);
}
function dayAwardsPanel(key){
 const list=awards().filter(a=>a.day===key),ws=wins().filter(w=>w.day===key);
 panel(longDate(key).replace(/^./,c=>c.toUpperCase()),`${list.length?`<div class="award-row">${list.map(a=>`<button type="button" class="award-tile" data-award="${esc(a.id)}"><span class="medal">${badgeImg(a)}</span><strong>${esc(a.name)}</strong>${a.note?`<small>${esc(a.note)}</small>`:''}</button>`).join('')}</div>`:''}${ws.length?`<div class="memory-group"><h3>Det klarede du</h3>${ws.map(w=>`<p class="concern">${esc(w.text)}</p>`).join('')}</div>`:''}`,'award');
 $('panel-body').querySelectorAll('[data-award]').forEach(b=>b.onclick=()=>awardPanel(b.dataset.award));
}
// A new badge gets its moment: it spins in, Apple Watch style. The first time, all earned so far are shown at once.
let awardsReady=false;
function celebrate(list,first=false){
 const b=list.at(-1),el=document.createElement('div');el.className='award-overlay';
 el.innerHTML=`<div class="award-pop" role="dialog" aria-modal="true" aria-label="${first?'Dine badges':'Nyt badge'}"><div class="award-spin"><div class="award-medal">${badgeImg(b)}</div></div><p class="award-kicker">${first?'Dine badges':'Nyt badge'}</p><h2>${esc(first&&list.length>1?list.length+' badges':b.name)}</h2><p class="award-desc">${esc(first?'Du har allerede optjent '+(list.length===1?'dit første':list.length)+'. De ligger i en kalender til venstre for overblikket.':b.desc+(b.note?' ('+b.note+')':''))}</p><button class="primary" type="button">${first?'Vis mig':'Fedt'}</button></div>`;
 document.body.appendChild(el);requestAnimationFrame(()=>el.classList.add('open'));spinWhenReady(el,b);
 const close=()=>{el.classList.remove('open');setTimeout(()=>el.remove(),260)};
 const next=()=>{close();if(first)selectPage(-1);else if(list.length>1)setTimeout(()=>celebrate(list.slice(0,-1)),320)}; // several new badges come one at a time
 el.querySelector('button').onclick=next;el.onclick=e=>{if(e.target===el)next()};el.querySelector('button').focus();
}
function checkAwards(){
 if(!awardsReady||document.querySelector('.award-overlay'))return;const all=awards();let seen;
 try{seen=JSON.parse(localStorage.getItem('awardsSeen')||'null');localStorage.setItem('awardsSeen',JSON.stringify(all.map(a=>a.key)))}catch{return} // no storage, no fanfare
 if(!seen){if(all.length)celebrate(all,true);return}
 const fresh=all.filter(a=>!seen.includes(a.key));if(fresh.length)celebrate(fresh);
}

// A trip shows on every day you are away, so the day pages tell the truth.
function awayHTML(key,page){return events().filter(e=>e.until&&e.date<key&&e.until>=key).map(e=>`<button class="card away-card" data-event="${esc(e.id)}" data-vt="${cssId(page+'a'+e.id)}"><small class="eyebrow">Du er væk</small><strong>${esc(e.title)}</strong><small>Hjem ${esc(shortDate(e.until))}${e.end?' kl. '+esc(e.end):''}</small></button>`).join('')}

// ---------- The coach card: one message, one next thing, at most one question ----------
// Missing facts are found by code, not guessed by the model.
let quietCoachDay='';
function cardQuestion(){
 const now=today();
 try{if(localStorage.getItem('coach-quiet-day')===now)return null}catch{}
 if(quietCoachDay===now)return null;
 const soon=events().filter(e=>!e.external&&!e.allDay&&e.date>=now&&e.date<=move(now,7)&&e.askLater!==now&&(e.date>now||!e.time||toMinutes(e.time)>nowMinutes()));
 const noTime=soon.find(e=>!e.time);if(noTime)return {kind:'time',e:noTime,text:`Hvornår starter ${eventPhrase(noTime)}?`};
 const noTrip=soon.find(e=>e.time&&e.travel==null&&!directionsHomeDefault(e)&&directionsClientPreferences().automatic===false&&(e.place||'').trim());if(noTrip)return {kind:'travel',e:noTrip,text:`Hvor lang tid tager turen til ${placeName(noTrip)}?`};
 const noStop=soon.find(e=>routeOf(e)&&!routeOf(e).from);if(noStop)return {kind:'stop',e:noStop,text:`Hvilket stoppested tager du hjem fra ved ${placeName(noStop)}?`};
 const done=events().filter(e=>!e.external&&!e.outcome&&e.date>=move(now,-3)&&(e.date<now||(e.date===now&&e.time&&nowMinutes()>(e.end||routeOf(e)?toMinutes(homeAt(e))+30:toMinutes(e.time)+180)))).at(-1);
 if(done)return {kind:'outcome',e:done,text:`Hvordan gik det: ${done.title}?`};
 const n=nudge();if(n?.question&&n.options?.length)return {kind:'ai',text:n.question,options:n.options};
 return null;
}
function questionHTML(q){
 if(!q)return '';
 const controls=q.kind==='time'?`<input type="time" class="chip-time" id="card-time" aria-label="Starttid"><button class="chip" data-q="save-time">OK</button><button class="chip ghost" data-q="later">Senere</button>`
  :q.kind==='travel'?`<select class="chip-select" id="card-travel" aria-label="Rejsetid"><option value="">Vælg</option>${[[15,'15 min'],[30,'30 min'],[45,'45 min'],[60,'1 time'],[75,'1 t 15 min'],[90,'1½ time'],[120,'2 timer'],[0,'Ingen tur'],['later','Ved ikke endnu']].map(([v,l])=>`<option value="${v}">${l}</option>`).join('')}</select>`
  :q.kind==='stop'?`<input class="chip-time chip-text" id="card-stop" placeholder="Fx Torvet" aria-label="Stoppested"><button class="chip" data-q="save-stop">OK</button><button class="chip ghost" data-q="later">Senere</button>`
  :q.kind==='outcome'?['Godt','Okay','Svært'].map(o=>`<button class="chip" data-q="outcome" data-value="${o}">${o}</button>`).join('')
  :q.options.map(o=>`<button class="chip" data-q="ai" data-value="${esc(o)}">${esc(o)}</button>`).join('');
 return `<div class="coach-ask ${q.kind==='travel'?'inline':''}"><p>${esc(q.text)}</p><div class="chips">${controls}${['outcome','ai'].includes(q.kind)?'<button class="chip ghost" data-coach-hush>Ikke flere spørgsmål i dag</button>':''}</div></div>`;
}
async function answerQuestion(q,action,value,control){
 control.disabled=true;
 try{
  if(action==='ai')return quickAnswer(q.text,value);
  if(action==='later'){await updateEvent({id:q.e.id,askLater:today()});return}
  if(action==='save-stop'){const v=$('card-stop').value.trim();if(!v){control.disabled=false;$('card-stop').focus();return}await saveRoute(placeName(q.e),{from:v});toast('Husket. Jeg finder afgangene derfra.');return}
  if(action==='save-time'){const t=$('card-time').value;if(!t){control.disabled=false;$('card-time').focus();return}await updateEvent({id:q.e.id,time:t});return}
  if(action==='travel'){if(value==='later'){await updateEvent({id:q.e.id,askLater:today()});return}await updateEvent({id:q.e.id,travel:Number(value)});await reload();toast(Number(value)?`Husket: turen til ${placeName(q.e)} tager ${value} min.`:'Husket.');return}
  if(action==='outcome'){await updateEvent({id:q.e.id,outcome:value});if(value==='Svært')chat(null,`Hvad var svært ved ${q.e.title}?`);else quickAnswer(q.text,value)}
 }catch(e){toast(e.message);control.disabled=false}
}
async function saveRoute(place,route){const r=await api('route','POST',{place,route:{...(placeOf({place,title:place})?.route||{}),...route}});await reload();Object.keys(transit).forEach(k=>delete transit[k]);return r.route}
async function updateEvent(data){const r=await api('event','POST',data);records=records.filter(x=>x.id!==r.event.id);records.push({id:r.event.id,kind:'event',day:r.event.date,payload:r.event});if(r.win){addWins([r.win]);toast('Det tæller. Gemt under Det klarede du.')}render();scheduleNudge();return r.event}

let coachReply='',coachReplyAt=0,coachThinking=false;
// Compare Copenhagen wall-clock values, including an appointment crossing midnight.
function coachClock(day,time){return Date.parse(day+'T'+time+':00Z')/60000}
function coachCurrentEvent(){
 const now=coachClock(today(),'00:00')+nowMinutes();
 return events().find(e=>{
  if(!e.time||e.allDay||e.until)return false;
  const start=coachClock(e.date,e.time),leave=e.leave?coachClock(e.date,e.leave):start;
  let end=e.end?coachClock(e.date,e.end):start+60;if(end<=start)end+=1440;
  return now>=Math.min(start,leave)&&now<end;
 });
}
function coachFocusItems(){
 if(coachCurrentEvent())return [];
 return [...taskItems(today()),...overdue(),...prepItems()].filter(i=>{
  const date=i.kind==='prep'?i.date:i.day,time=i.time||(i.kind==='prep'?(settings().evening||'20:00'):'00:00');
  return !i.done&&(date<today()||(date===today()&&toMinutes(time)<=nowMinutes()));
 });
}
function leaveLine(){const e=events().find(e=>e.date===today()&&e.leave&&toMinutes(e.leave)>=nowMinutes()&&e.time&&toMinutes(e.time)>nowMinutes()&&toMinutes(e.leave)-nowMinutes()<=180);if(!e)return '';const left=toMinutes(e.leave)-nowMinutes();return `<p class="coach-now" data-auto-legacy="${esc(e.id)}" data-event="${esc(e.id)}">${left>0?`Gå kl. ${esc(e.leave)} · om ${inTime(left)}`:`Tid til at gå · ${esc(e.title)}`}</p>`}
function homeLine(){for(const e of events().filter(wantTransit)){const w=wayHome(e),t=w?.trips?.[0];if(!t||!w.setOff)continue;const left=toMinutes(w.setOff)-nowMinutes();if(left>90||left<0)continue;return `<p class="coach-now" data-event="${esc(e.id)}">${left>0?`${verb(w.route.mode)} kl. ${esc(w.setOff)} · om ${inTime(left)}`:`${verb(w.route.mode)} nu`} · ${esc(t.lines[0])} ${esc(t.rt||t.dep)}</p>`}return ''}
// A cached message from before a calendar boundary must not announce that appointment again.
function coachMessageSince(){
 const minute=nowMinutes(),day=today(),wall=coachClock(day,'00:00')+minute;
 let elapsed=minute-(minute>=1020?1020:minute>=660?660:0);
 for(const e of events()){
  if(!e.time||e.allDay||e.until)continue;
  const start=coachClock(e.date,e.time);let end=e.end?coachClock(e.date,e.end):start+60;
  if(end<start)end+=1440;
  for(const boundary of [start,end])if(boundary<=wall)elapsed=Math.min(elapsed,wall-boundary);
 }
 const now=Date.now();return now-now%60000-elapsed*60000;
}
function coachUpcoming(){
 const minute=nowMinutes();
 return events().find(e=>e.date===today()&&!e.allDay&&e.time&&toMinutes(e.time)>minute&&toMinutes(e.leave||e.time)-minute<=60);
}
// Within the hour before leaving, the coach card is the trip itself: a countdown and the legs, the current one marked.
function coachJourneyHTML(event){
 const latest=typeof directionsLatest==='function'?directionsLatest(event.id):null;if(!latest)return '';
 const route=latest.route,now=Date.now(),dep=Date.parse(route.departure),arr=Date.parse(route.arrival),left=Math.round((dep-now)/60000);
 if(left>60||now>arr+5*60000)return '';
 const verb=directionsVerb(route),count=left>1?`${verb} om ${inTime(left)}`:left>=-1?`${verb} nu`:`På vej · fremme ${directionsTime(route.arrival)}`;
 return `<section class="coach coach-journey" data-vt="vcoach" data-coach-event="${esc(event.id)}"><p class="coach-label">${esc(event.title)} kl. ${esc(event.time)}</p><p class="coach-count">${esc(count)}</p>${left>=-1?`<p class="coach-journey-sub">Afgang ${esc(directionsTime(route.departure))} · fremme ${esc(directionsTime(route.arrival))}</p>`:''}${directionsJourneyHTML(route,now)}<button class="coach-event-link" data-event="${esc(event.id)}">Se aftalen <span aria-hidden="true">→</span></button></section>`;
}
function bindCoachCard(root){root.querySelectorAll('[data-event]').forEach(b=>b.onclick=()=>eventPanel(b.dataset.event));root.querySelectorAll('[data-coach-home]').forEach(b=>b.onclick=()=>directionsPanel(b.dataset.coachHome,'home'));root.querySelectorAll('[data-home-now]').forEach(b=>b.onclick=()=>directionsHomeNow(b.dataset.homeNow))}
// A route arrived or a minute passed: redraw only the coach card, so the page does not jump.
function coachJourneyRefresh(id){const card=document.querySelector('.coach[data-coach-event]');if(!card?.dataset||card.dataset.coachEvent!==id)return;const box=document.createElement('div');box.innerHTML=coachHTML();const next=box.firstElementChild;if(!next)return;card.replaceWith(next);bindCoachCard(next)}
function coachHTML(){
 const current=coachCurrentEvent(),event=current||coachUpcoming(),n=nudge();
 if(event){
  const before=coachClock(today(),'00:00')+nowMinutes()<coachClock(event.date,event.time);
  if(before){const journey=coachJourneyHTML(event);if(journey)return journey}
  const leave=event.leave&&event.date===today()&&toMinutes(event.leave)>nowMinutes();
  const text=before?`${event.title} starter kl. ${event.time}.${leave?' Planlagt afgang kl. '+event.leave+'.':''}`
   :event.end?`Kalenderen viser ${event.title} frem til kl. ${event.end}.`:`${event.title} stod til kl. ${event.time}. Der er ingen sluttid i kalenderen.`;
  const homeSoon=current&&!before&&event.end&&event.date===today()&&toMinutes(event.end)-nowMinutes()>=0&&toMinutes(event.end)-nowMinutes()<=15&&routeOf(event);
  const link=homeSoon?'data-coach-home':'data-event';
  const goHome=!before&&(event.location||event.place)&&typeof directionsOngoing==='function'&&directionsOngoing(event);
  return `<section class="coach" aria-live="polite" data-vt="vcoach" data-coach-event="${esc(event.id)}"><p class="coach-label">${before?'Det næste i kalenderen':'I kalenderen nu'}</p><p class="coach-message">${esc(text)}</p><div class="coach-links"><button class="coach-event-link" ${link}="${esc(event.id)}">${homeSoon?'Se hjemturen':'Se aftalen'} <span aria-hidden="true">→</span></button>${goHome?`<button class="coach-event-link coach-home-now" data-home-now="${esc(event.id)}">Jeg vil hjem</button>`:''}</div></section>`;
 }
 if(!status.aiReady)return '';
 if(!n?.message||n.phase||!n.created||n.created*1000<coachMessageSince())return '<section class="coach loading" data-vt="vcoach"><p class="coach-label">Din coach</p><p class="coach-message">Kigger på din dag…</p></section>';
 const candidates=coachFocusItems();
 const focus=n.focus&&candidates.find(i=>!i.done&&i.title.toLowerCase()===n.focus.toLowerCase());
 const travel=leaveLine()||homeLine();
 const ask=coachThinking?`<div class="coach-reply">${coachActivityHTML(overviewActivity)}</div>`:coachReply?`<p class="coach-reply">${esc(coachReply)}</p>`:focus||travel?'':questionHTML(cardQuestion());
 return `<section class="coach" aria-live="polite" data-vt="vcoach"><p class="coach-label">Din coach</p>${travel}<p class="coach-message">${esc(n.message)}</p>${focus?`<div class="coach-focus"><div><small>Først</small><strong>${esc(focus.title)}</strong></div><button data-toggle="${esc(focus.id)}" data-kind="${focus.kind}" data-ref="${esc(focus.kind==='prep'?focus.event.id:focus.day)}">Klaret</button></div>`:''}${ask}</section>`;
}

// ---------- Pages: an overview made of cards, then one page per day ----------
let showDone=false,currentPage=0;
function greeting(){const m=nowMinutes();return m<600?'Godmorgen':m<1020?'God dag':'God aften'}
// The rest of today in one calm line under the greeting: what is left, never what was missed.
function daySummary(now){
 const minute=nowMinutes(),evs=events().filter(e=>e.date===now&&(!e.time||e.allDay||toMinutes(e.time)>=minute)),todo=[...overdue(),...taskItems(now)].filter(t=>!t.done).length;
 const part=t=>toMinutes(t)>=17*60?'i aften':toMinutes(t)>=12*60?'i eftermiddag':'i formiddag';
 const ev=!evs.length?'':evs.length===1?`én aftale${evs[0].time&&!evs[0].allDay?' '+part(evs[0].time):' i dag'}`:`${evs.length} aftaler`;
 const todos=!todo?'':todo===1?'én ting at nå':`${todo} ting at nå`;
 return ev||todos?[ev,todos].filter(Boolean).join(' og ')+'.':'resten af dagen er din.';
}
function overviewHTML(){
 const now=today();
 return `<section class="day-page overview-page" data-page="0" aria-label="Overblik"><div class="page-heading hero"><p>${esc(longDate(now))}</p><h1>${greeting()},<span>${esc(daySummary(now))}</span></h1></div><button class="talk-pill" data-write-coach><span>Hvad fylder? Skriv til din coach</span><span class="talk-go" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg></span></button><div class="overview-grid"><div class="overview-primary">${coachHTML()}${staleHTML()}${todayHTML(now)}</div><aside class="overview-context">${tomorrowHTML()}${waitingHTML()}${comingHTML(now)}${winsHTML()}${budgetHTML()}</aside></div></section>`;
}
function dayHTML(key,i){
 const page=i+1,isToday=i===0,evs=events().filter(e=>e.date===key),preps=prepItems().filter(p=>p.date===key);
 const tasks=[...(isToday?overdue():[]),...taskItems(key)].sort((a,b)=>(a.late?0:1)-(b.late?0:1)||(a.time||'99').localeCompare(b.time||'99')),open=tasks.filter(t=>!t.done),done=tasks.filter(t=>t.done);
 return `<section class="day-page" data-page="${page}" aria-label="${esc(longDate(key))}"><div class="page-heading"><h1>${isToday?'I dag':i===1?'I morgen':weekday(key)}</h1><p>${esc(dateFrom(key).toLocaleDateString('da-DK',{weekday:i<2?'long':undefined,day:'numeric',month:'long'}))}</p></div>
 ${awayHTML(key,page)}<div class="day-grid"><div class="day-agenda">${evs.map(e=>eventCard(e,page)).join('')}${preps.map(p=>prepCard(p,page)).join('')}</div><div>
 <div class="card list-card" data-vt="${cssId(page+'todo')}"><div class="card-head"><h3>To-do</h3>${tasks.length?`<span>${done.length} af ${tasks.length}</span>`:''}</div>
 ${open.map(t=>itemRow(t,page)).join('')||(done.length?'':`<p class="empty-day">${evs.length||preps.length?'Ingen to-dos.':'Intet planlagt. Hold mikrofonen nede og fortæl.'}</p>`)}
 ${done.length?`<button class="done-toggle" data-done-toggle>${showDone?'Skjul':'Vis'} ${done.length} klaret</button>${showDone?done.map(t=>itemRow(t,page)).join(''):''}`:''}
 <button class="add-task" data-add="${key}">＋ Tilføj</button></div></div></div></section>`;
}
function render(){update(draw)}
function draw(){
 const pages=$('pages'),tops={};pages.querySelectorAll('.day-page').forEach(p=>tops[p.dataset.page]=p.scrollTop);
 pages.innerHTML=awardsHTML()+overviewHTML()+pageDays.map(dayHTML).join('');
 pages.querySelectorAll('.day-page').forEach(p=>p.scrollTop=tops[p.dataset.page]||0);
 const q=cardQuestion();
 bindViewLinks(pages);bindHome(pages);pages.querySelectorAll('[data-write-coach]').forEach(b=>b.onclick=()=>chat());
 pages.querySelectorAll('[data-add]').forEach(b=>b.onclick=()=>{selected=b.dataset.add;taskEditor()});
 pages.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>{selected=b.dataset.day;taskEditor(b.dataset.edit)});
 pages.querySelectorAll('[data-event]').forEach(b=>b.onclick=()=>eventPanel(b.dataset.event));
 pages.querySelectorAll('[data-coach-home]').forEach(b=>b.onclick=()=>directionsPanel(b.dataset.coachHome,'home'));pages.querySelectorAll('[data-home-now]').forEach(b=>b.onclick=()=>directionsHomeNow(b.dataset.homeNow));
 pages.querySelectorAll('[data-toggle]').forEach(b=>b.onclick=e=>{e.stopPropagation();toggleItem(b.dataset.kind,b.dataset.toggle,b.dataset.ref,b)});
 pages.querySelectorAll('[data-done-toggle]').forEach(b=>b.onclick=()=>{showDone=!showDone;render()});
 pages.querySelectorAll('[data-goto]').forEach(b=>b.onclick=()=>selectPage(Number(b.dataset.goto)));
 pages.querySelectorAll('[data-coach-hush]').forEach(b=>b.onclick=()=>{quietCoachDay=today();try{localStorage.setItem('coach-quiet-day',quietCoachDay)}catch{}render()});
 pages.querySelectorAll('[data-q]').forEach(b=>b.onclick=()=>answerQuestion(q,b.dataset.q,b.dataset.value,b));
 $('card-travel')?.addEventListener('change',e=>{if(e.target.value!=='')answerQuestion(q,'travel',e.target.value,e.target)});
 pages.querySelectorAll('[data-wins]').forEach(b=>b.onclick=()=>winsPanel());
 pages.querySelectorAll('[data-award]').forEach(b=>b.onclick=()=>awardPanel(b.dataset.award));
 pages.querySelectorAll('[data-cal]').forEach(b=>b.onclick=()=>dayAwardsPanel(b.dataset.cal));
 pages.querySelectorAll('[data-cal-move]').forEach(b=>b.onclick=()=>{const [y,m]=calMonth.split('-').map(Number),d=new Date(y,m-1+Number(b.dataset.calMove),1,12);calMonth=dayKey(d).slice(0,7);render()});
 pages.scrollLeft=(currentPage+1)*pages.clientWidth;renderDots();updateNavigation();if(awardsReady)setTimeout(checkAwards,500);
 events().filter(wantTransit).forEach(e=>loadTransit(e));directionsScheduleAuto();
}
// Ticking off reacts instantly; the save happens behind the animation and is undone if it fails.
async function toggleItem(kind,id,ref,button){
 if(button.disabled)return;button.disabled=true;
 const row=button.closest('.task,.prep-card,.coach-focus'),checked=button.getAttribute('aria-checked')!=='true';
 button.setAttribute('aria-checked',String(checked));row?.classList.toggle('done',checked);
 const before=structuredClone(records);let rec,payload;
 if(kind==='prep'){rec=records.find(r=>r.id===ref);if(!rec?.payload.prep)return;payload=structuredClone(rec.payload);payload.prep.done=!payload.prep.done}
 else{rec=records.find(r=>r.id==='day-'+ref)||{id:'day-'+ref,kind:'day',day:ref,payload:{tasks:[]}};payload=structuredClone(rec.payload);const t=payload.tasks.find(t=>t.id===id);if(!t)return;t.done=!t.done}
 records=[{...rec,payload},...records.filter(r=>r.id!==rec.id)];
 await wait(320);render();
 try{await api('state','POST',{id:rec.id,kind:rec.kind,day:rec.day,payload})}catch(e){records=before;render();toast(e.message);return}
 if(panelKind==='event'&&$('panel').open)eventPanel(panelEvent);scheduleNudge();
}
function renderDots(){$('page-dots').innerHTML=['Badges','Overblik',...pageDays.map((k,i)=>i===0?'I dag':i===1?'I morgen':weekday(k))].map((label,j)=>{const i=j-1;return `<button class="${i===currentPage?'active':''} ${i===0?'home':''} ${i===-1?'awards':''}" aria-label="${label}" aria-current="${i===currentPage?'page':'false'}" data-page="${i}"><span></span></button>`}).join('');$('page-dots').querySelectorAll('button').forEach(b=>b.onclick=()=>{flashDots();selectPage(Number(b.dataset.page))})}
function selectPage(i){if(activeView!=='days')showView('days');currentPage=Math.max(-1,Math.min(pageDays.length,i));selected=currentPage>0?pageDays[currentPage-1]:today();renderDots();updateNavigation();directionsScheduleAuto();$('pages').scrollTo({left:(currentPage+1)*$('pages').clientWidth,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})}
function selectDay(key){selectPage(key===today()?0:pageDays.indexOf(key)+1)}

// The coach message is cached server-side per day, time of day, plan and memory; this only asks when something may have changed.
let nudgeBusy=false,nudgeTimer=null,nudgeAt=0;
function scheduleNudge(){clearTimeout(nudgeTimer);nudgeTimer=setTimeout(loadNudge,4000)}
async function loadNudge(){if(!status.aiReady||nudgeBusy)return;nudgeBusy=true;nudgeAt=Date.now();try{const data=await api('nudge','POST',{});if(data.hash===nudge()?.hash)return;if(Date.now()-coachReplyAt>10*60000)coachReply='';records=records.filter(r=>r.id!=='nudge-'+today());records.push({id:'nudge-'+today(),kind:'nudge',day:today(),payload:data});render()}catch(e){console.warn(e)}finally{nudgeBusy=false}}
// Tapping an answer chip is a whole mini-conversation: reply, then plan and memory are updated in the background.
async function quickAnswer(question,answer){if(coachThinking)return;const c=newConversation();c.day=today();c.payload.title=question.slice(0,65);c.payload.messages=[{role:'assistant',content:question},{role:'user',content:answer}];const activity=startCoachActivity(c.id);overviewActivity=activity;coachThinking=true;render();
 try{await persistConversation(c,false);const r=await requestCoach(c,c.day,activity);c.payload.messages.push({role:'assistant',content:r.text});coachReply=r.text;coachReplyAt=Date.now();coachThinking=false;render();await persistConversation(c,true)}catch(e){coachThinking=false;render();toast(e.message)}finally{finishCoachActivity(activity);if(overviewActivity===activity)overviewActivity=null}}
// Recheck clock boundaries while the page stays open; old cached focus cannot bypass eligibility.
let coachClockKey='';
function coachClockState(){const items=coachFocusItems(),event=coachCurrentEvent(),minute=nowMinutes(),upcoming=coachUpcoming();
 return JSON.stringify([today(),upcoming?.id,event?.end&&minute>=toMinutes(event.end)-15,minute<660?'morgen':minute<1020?'eftermiddag':'aften',event?.id,event&&minute<toMinutes(event.time)?'rejse':'aftale',items.map(i=>i.id)])}
function refreshCoachClock(){
 if(!status.authenticated||document.hidden)return;
 const items=coachFocusItems(),key=coachClockState();
 if(!items.some(i=>i.title.toLowerCase()===(nudge()?.focus||'').toLowerCase()))document.querySelector('.coach-focus')?.remove();
 const el=document.querySelector('.coach-now');if(el)el.outerHTML=leaveLine()||homeLine()||'<span></span>';
 if(key!==coachClockKey){coachClockKey=key;render();loadNudge()}
 else{const card=document.querySelector('.coach[data-coach-event]');if(card?.dataset?.coachEvent)coachJourneyRefresh(card.dataset.coachEvent)}
}
setInterval(refreshCoachClock,30000);

function panel(title,html,kind=''){panelKind=kind;$('panel-title').textContent=title;$('panel-body').innerHTML=html;if(!$('panel').open){$('panel').showModal();$('panel').focus()}}
function closePanel(){const d=$('panel');if(!d.open||d.classList.contains('closing'))return;d.classList.add('closing');setTimeout(()=>{d.classList.remove('closing');d.close()},200)}

function taskEditor(id=null,text=''){const from=selected,t=id?day(from).tasks.find(t=>t.id===id):{title:text,time:'',note:''};if(!t)return;
 panel(id?'Ret opgaven':'Tilføj',`${id?'':'<div class="segmented" role="tablist"><button type="button" class="active" data-type="task">To-do</button><button type="button" data-type="event">Aftale</button></div>'}<form id="task-form"><label for="task-title" id="task-title-label">Hvad skal du gøre?</label><input id="task-title" maxlength="200" required value="${esc(t.title)}"><div class="field-grid two"><div id="date-field"><label for="task-date">Dato</label><input id="task-date" type="date" value="${esc(from)}"></div><div><label for="task-time" id="task-time-label">Tidspunkt</label><input id="task-time" type="time" value="${esc(t.time)}"></div></div><div id="waiting-field"><label for="task-waiting">Venter på (valgfrit)</label><input id="task-waiting" maxlength="120" placeholder="Fx svar fra udlejer" value="${esc(t.waitingFor||'')}"><p class="source-note">Så ligger den under Venter på i stedet for på en dag, og coachen minder dig ikke om den.</p></div><div id="place-field" hidden><label for="task-place">Sted</label><input id="task-place" maxlength="80" placeholder="Fx Værkstedet"><label for="task-concern">Det der er svært ved det (valgfrit)</label><input id="task-concern" maxlength="200" placeholder="Fx at nå toget"></div><div class="actions"><button class="primary">Gem</button>${id?'<button type="button" id="delete-task" class="text-button danger">Fjern</button>':''}</div></form>`);
 let type='task';$('panel-body').querySelectorAll('[data-type]').forEach(b=>b.onclick=()=>{type=b.dataset.type;$('panel-body').querySelectorAll('[data-type]').forEach(x=>x.classList.toggle('active',x===b));const ev=type==='event';$('waiting-field').hidden=ev;$('place-field').hidden=!ev;$('task-title-label').textContent=ev?'Hvad skal du?':'Hvad skal du gøre?';$('task-time-label').textContent=ev?'Starter kl.':'Tidspunkt';$('task-title').placeholder=ev?'Fx arbejde hos værkstedet':''});
 $('task-form').onsubmit=async e=>{e.preventDefault();const button=e.submitter;button.disabled=true;const title=$('task-title').value.trim();if(!title){button.disabled=false;return}
  if(type==='event'){button.textContent='Coachen planlægger…';try{await updateEvent({title,date:$('task-date').value,time:$('task-time').value,place:$('task-place').value.trim(),concerns:$('task-concern').value.trim()?[$('task-concern').value.trim()]:[]});closePanel();toast('Aftalen er lagt ind.')}catch(err){toast(err.message);button.disabled=false;button.textContent='Gem'}return}
  const target=$('task-date').value||from,waiting=$('task-waiting').value.trim(),task={...t,id:id||crypto.randomUUID(),title,time:$('task-time').value,note:t.note||''};
  if(waiting){task.waitingFor=waiting;task.waitingSince=t.waitingFor?t.waitingSince||today():today()}else{delete task.waitingFor;delete task.waitingSince}
  closePanel();
  try{
   if(target===from){const next=structuredClone(day(from));next.tasks=id?next.tasks.map(v=>v.id===id?task:v):[...next.tasks,task];await saveDay(next,from)}
   else{const to=structuredClone(day(target));to.tasks=[...to.tasks.filter(v=>v.id!==task.id),task];await save('day-'+target,'day',target,to);if(id){const old=structuredClone(day(from));old.tasks=old.tasks.filter(v=>v.id!==id);await save('day-'+from,'day',from,old)}render();if(!waiting)toast('Ligger nu '+shortDate(target)+'.')}
   if(waiting&&!t.waitingFor)toast('Ligger under Venter på.');scheduleNudge()
  }catch(err){toast(err.message)}};
 if(id)$('delete-task').onclick=async()=>{closePanel();try{await saveDay({...day(from),tasks:day(from).tasks.filter(t=>t.id!==id)},from)}catch(e){toast(e.message)}}}

// The event sheet: when, where, how to get there, and the one thing to do. Timings and settings sit behind "Detaljer".
let eventMoreOpen='';
function eventHeadHTML(e,when){const place=directionsPlaceParts(e.location||e.place);return `<p class="event-when">${esc(when)}</p>${place.name?`<p class="event-place">${esc(place.name)}${place.detail?`<small>${esc(place.detail)}</small>`:''}</p>`:''}`}
function eventBodyHTML(e){return `${e.prep?`<div class="memory-group"><h3>Aftenen før</h3>${itemRow({...e.prep,id:'prep-'+e.id,kind:'prep',event:e},'panel')}</div>`:''}${e.note?`<p class="event-note">${esc(e.note)}</p>`:''}${e.concerns?.length?`<div class="memory-group"><h3>Det der er svært</h3>${e.concerns.map(c=>`<p class="concern">${esc(c)}</p>`).join('')}</div>`:''}${e.outcome?`<div class="memory-group"><h3>Hvordan det gik</h3><p class="concern">${esc(e.outcome)}</p></div>`:''}`}
function eventMoreHTML(e,html){return `<details class="event-more" data-event-more="${esc(e.id)}" ${eventMoreOpen===e.id?'open':''}><summary>Detaljer</summary><div class="event-more-body">${html}</div></details>`}
function bindEventMore(root){root.querySelectorAll('[data-event-more]').forEach(d=>d.addEventListener('toggle',()=>{eventMoreOpen=d.open?d.dataset.eventMore:''}))}
function eventPanel(id,editing=false){const e=eventById(id);if(e?.external&&!editing)return externalEventPanel(id);if(!e)return;panelEvent=id;
 const when=dateFrom(e.date).toLocaleDateString('da-DK',{weekday:'long',day:'numeric',month:'long'})+(e.time?' · '+e.time+(e.end&&!e.until?'–'+e.end:''):'')+(e.until?' – '+longDate(e.until)+(e.end?' kl. '+e.end:''):'');
 if(editing){panel('Ret aftalen',`<form id="event-form"><label for="ev-title">Hvad</label><input id="ev-title" maxlength="120" required value="${esc(e.title)}"><div class="field-grid two"><div><label for="ev-date">Dato</label><input id="ev-date" type="date" required value="${esc(e.date)}"></div><div><label for="ev-time">Starter kl.</label><input id="ev-time" type="time" value="${esc(e.time)}"></div></div><div class="field-grid two"><div><label for="ev-place">Sted</label><input id="ev-place" maxlength="80" value="${esc(e.place)}"></div><div><label for="ev-travel">Rejsetid (min)</label><input id="ev-travel" type="number" min="0" max="600" inputmode="numeric" value="${e.travel??''}"></div></div><div class="field-grid two"><div><label for="ev-until">Sidste dag (rejse)</label><input id="ev-until" type="date" value="${esc(e.until||'')}"></div><div><label for="ev-end">Slutter kl.</label><input id="ev-end" type="time" value="${esc(e.end||'')}"></div></div><div class="field-grid two"><div><label for="ev-early">Vær der før start (min)</label><input id="ev-early" type="number" min="0" max="240" inputmode="numeric" placeholder="Fx 90 ved fly" value="${e.early||''}"></div></div><label for="ev-concerns">Det der er svært (én pr. linje)</label><textarea id="ev-concerns">${esc((e.concerns||[]).join('\n'))}</textarea><div class="actions"><button class="primary">Gem</button><button type="button" id="ev-cancel" class="text-button">Annullér</button><button type="button" id="ev-delete" class="text-button danger">Slet aftale</button></div></form>`,'event');
  $('ev-cancel').onclick=()=>eventPanel(id);
  $('ev-delete').onclick=async()=>{if(!confirm('Slet aftalen?'))return;try{await api('event','DELETE',{id});records=records.filter(r=>r.id!==id);closePanel();render();scheduleNudge()}catch(err){toast(err.message)}};
  $('event-form').onsubmit=async ev=>{ev.preventDefault();ev.submitter.disabled=true;try{const travel=$('ev-travel').value;await updateEvent({id,title:$('ev-title').value.trim(),date:$('ev-date').value,time:$('ev-time').value,place:$('ev-place').value.trim(),concerns:$('ev-concerns').value.split('\n').map(s=>s.trim()).filter(Boolean),until:$('ev-until').value,end:$('ev-end').value,early:Number($('ev-early').value||0),travel:travel===''?null:Number(travel)});await reload();eventPanel(id)}catch(err){toast(err.message);ev.submitter.disabled=false}};return}
 const route=e.until?null:routeOf(e),w=route?wayHome(e):null;
 const homeLive=e.date===today()&&w?.trips?.length;
 const home=e.until?'':route?`<div class="memory-group"><h3>Vej hjem · ca. ${esc(homeAt(e))}</h3><p class="route-line">${route.access?`${verb(route.mode)} ${route.access} min til `:''}${esc(route.from||'stoppested?')}${route.lines?` · ${esc(route.lines)}`:''} → ${esc(route.to)}${route.finish?` · ${esc(route.finish)}`:''}</p>${w?.trips?.length?`<div class="trips">${w.trips.map(t=>`<p>${tripLine(t)}${t.track?` · spor ${esc(t.track)}`:''}</p>`).join('')}</div>`:e.date===today()&&w&&!w.trips?.length?'<p class="muted">Ingen afgange fundet for det stoppested endnu.</p>':''}${w?.source==='køreplan'?`<p class="muted" style="margin-top:6px">Efter køreplanen, ikke live${w.trips?.[0]?.outdated?' · køreplanen er udløbet, tiderne kan have ændret sig':''}.</p>`:''}<div class="actions" style="margin-top:8px"><a class="text-button link" href="${mapsLink(route)}" target="_blank" rel="noopener">Se i Kort</a><button type="button" id="ev-route" class="text-button">Ret vej hjem</button></div></div>`:'';
 const timing=e.leave?`<p class="event-detail-line">Påmindelsen regner med afgang kl. ${esc(e.leave)}: ${esc(e.travel)} min rejse${e.early?` + ${esc(e.early)} min før start`:''} + 10 min luft. Den kommer 10 min før.</p>`:e.travel===0?'<p class="event-detail-line">Ingen rejse.</p>':e.time?'<p class="event-detail-line">Rejsetid ukendt. Coachen spørger i overblikket.</p>':'';
 const more=`${timing}${!homeLive?home:''}${e.series?`<p class="event-detail-line">Gentages hver ${esc(weekday(e.date))}.</p>`:''}<div class="actions"><button type="button" id="ev-edit" class="secondary">Ret aftalen</button><button type="button" id="ev-replan" class="text-button">Ny forberedelse</button>${!route&&!e.until?'<button type="button" id="ev-route" class="text-button">Tilføj vej hjem</button>':''}${e.series?'<button type="button" id="ev-stop" class="text-button danger">Stop gentagelse</button>':''}</div>${calendarIgnoreHTML(e)}`;
 panel(e.title,`${eventHeadHTML(e,when)}${directionsEntryHTML(e)}${eventBodyHTML(e)}${e.paused?.length?`<div class="memory-group"><h3>Sat på pause, mens du er væk</h3>${e.paused.map(p=>`<div class="paused-item"><span>${esc(p.title)}<small>${esc(shortDate(p.date))}${p.time?' kl. '+esc(p.time):''}</small></span><button type="button" class="chip" data-resume="${esc(p.series+'|'+p.date)}">Behold</button></div>`).join('')}</div>`:''}${homeLive?home:''}${eventMoreHTML(e,more)}`,'event');
 bindCalendarIgnore($('panel-body'));bindDirectionsEntry($('panel-body'));bindEventMore($('panel-body'));
 $('ev-stop')?.addEventListener('click',async()=>{if(!confirm('Stop den ugentlige gentagelse? Fremtidige gange fjernes.'))return;try{await api('series','DELETE',{id:e.series});await reload();closePanel()}catch(err){toast(err.message)}});
 $('panel-body').querySelectorAll('[data-toggle]').forEach(b=>b.onclick=()=>toggleItem('prep',b.dataset.toggle,id,b));
 $('ev-edit').onclick=()=>eventPanel(id,true);
 $('panel-body').querySelectorAll('[data-resume]').forEach(b=>b.onclick=async()=>{b.disabled=true;const [series,date]=b.dataset.resume.split('|');try{await api('trip-resume','POST',{id,series,date});await reload();eventPanel(id);toast('Den er tilbage i din plan.')}catch(err){toast(err.message);b.disabled=false}});
 $('ev-route')?.addEventListener('click',()=>routeEditor(e));
 if(e.date===today()&&route)loadTransit(e).then(()=>{if(panelKind==='event'&&panelEvent===id&&wayHome(e)!==w)eventPanel(id)});
 $('ev-replan').onclick=async()=>{const b=$('ev-replan');b.disabled=true;b.textContent='Coachen tænker…';try{await updateEvent({id,replan:true});eventPanel(id)}catch(err){toast(err.message);b.disabled=false}};
}

// ---------- Voice reply sheet: what you said, what the coach answers, and quick answers ----------
function sheet(state,{you='',reply='',options=[],retry=null,activity=null}={}){
 const el=$('sheet');clearTimeout(sheet.timer);
 if(state==='hide'){el.classList.remove('open');setTimeout(()=>{if(!el.classList.contains('open'))el.hidden=true},260);return}
 el.hidden=false;requestAnimationFrame(()=>el.classList.add('open'));
 el.querySelector('.sheet-you').textContent=you;el.querySelector('.sheet-you').hidden=!you;
 const r=el.querySelector('.sheet-reply');r.classList.toggle('thinking',state==='thinking'&&!activity);r.classList.toggle('error',state==='error');if(state==='thinking'&&activity)r.innerHTML=coachActivityHTML(activity);else r.textContent=state==='thinking'?(reply||'Coachen arbejder…'):reply;
 el.querySelector('.sheet-chips').innerHTML=retry?'<button class="chip" data-retry>Prøv igen</button>':options.map(o=>`<button class="chip" data-say="${esc(o)}">${esc(o)}</button>`).join('');
 if(retry)el.querySelector('[data-retry]').onclick=retry;
 el.querySelectorAll('[data-say]').forEach(b=>b.onclick=()=>saveSpokenNote(b.dataset.say,conversation?.day||today()).catch(e=>{sheet('hide');toast(e.message)}));
 if(state==='reply')sheet.timer=setTimeout(()=>sheet('hide'),45000);
}

function routeEditor(e){const r=routeOf(e)||{},place=placeName(e);
 panel('Vej hjem fra '+place,`<form id="route-form"><div class="field-grid two"><div><label for="rt-mode">Til stoppestedet</label><select id="rt-mode">${['cykel','gå','bil','andet'].map(m=>`<option value="${m}" ${(r.mode||'gå')===m?'selected':''}>${m==='andet'?'Andet':m[0].toUpperCase()+m.slice(1)}</option>`).join('')}</select></div><div><label for="rt-access">Minutter dertil</label><input id="rt-access" type="number" min="0" max="120" inputmode="numeric" value="${r.access||''}"></div></div><label for="rt-from">Stoppested/station ved ${esc(place)}</label><input id="rt-from" value="${esc(r.from||'')}" placeholder="Fx Nordby St."><label for="rt-lines">Linjer (valgfrit)</label><input id="rt-lines" value="${esc(r.lines||'')}" placeholder="Fx Regionaltog eller 164, F"><label for="rt-to">Står af ved</label><input id="rt-to" required value="${esc(r.to||'')}" placeholder="Fx Søby St."><div class="field-grid two"><div><label for="rt-home">Går typisk hjem</label><input id="rt-home" type="time" value="${esc(r.home||'15:30')}"></div><div><label for="rt-finish">Sidste stykke</label><input id="rt-finish" value="${esc(r.finish||'')}" placeholder="Fx cykel hjem"></div></div><div class="actions"><button class="primary">Gem</button><button type="button" id="rt-cancel" class="text-button">Annullér</button></div></form>`,'event');
 $('rt-cancel').onclick=()=>eventPanel(e.id);
 $('route-form').onsubmit=async ev=>{ev.preventDefault();ev.submitter.disabled=true;try{await saveRoute(place,{mode:$('rt-mode').value,access:Number($('rt-access').value)||0,from:$('rt-from').value.trim(),lines:$('rt-lines').value.trim(),to:$('rt-to').value.trim(),home:$('rt-home').value,finish:$('rt-finish').value.trim()});eventPanel(e.id)}catch(err){toast(err.message);ev.submitter.disabled=false}}}
function newConversation(){return {id:crypto.randomUUID(),kind:'conversation',day:selected,payload:{messages:[],title:'Samtale',created:new Date().toISOString(),completed:false}}}
function isQuickReminder(source){const user=source.payload.messages.filter(m=>m.role==='user');return user.length===1&&user[0].content.length<500&&/\b(husk|mind mig|påmind mig)\b/i.test(user[0].content)&&/\b(?:kl(?:okken)?\.?\s*\d{1,2}|\d{1,2}[:.]\d{2})\b/i.test(user[0].content)}
// One processing run at a time; the server skips conversations it has already read.
let processChain=Promise.resolve();
function processConversation(id){
 processChain=processChain.catch(()=>{}).then(async()=>{
  const r=await api('process','POST',{conversationId:id});
  const plan=r.tasks||r.events?.length?'Lagt i din plan: '+[...(r.events||[]),r.tasks?r.tasks+(r.tasks===1?' to-do':' to-dos'):''].filter(Boolean).join(', '):'';
  const added=r.shopping?.length||0;
  const shopping=added?`${added} ${added===1?'vare':'varer'} lagt på indkøbslisten.`:'';
  if(plan)await reload();
  if(r.wins?.length)addWins(r.wins);
  if(added&&activeView==='shopping')loadShoppingList();
  if(plan||r.wins?.length)render();
  if(plan||shopping||r.wins?.length)toast([r.wins?.length?'Det tæller. Gemt under Det klarede du.':'',plan,shopping].filter(Boolean).join(' · '));
  if(plan||r.wins?.length||r.memories)loadNudge();
  return r;
 }).catch(e=>{toast('Dine ord er gemt, men planen kunne ikke opdateres. '+e.message)});
 return processChain;
}
async function persistConversation(source=conversation,finalize=false){const current=structuredClone(source);current.payload.completed=finalize;if(finalize&&isQuickReminder(current))current.kind='note';await save(current.id,current.kind||'conversation',current.day,current.payload);if(!finalize)return;source.kind=current.kind;source.payload.completed=true;if(status.aiReady)await processConversation(current.id)}

function chat(existing=null,opener=''){conversation=existing?structuredClone(existing):newConversation();if(opener)conversation.payload.messages.push({role:'assistant',content:opener});drawChat()}
function drawChat(){const messages=conversation.payload.messages,last=messages.at(-1),waiting=!busy&&status.aiReady&&last?.role==='user';
 panel('Coach',`<div class="messages" id="messages">${messages.map(m=>`<div class="message ${m.role}">${esc(m.content)}</div>`).join('')||'<div class="message">Hvad skal du, og hvad fylder?</div>'}${busy?`<div class="message coach-working">${coachActivityHTML(chatActivity?.sourceId===conversation.id?chatActivity:null)}</div>`:''}${!busy&&last?.role==='assistant'&&last.options?.length?`<div class="chips">${last.options.map(o=>`<button class="chip" data-reply="${esc(o)}">${esc(o)}</button>`).join('')}</div>`:''}</div><form id="chat-form" class="chat-compose"><textarea id="chat-input" maxlength="12000" placeholder="Skriv her" aria-label="Din besked"></textarea><div class="actions"><button class="primary" ${busy?'disabled':''}>Send</button>${waiting?'<button type="button" id="retry-chat" class="secondary">Få svar</button>':''}<button type="button" id="done-chat" class="text-button">Færdig</button></div></form>`,'chat');
 $('messages').scrollTop=$('messages').scrollHeight;
 $('chat-form').onsubmit=async e=>{e.preventDefault();const text=$('chat-input').value.trim();if(!text||busy)return;await sendMessage(text)};
 $('chat-input').onkeydown=e=>{if(e.key==='Enter'&&(e.metaKey||e.ctrlKey))$('chat-form').requestSubmit()};
 $('messages').querySelectorAll('[data-reply]').forEach(b=>b.onclick=()=>sendMessage(b.dataset.reply));
 $('retry-chat')?.addEventListener('click',()=>answer());$('done-chat').onclick=()=>closePanel();
 if(!matchMedia('(pointer:coarse)').matches)$('chat-input').focus()}
async function sendMessage(text){if(busy)return;const last=conversation.payload.messages.at(-1);if(!(last?.role==='user'&&last.content===text))conversation.payload.messages.push({role:'user',content:text});conversation.payload.title=conversation.payload.messages.find(m=>m.role==='user')?.content.slice(0,65)||'Samtale';try{await persistConversation();drawChat();if(isQuickReminder(conversation)){closePanel()}else if(status.aiReady)await answer();else toast('Dine ord er gemt. Claude afventer API-nøglen.')}catch(e){drawChat();toast(e.message)}}
async function answer(){if(busy||!conversation?.payload.messages.length)return;const source=conversation,activity=startCoachActivity(source.id);chatActivity=activity;busy=true;drawChat();try{const r=await requestCoach(source,source.day,activity);paintCoachActivity(activity,{state:'working',label:'Gemmer svaret…'});source.payload.messages.push({role:'assistant',content:r.text,options:r.options||[]});await persistConversation(source);if(status.aiReady)processConversation(source.id)}catch(e){toast(e.message)}finally{finishCoachActivity(activity);if(chatActivity===activity)chatActivity=null;busy=false;if(panelKind==='chat'&&$('panel').open&&conversation===source)drawChat()}}
// Closing the chat finishes it, so nothing is left half-saved.
async function finishChat(){const source=conversation;if(!source||source.payload.completed||!source.payload.messages.some(m=>m.role==='user'))return;try{await persistConversation(source,true)}catch(e){toast(e.message)}}

function archive(){panel('Samtaler',`<input id="archive-search" type="search" placeholder="Søg i dine samtaler" aria-label="Søg"><div class="actions" style="margin-top:8px"><button id="archive-new" class="text-button">＋ Ny samtale</button></div><div id="archive-list"></div>`);function list(){const term=$('archive-search').value.toLowerCase();const rows=records.filter(r=>r.kind==='conversation'&&JSON.stringify(r.payload).toLowerCase().includes(term));$('archive-list').innerHTML=rows.map(r=>`<article class="archive-item"><button data-id="${r.id}"><h3>${esc(r.payload.title)}</h3><small>${esc(dateFrom(r.day).toLocaleDateString('da-DK',{day:'numeric',month:'short'}))} · ${r.payload.messages.length} beskeder</small><p>${esc(r.payload.messages.at(-1)?.content||'')}</p></button><button class="icon" data-delete="${r.id}" aria-label="Slet samtale">${trashIcon}</button></article>`).join('')||'<p class="muted" style="margin-top:20px">Ingen samtaler endnu.</p>';$('archive-list').querySelectorAll('[data-id]').forEach(b=>b.onclick=()=>chat(records.find(r=>r.id===b.dataset.id)));$('archive-list').querySelectorAll('[data-delete]').forEach(b=>b.onclick=async()=>{if(!confirm('Slet denne samtale permanent?'))return;try{await api('state','DELETE',{id:b.dataset.delete});records=records.filter(r=>r.id!==b.dataset.delete);list()}catch(e){toast(e.message)}})}$('archive-search').oninput=list;$('archive-new').onclick=()=>chat();list()}
// The portrait's headings on their own lines; models sometimes add "**" or "#" or a colon. Empty sections are left out.
function portraitHTML(text){const out=[];let head='';String(text||'').split(/\n+/).map(l=>l.replace(/^[#*\s]+|\*+$/g,'').trim()).filter(Boolean).forEach(l=>{const h=l.match(/^(Hvem|Det svære|Det der hjælper|Mål lige nu|Mønstre)\s*:?\s*(.*)$/);if(h){head=`<h4>${esc(h[1])}</h4>`;l=h[2];if(!l)return}out.push(head+`<p>${esc(l)}</p>`);head=''});return out.join('')}
// Built for the phone: the portrait folded to a few lines, everything else in rows you open,
// and a tap on a fact edits it in place (no small delete crosses next to the text).
async function memoryPanel(editing=null,adding=false){
 const again=$('panel').open&&panelKind==='memory',keep=again?$('panel').scrollTop:0;
 if(!again)panel('Det jeg ved om dig','<p class="muted">Henter…</p>','memory');
 let data;try{data=await api('memories')}catch(e){$('panel-body').innerHTML=`<p class="muted">${esc(e.message)}</p>`;return}
 const cats=data.categories,p=data.portrait,item=editing&&data.memories.find(m=>m.id===editing);
 const names=new Map();data.people.forEach(x=>[x.name,...(x.aliases||[])].forEach(n=>names.set(n.toLowerCase(),x.name.toLowerCase())));
 const owner=m=>m.subject?names.get(m.subject.toLowerCase())||'':'';
 const groups=Object.keys(cats).map(c=>[c,data.memories.filter(m=>m.category===c&&!owner(m)).sort((a,b)=>(a.date||'').localeCompare(b.date||''))]).filter(([,l])=>l.length);
 const when=t=>new Date(t*1000).toLocaleDateString('da-DK',{day:'numeric',month:'long'});
 const fact=m=>m.id===editing?`<form class="fact-edit" id="fact-edit"><textarea id="fact-text" maxlength="400" aria-label="Ret det">${esc(m.text)}</textarea><div class="actions"><button class="primary">Gem</button><button type="button" class="text-button" id="fact-cancel">Annullér</button><button type="button" class="text-button danger" id="fact-forget">Glem det</button></div></form>`:`<button type="button" class="fact" data-memory="${m.id}">${esc(m.text)}${m.date?`<small>${esc(dateFrom(m.date).toLocaleDateString('da-DK',{day:'numeric',month:'short',year:'numeric'}))}</small>`:''}</button>`;
 $('panel-body').innerHTML=`<p class="muted">Coachen har altid portrættet med og læser om en person, når personen bliver nævnt. En gang om ugen rydder den op. Tryk på noget for at rette det.</p>
 <section class="portrait${p?' clamped':''}" id="portrait">${p?`<div class="portrait-text">${portraitHTML(p.text)}</div><button type="button" class="portrait-more" id="portrait-more">Læs hele</button><small class="portrait-meta">Opdateret ${when(p.updated)}${p.source==='dig'?' af dig':''}</small>${p.changes?.length?`<ul class="portrait-changes">${p.changes.map(c=>`<li>${esc(c)}</li>`).join('')}</ul>`:''}`:'<p class="muted">Portrættet bliver skrevet første gang, coachen rydder op. Det sker af sig selv, eller du kan gøre det nu.</p>'}
 <div class="portrait-actions">${p?'<button type="button" class="chip" id="portrait-edit">Ret</button>':''}<button type="button" class="chip" id="portrait-refresh">${p?'Opdatér nu':'Skriv portrættet nu'}</button>${data.canUndo?'<button type="button" class="text-button" id="portrait-undo">Fortryd oprydning</button>':''}</div></section>
 ${data.people.length?`<h3 class="memory-heading">Personer</h3>${data.people.map(x=>{const key=x.name.toLowerCase(),facts=data.memories.filter(m=>owner(m)===key);return `<details class="memory-section"${item&&owner(item)===key?' open':''}><summary><span>${esc(x.name)}</span>${x.relation&&x.relation.toLowerCase()!==key?`<small>${esc(x.relation)}</small>`:''}</summary>${x.summary?`<p class="person-summary">${esc(x.summary)}</p>`:''}${facts.map(fact).join('')}</details>`}).join('')}`:''}
 ${groups.length?`<h3 class="memory-heading">Det jeg har lagt mærke til</h3>${groups.map(([c,list])=>`<details class="memory-section"${item&&!owner(item)&&item.category===c?' open':''}><summary><span>${esc(c==='person'&&data.people.length?'Andre personer':c==='profil'?'Om dig':cats[c])}</span><small>${list.length}</small></summary>${list.map(fact).join('')}</details>`).join('')}`:data.people.length?'':'<p class="muted" style="margin-top:20px">Intet endnu. Fortæl coachen om dig selv, dine mål og hvad der fylder. Så husker den det.</p>'}
 ${adding?`<form id="memory-form" class="memory-add"><textarea id="memory-text" maxlength="400" placeholder="Fx: Jeg vil gerne løbe 5 km inden jul" aria-label="Noget om dig"></textarea><div class="row"><select id="memory-category" aria-label="Kategori">${Object.entries(cats).map(([k,l])=>`<option value="${k}">${l}</option>`).join('')}</select><input id="memory-date" type="date" aria-label="Dato (valgfri)"></div><div class="actions" style="margin:0"><button class="primary">Tilføj</button><button type="button" id="memory-cancel" class="text-button">Annullér</button></div></form>`:'<button type="button" class="add-memory" id="memory-add">＋ Tilføj noget om dig</button>'}
 ${data.archived.length?`<details class="memory-archive"><summary>Arkiv (${data.archived.length})</summary><p class="muted">Det oprydningen har lagt væk. Coachen bruger det ikke, men intet er slettet.</p>${data.archived.map(m=>`<div class="memory-item"><span>${esc(m.text)}</span><button type="button" class="chip" data-restore="${m.id}">Gendan</button></div>`).join('')}</details>`:''}`;
 if(again)$('panel').scrollTop=keep;
 // A short portrait needs no "Læs hele".
 const text=document.querySelector('.portrait-text');if(text&&text.scrollHeight<=text.clientHeight+8){$('portrait').classList.remove('clamped')}
 $('portrait-more')?.addEventListener('click',()=>$('portrait').classList.remove('clamped'));
 $('portrait-edit')?.addEventListener('click',()=>{const box=$('portrait');box.classList.remove('clamped');box.innerHTML=`<form id="portrait-form"><textarea id="portrait-input" aria-label="Portræt">${esc(p.text)}</textarea><div class="actions" style="margin:10px 0 0"><button class="primary">Gem</button><button type="button" class="text-button" id="portrait-cancel">Annullér</button></div></form>`;$('portrait-input').focus();$('portrait-cancel').onclick=()=>memoryPanel();$('portrait-form').onsubmit=async e=>{e.preventDefault();e.submitter.disabled=true;try{await api('portrait','POST',{text:$('portrait-input').value});scheduleNudge();memoryPanel()}catch(err){toast(err.message);e.submitter.disabled=false}}});
 $('portrait-refresh').onclick=async e=>{const b=e.currentTarget;b.disabled=true;b.textContent='Samler… (op til et minut)';try{const r=await api('consolidate','POST',{force:true});toast(r.changes?.[0]||'Portrættet er opdateret.');scheduleNudge();memoryPanel()}catch(err){toast(err.message);b.disabled=false;b.textContent=p?'Opdatér nu':'Skriv portrættet nu'}};
 $('portrait-undo')?.addEventListener('click',async()=>{if(!confirm('Fortryd seneste oprydning? Minderne og portrættet bliver, som de var før.'))return;try{await api('memory-undo','POST',{});toast('Fortrudt.');scheduleNudge();memoryPanel()}catch(e){toast(e.message)}});
 $('memory-add')?.addEventListener('click',()=>memoryPanel(null,true).then(()=>{$('memory-form')?.scrollIntoView({block:'center'});$('memory-text')?.focus()}));
 $('memory-cancel')?.addEventListener('click',()=>memoryPanel());
 $('memory-form')?.addEventListener('submit',async e=>{e.preventDefault();const text=$('memory-text').value.trim();if(!text)return;e.submitter.disabled=true;try{await api('memories','POST',{id:'',text,category:$('memory-category').value,date:$('memory-date').value});scheduleNudge();memoryPanel()}catch(err){toast(err.message);e.submitter.disabled=false}});
 if(item){$('fact-edit').scrollIntoView({block:'center'});$('fact-text').focus();
  $('fact-cancel').onclick=()=>memoryPanel();
  $('fact-forget').onclick=async()=>{if(!confirm('Skal coachen glemme dette?'))return;try{await api('memories','DELETE',{id:item.id});scheduleNudge();memoryPanel()}catch(e){toast(e.message)}};
  $('fact-edit').onsubmit=async e=>{e.preventDefault();const text=$('fact-text').value.trim();if(!text)return;e.submitter.disabled=true;try{await api('memories','POST',{id:item.id,text,category:item.category,date:item.date,subject:item.subject||''});scheduleNudge();memoryPanel()}catch(err){toast(err.message);e.submitter.disabled=false}}}
 $('panel-body').querySelectorAll('[data-memory]').forEach(b=>b.onclick=()=>memoryPanel(b.dataset.memory));
 $('panel-body').querySelectorAll('[data-restore]').forEach(b=>b.onclick=async()=>{b.disabled=true;try{await api('memory-restore','POST',{id:b.dataset.restore});scheduleNudge();memoryPanel()}catch(e){toast(e.message);b.disabled=false}});
}

function settingsPanel(){const s=settings();panel('Indstillinger',`<form id="settings-form"><label class="checkbox-label"><input type="checkbox" id="notifications" ${s.notifications?'checked':''}>Send mig påmindelser</label><label class="checkbox-label"><input type="checkbox" id="task-reminders" ${s.taskReminders?'checked':''}>Ved to-dos og forberedelse med tidspunkt</label><label class="checkbox-label"><input type="checkbox" id="detailed-push" ${s.detailedPush?'checked':''}>Vis hvad påmindelsen handler om (ses på låseskærmen)</label><label class="checkbox-label"><input type="checkbox" id="midday-enabled" ${s.middayEnabled?'checked':''}>Midt på dagen, hvis noget er åbent</label><div class="field-grid">${[['morning','Morgen'],['midday','Middag'],['evening','Aften']].map(([k,l])=>`<div><label for="${k}">${l}</label><input id="${k}" type="time" required value="${esc(s[k])}"></div>`).join('')}</div><p class="muted" style="margin-top:14px">${status.pushReady?'På iPhone skal appen være føjet til hjemmeskærmen.':'Push afventer VAPID-nøgler (se README).'}</p><div class="actions"><button class="primary">Gem</button><button type="button" id="routines-settings" class="secondary">Faste rutiner</button><button type="button" id="directions-settings" class="secondary">Hjemmeadresse og rejser</button><button type="button" id="export" class="secondary">Hent mine data</button><button type="button" id="siri-settings" class="secondary">Siri-genvej</button><button type="button" id="copy-cron" class="text-button">Kopiér cron-URL</button><button type="button" id="logout" class="text-button">Log ud</button></div></form>`);$('settings-form').onsubmit=async e=>{e.preventDefault();const next={...s,detailedPush:$('detailed-push').checked,taskReminders:$('task-reminders').checked,notifications:$('notifications').checked,middayEnabled:$('midday-enabled').checked,morning:$('morning').value,midday:$('midday').value,evening:$('evening').value};try{if(next.notifications){if(!status.pushReady)throw new Error('Push mangler opsætning. Se README i projektmappen.');await subscribe()}else await unsubscribe();await save('settings','settings','',next);closePanel();render();toast('Gemt.')}catch(e){toast(e.message)}};$('siri-settings').onclick=siriSettingsPanel;$('routines-settings').onclick=routinesPanel;$('directions-settings').onclick=directionsSettingsPanel;$('copy-cron').onclick=async()=>{try{const r=await api('cron-url');if(!r.key)throw new Error('Cron-nøglen mangler opsætning.');const url=new URL('cron.php',location.href);url.searchParams.set('key',r.key);try{await navigator.clipboard.writeText(url.href);toast('Cron-URL kopieret. Kør den hvert minut.')}catch{panel('Din cron-URL',`<p class="muted">Kør denne URL hvert minut. Den indeholder en privat cron-nøgle.</p><input readonly aria-label="Cron-URL" value="${esc(url.href)}" onclick="this.select()">`)}}catch(e){toast(e.message)}};$('export').onclick=async()=>{let memories=[],archived=[],portrait=null;try{({memories,archived,portrait}=await api('memories'))}catch{}let shoppingItems;try{({items:shoppingItems}=await api('shopping'))}catch{toast('Indkøbslisten kunne ikke hentes til eksport.')}const blob=new Blob([JSON.stringify({records,memories,archived,portrait,shoppingItems},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='mine-data-'+today()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};$('logout').onclick=async()=>{try{await stopVoice();await api('logout','POST',{});location.reload()}catch(e){toast(e.message)}}}
async function subscribe(){if(!('serviceWorker' in navigator)||!('PushManager' in window))throw new Error('Denne browser understøtter ikke push her. På iPhone: tilføj appen til hjemmeskærmen via Safari.');const permission=await Notification.requestPermission();if(permission!=='granted')throw new Error('Notifikationer er ikke tilladt. Du kan ændre det i browserens indstillinger.');await navigator.serviceWorker.register('sw.js');const reg=await navigator.serviceWorker.ready;const raw=atob(status.vapidPublic.replace(/-/g,'+').replace(/_/g,'/'));const key=Uint8Array.from(raw,c=>c.charCodeAt(0));const sub=await reg.pushManager.getSubscription()||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});await api('subscribe','POST',sub.toJSON())}
async function unsubscribe(){if(!('serviceWorker' in navigator))return;const reg=await navigator.serviceWorker.getRegistration();const sub=await reg?.pushManager.getSubscription();if(sub){await api('unsubscribe','POST',{endpoint:sub.endpoint});await sub.unsubscribe()}}
// The mic floats over the content. Its hint only shows the first few times, or while it is busy.
function hintsLeft(){try{return Number(localStorage.getItem('micHints')??3)}catch{return 0}}
function micState(state,label){const mic=$('mic-button');mic.className='mic '+state;mic.setAttribute('aria-label',state==='recording'?'Slip for at sende':'Hold nede for at tale');const hint=$('voice-label');hint.textContent=state==='recording'?'Slip for at sende':label;const busy=state==='processing'||state==='recording',idle=!state&&hintsLeft()>0;hint.classList.toggle('show',busy||idle);clearTimeout(micState.t);if(idle)micState.t=setTimeout(()=>hint.classList.remove('show'),4000)}
// Waveform while holding. On iPhone/iPad it is animated without touching the mic: hooking an AudioContext onto the
// recording stream silences it in home-screen web apps. Elsewhere it follows the real voice level.
const isApple=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const meter={start(stream){const bars=[...document.querySelectorAll('#mic-button .wave i')],t0=Date.now();let read=()=>.35+.3*Math.abs(Math.sin(Date.now()/420)),level=0;
 if(!isApple)try{const Ctx=window.AudioContext||window.webkitAudioContext;this.ctx=new Ctx();const an=this.ctx.createAnalyser();an.fftSize=256;this.ctx.createMediaStreamSource(stream).connect(an);const data=new Uint8Array(an.fftSize);read=()=>{an.getByteTimeDomainData(data);let sum=0;for(const v of data){const x=(v-128)/128;sum+=x*x}return Math.min(1,Math.sqrt(sum/data.length)*5)}}catch(e){console.warn(e)}
 const tick=()=>{level=level*.6+read()*.4;bars.forEach((b,i)=>b.style.transform=`scaleY(${.18+level*(.45+.55*Math.abs(Math.sin(Date.now()/150+i*1.7)))})`);const s=Math.floor((Date.now()-t0)/1000);$('mic-time').textContent=`${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;this.raf=requestAnimationFrame(tick)};tick()},
 stop(){cancelAnimationFrame(this.raf);this.ctx?.close().catch(()=>{});this.ctx=null;$('mic-time').textContent=''}};
// The mic stays open for 90 seconds after use, so a quick follow-up does not trigger a new permission prompt.
let micStream=null,micRelease=null;
async function getMic(){clearTimeout(micRelease);if(micStream?.getAudioTracks().some(t=>t.readyState==='live'))return micStream;micStream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}});return micStream}
function releaseMic(after=90000){clearTimeout(micRelease);micRelease=setTimeout(()=>{micStream?.getTracks().forEach(t=>t.stop());micStream=null},after)}
document.addEventListener('visibilitychange',()=>{if(document.hidden&&!holdActive)releaseMic(0)});
async function siriSettingsPanel(){
 try{
  const {key}=await api('siri-settings','POST',{}),url=new URL('/listen.php',location.origin);url.searchParams.set('key',key);
  const endpoint=url.href;
  panel('Siri-genvej',`<p>Tal til den samme coach fra Siri. Beskeden og svaret gemmes i dine samtaler. Kører du genvejen igen inden for 15 minutter, fortsætter samtalen.</p><ol><li>Brug <strong>Dikter tekst</strong> i din genvej.</li><li>Brug den faste adresse nedenfor i <strong>Hent indhold af URL</strong>.</li><li>Åbn flere indstillinger i handlingen og vælg metode <strong>POST</strong>.</li><li>Vælg <strong>JSON</strong> som anmodningens indhold. Tilføj et tekstfelt med navnet <strong>message</strong>, og vælg variablen <strong>Dikteret tekst</strong> som værdi.</li><li>Tilføj <strong>Læs tekst op</strong> med indholdet fra URL-kaldet.</li></ol><p>Den dikterede tekst skal kun stå i feltet <strong>message</strong>. Adressen skal være den samme hver gang. Fjern et tidligere trin med URL-kodning.</p><label for="siri-url">Din private adresse</label><textarea id="siri-url" readonly rows="4" spellcheck="false"></textarea><p class="muted">Adressen indeholder din private Siri-nøgle. Behold den i din egen genvej. Kalender og hukommelse opdateres i baggrunden.</p><div class="actions"><button id="copy-siri-url" class="primary">Kopiér adresse</button></div>`);
  $('siri-url').value=endpoint;$('siri-url').onclick=()=>$('siri-url').select();
  $('copy-siri-url').onclick=async()=>{try{await navigator.clipboard.writeText(endpoint);toast('Siri-adressen er kopieret. Send Dikteret tekst i JSON-feltet message med POST.')}catch{$('siri-url').focus();$('siri-url').select();toast('Markér og kopiér adressen.')}};
 }catch(e){toast(e.message)}
}
function micError(e){const why={NotAllowedError:'Mikrofonen er ikke tilladt. På iPhone: Indstillinger → Apps → Safari → Mikrofon → Tillad.',NotFoundError:'Ingen mikrofon fundet.',NotReadableError:'Mikrofonen bruges af en anden app. Luk den og prøv igen.',AbortError:'Mikrofonen blev afbrudt. Prøv igen.'}[e?.name];return why||`Mikrofonen virkede ikke (${e?.name||'ukendt fejl'}). Prøv igen.`}
let holdActive=false,holdBusy=false,holdCancelled=false;
async function record(){
 if(holdBusy||!status.audioReady){if(!status.audioReady)toast('Tale er ikke tilsluttet.');return}holdBusy=true;holdActive=true;holdCancelled=false;const key=selected;let capture;
 try{micState('processing','Åbner mikrofonen…');capture=await getMic();stream=capture;
 if(!holdActive){releaseMic();holdBusy=false;micState('','Hold nede for at tale');return}
 const chunks=[];recorder=new MediaRecorder(capture);recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
 recorder.onstop=async()=>{clearTimeout(record.timer);meter.stop();releaseMic();try{if(holdCancelled)return;micState('processing','Finder dine ord…');sheet('thinking',{reply:'Finder dine ord…'});const blob=new Blob(chunks,{type:recorder.mimeType||chunks[0]?.type||'audio/mp4'});if(!blob.size){sheet('hide');toast('Optagelsen var tom. Hold knappen nede, mens du taler.');return}const form=new FormData();form.append('file',blob,blob.type.includes('mp4')||blob.type.includes('aac')?'voice.mp4':'voice.webm');const r=await api('transcribe','POST',form);if(r.text?.trim())await saveSpokenNote(r.text.trim(),key);else{sheet('hide');toast('Jeg hørte ingen ord. Prøv igen.')}}catch(e){sheet('hide');toast(e.message)}finally{holdBusy=false;recorder=null;micState('','Hold nede for at tale')}};
 recorder.start(1000);micState('recording','Jeg lytter · slip for at sende');meter.start(capture);try{localStorage.setItem('micHints',String(Math.max(0,hintsLeft()-1)))}catch{}record.timer=setTimeout(()=>releaseHold(),180000);
 }catch(e){meter.stop();releaseMic(0);micStream=null;holdBusy=false;holdActive=false;micState('','Hold nede for at tale');toast(micError(e))}
}
function releaseHold(cancel=false){holdActive=false;holdCancelled=cancel;if(recorder?.state==='recording')recorder.stop()}

let voiceBackup=null,voiceBackupChunks=[],voiceBackupFinished=null;
let voiceResponseTimer=null,voiceDisconnectTimer=null,voiceTurnIds=new Set();let voiceAutoFinish=false;let voiceStarting=false,voiceStopping=false,voiceSaveChain=Promise.resolve(),voiceSeen=new Set();
function queueVoiceSave(){if(!activeVoiceConversation)return;const snapshot=structuredClone(activeVoiceConversation);snapshot.payload.completed=false;snapshot.payload.messages=structuredClone(voiceMessages);snapshot.payload.title=voiceMessages.find(m=>m.role==='user')?.content.slice(0,65)||'Talesamtale';voiceSaveChain=voiceSaveChain.catch(()=>{}).then(async()=>{try{await persistConversation(snapshot);if(peer)micState('recording','Samtale i gang · tryk for at afslutte');return true}catch(e){toast('Dine ord kunne ikke gemmes. '+e.message);return false}});return voiceSaveChain}
function handleVoiceEvent(data){
 const calls=data.type==='response.done'?(data.response?.output||[]):data.type==='response.output_item.done'?[data.item]:data.type==='response.function_call_arguments.done'?[data]:[];
 if(calls.some(item=>item?.name==='finish_input')&&!voiceStopping){voiceAutoFinish=true;stopVoice().catch(e=>{voiceStopping=false;micState('','Fortæl, hvad der fylder');toast(e.message)});}

 if(data.type==='error'){toast(data.error?.message||'Talesamtalen fik en fejl. Afslut og prøv igen.');micState('recording','Fejl i samtalen · tryk for at afslutte');return}
 if(data.type==='input_audio_buffer.committed'&&!voiceStopping&&channel?.readyState==='open'&&!voiceTurnIds.has(data.item_id)){voiceTurnIds.add(data.item_id);channel.send(JSON.stringify({type:'response.create',response:{output_modalities:['audio']}}));micState('processing','Assistenten tænker…');clearTimeout(voiceResponseTimer);voiceResponseTimer=setTimeout(()=>{if(peer&&!voiceStopping){micState('recording','Svaret udeblev · tryk for at afslutte');toast('Assistenten svarede ikke. Dine ord er bevaret. Prøv igen.')}},15000)}
 if(data.type==='input_audio_buffer.speech_stopped')micState('processing','Jeg har hørt dig · finder et svar…');
 if(data.type==='output_audio_buffer.started'){clearTimeout(voiceResponseTimer);micState('recording','Assistenten taler…')}
 if(data.type==='output_audio_buffer.stopped')micState('recording','Jeg lytter · svar med stemmen');
 if(data.type==='input_audio_buffer.speech_started')micState('recording','Jeg lytter · tryk for at afslutte');
 if(data.type==='response.created'){clearTimeout(voiceResponseTimer)}
 if(data.type==='response.created')micState('processing','Assistenten tænker…');
 if(['response.output_audio.delta','response.audio.delta'].includes(data.type))micState('recording','Assistenten svarer · du kan tale');
 if(data.type==='response.done'){if(data.response?.status==='failed'){toast(data.response.status_details?.error?.message||'Assistentens talesvar fejlede. Prøv igen.');micState('recording','Talesvaret fejlede · tryk for at afslutte')}else if(!voiceStopping)micState('recording','Jeg lytter · svar med stemmen');}
 const role=data.type==='conversation.item.input_audio_transcription.completed'?'user':['response.output_audio_transcript.done','response.audio_transcript.done'].includes(data.type)?'assistant':null;
 if(role&&data.transcript){const id=data.item_id||data.response_id||data.event_id;if(id&&voiceSeen.has(role+id))return;if(id)voiceSeen.add(role+id);voiceMessages.push({role,content:data.transcript});queueVoiceSave();}
 if(data.type==='conversation.item.input_audio_transcription.failed'){toast('Dine ord kunne ikke transskriberes. Prøv at sige dem igen.');micState('recording','Jeg lytter · prøv igen');}
}
function unlockVoiceAudio(){
 document.getElementById('voice-audio')?.remove();const audio=document.createElement('audio');audio.id='voice-audio';audio.autoplay=true;audio.setAttribute('playsinline','');document.body.appendChild(audio);
 const bytes=new Uint8Array(44+4800),v=new DataView(bytes.buffer),write=(at,text)=>[...text].forEach((c,i)=>bytes[at+i]=c.charCodeAt(0));write(0,'RIFF');v.setUint32(4,bytes.length-8,true);write(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,24000,true);v.setUint32(28,48000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);write(36,'data');v.setUint32(40,4800,true);
 const url=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));audio.src=url;audio.play().catch(()=>{}).finally(()=>URL.revokeObjectURL(url));return audio;
}
async function startVoice(existing=null){
 if(voiceStarting||voiceStopping)return;if(peer){await stopVoice();return}if(!status.audioReady){toast('Talesamtale er ikke tilsluttet.');return}
 voiceTurnIds=new Set();voiceAutoFinish=false;voiceStarting=true;const audio=unlockVoiceAudio();micState('processing','Starter samtalen…');const key=selected;
 try{stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});const token=await api('voice','POST',{day:existing?.day||key});peer=new RTCPeerConnection();const pc=peer;pc.ontrack=e=>{audio.removeAttribute('src');audio.srcObject=e.streams[0]||new MediaStream([e.track]);audio.play().catch(()=>{toast('Tryk på taleknappen for at høre assistenten.');audio.dataset.needsPlay='true'})};stream.getTracks().forEach(t=>pc.addTrack(t,stream));voiceMessages=[];voiceSeen=new Set();voiceBackupChunks=[];voiceBackup=null;if(typeof MediaRecorder!=='undefined'){voiceBackup=new MediaRecorder(stream);voiceBackup.ondataavailable=e=>{if(e.data.size)voiceBackupChunks.push(e.data)};voiceBackupFinished=new Promise(resolve=>voiceBackup.onstop=resolve);voiceBackup.start(1000)}activeVoiceConversation=existing?structuredClone(existing):newConversation();activeVoiceConversation.day=existing?.day||key;voiceMessages=existing?structuredClone(existing.payload.messages):[];channel=pc.createDataChannel('oai-events');channel.onmessage=e=>{try{handleVoiceEvent(JSON.parse(e.data))}catch(error){toast('Et svar kunne ikke læses. Afslut og prøv igen.')}};channel.onopen=()=>{if(existing){for(const m of existing.payload.messages){channel.send(JSON.stringify({type:'conversation.item.create',item:{type:'message',role:m.role,content:[{type:m.role==='user'?'input_text':'text',text:m.content}]}}))}}micState('recording','Jeg lytter · tryk for at afslutte');voiceStarting=false};channel.onclose=()=>{if(peer===pc&&!voiceStopping)stopVoice()};const offer=await pc.createOffer();await pc.setLocalDescription(offer);const r=await fetch('https://api.openai.com/v1/realtime/calls',{method:'POST',headers:{Authorization:'Bearer '+token.value,'Content-Type':'application/sdp'},body:offer.sdp,signal:AbortSignal.timeout(30000)});if(!r.ok)throw new Error('Talesamtalen kunne ikke starte. Prøv igen.');await pc.setRemoteDescription({type:'answer',sdp:await r.text()});pc.onconnectionstatechange=()=>{if(peer!==pc)return;if(pc.connectionState==='connected'){clearTimeout(voiceDisconnectTimer);return}if(pc.connectionState==='disconnected'){clearTimeout(voiceDisconnectTimer);micState('processing','Genopretter forbindelsen…');voiceDisconnectTimer=setTimeout(()=>{if(peer===pc&&pc.connectionState==='disconnected'){toast('Taleforbindelsen blev afbrudt. Dine ord bliver gemt.');stopVoice()}},8000)}if(pc.connectionState==='failed'){toast('Taleforbindelsen fejlede. Dine ord bliver gemt.');stopVoice()}};
 }catch(e){toast(e.message||'Mikrofonen kunne ikke åbnes.');voiceStarting=false;await stopVoice()}
 finally{setTimeout(()=>{if(voiceStarting){voiceStarting=false;toast('Forbindelsen tog for lang tid. Prøv igen.');stopVoice()}},15000)}
}
async function stopVoice(){
 if(voiceStopping)return;clearTimeout(voiceResponseTimer);clearTimeout(voiceDisconnectTimer);voiceStopping=true;voiceStarting=false;micState('processing','Gemmer samtalen…');if(voiceBackup?.state==='recording'){voiceBackup.stop();await voiceBackupFinished}stream?.getTracks().forEach(t=>t.stop());
 await new Promise(r=>setTimeout(r,700));channel?.close();peer?.close();peer=null;channel=null;
 if(activeVoiceConversation&&!voiceMessages.some(m=>m.role==='user')&&voiceBackupChunks.length){
 try{micState('processing','Finder dine ord…');const blob=new Blob(voiceBackupChunks,{type:voiceBackup.mimeType});const form=new FormData();form.append('file',blob,blob.type.includes('mp4')?'voice.mp4':'voice.webm');const result=await api('transcribe','POST',form);if(result.text?.trim())voiceMessages.unshift({role:'user',content:result.text.trim()});else panel('Jeg fik ikke dine ord med','<p>Optagelsen gav ingen tydelige ord. Prøv igen, eller skriv din besked i samtaleoversigten.</p>')}catch(e){panel('Optagelsen kunne ikke behandles',`<p>${esc(e.message)}</p><p>Prøv igen, eller skriv din besked i samtaleoversigten.</p>`)}
 }
 if(voiceMessages.length&&activeVoiceConversation){await voiceSaveChain.catch(()=>{});activeVoiceConversation.payload.messages=structuredClone(voiceMessages);let saved=false;try{await persistConversation(activeVoiceConversation,true);saved=true}catch(e){toast(e.message)}conversation=structuredClone(activeVoiceConversation);conversation.payload.messages=structuredClone(voiceMessages);conversation.payload.title=voiceMessages.find(m=>m.role==='user')?.content.slice(0,65)||'Talesamtale';render();if(saved)toast(conversation.kind==='note'?'Påmindelsen er gemt i din dag.':'Samtalen er afsluttet og din dag er opdateret.');else{toast('Dine ord er bevaret i denne fane. Prøv at gemme igen fra samtaleoversigten.');}}
 else if(activeVoiceConversation)toast('Ingen ord blev transskriberet. Prøv igen, eller skriv din besked i samtaleoversigten.');
 voiceMessages=[];voiceBackup=null;voiceBackupChunks=[];activeVoiceConversation=null;voiceStopping=false;micState('','Fortæl, hvad der fylder');
}

let loginBusy=false;
function paintPin(){const length=status.pinLength||0,value=$('password').value;document.querySelectorAll('#pin-dots span').forEach((dot,i)=>dot.classList.toggle('filled',i<value.length));$('pin-dots').setAttribute('aria-label',`${value.length} af ${length} cifre indtastet`)}
function setupPin(){const enabled=!!status.pinLength;$('login-form').classList.toggle('pin-login',enabled);$('pin-controls').hidden=!enabled;$('password-label').hidden=enabled;$('login-submit').hidden=enabled;$('password').classList.toggle('pin-input',enabled);$('password').inputMode=enabled?'numeric':'text';$('password').tabIndex=enabled?-1:0;$('password').maxLength=enabled?status.pinLength:200;if(enabled){$('pin-dots').innerHTML='<span></span>'.repeat(status.pinLength);paintPin()}}
async function submitLogin(){if(loginBusy)return;loginBusy=true;document.querySelectorAll('#login-form button').forEach(b=>b.disabled=true);$('login-message').textContent='Åbner…';try{await api('login','POST',{password:$('password').value});$('password').value='';$('login-message').textContent='';await init()}catch(error){$('login-message').textContent=error.message;$('password').value='';paintPin();$('pin-dots').classList.add('pin-error');setTimeout(()=>$('pin-dots').classList.remove('pin-error'),400);if(!status.pinLength)$('password').focus()}finally{loginBusy=false;document.querySelectorAll('#login-form button').forEach(b=>b.disabled=false)}}
$('login-form').onsubmit=e=>{e.preventDefault();submitLogin()};
$('password').addEventListener('input',()=>{if(!status.pinLength)return;$('password').value=$('password').value.replace(/\D/g,'').slice(0,status.pinLength);paintPin();if($('password').value.length===status.pinLength)submitLogin()});
document.querySelectorAll('[data-pin]').forEach(b=>b.onclick=()=>{if(loginBusy)return;const input=$('password');if(b.dataset.pin==='delete')input.value=input.value.slice(0,-1);else if(input.value.length<status.pinLength)input.value+=b.dataset.pin;paintPin();if(input.value.length===status.pinLength)submitLogin()});
document.addEventListener('keydown',event=>{if($('login').hidden||!status.pinLength||loginBusy||event.target===$('password')||event.ctrlKey||event.metaKey||event.altKey)return;const key=event.key==='Backspace'?'delete':event.key;if(!/^(\d|delete)$/.test(key))return;event.preventDefault();document.querySelector(`[data-pin="${key}"]`)?.click()});

$('close-panel').onclick=()=>closePanel();$('archive-button').onclick=archive;$('settings-button').onclick=settingsPanel;const mic=$('mic-button');mic.onclick=e=>e.preventDefault();mic.oncontextmenu=e=>e.preventDefault();
mic.onpointerdown=e=>{if(e.button!==0||holdBusy)return;e.preventDefault();mic.setPointerCapture(e.pointerId);record()};
mic.onpointerup=()=>releaseHold();mic.onpointercancel=()=>releaseHold(true);mic.onlostpointercapture=()=>{if(holdActive)releaseHold(true)};
mic.onkeydown=e=>{if([' ','Enter'].includes(e.key)&&!e.repeat){e.preventDefault();record()}};mic.onkeyup=e=>{if([' ','Enter'].includes(e.key)){e.preventDefault();releaseHold()}};
window.addEventListener('blur',()=>{if(holdActive)releaseHold(true)});


async function hydrate(){if(!status.aiReady)return;const since=Date.now()/1000-3*86400;for(const r of records.filter(r=>['conversation','note'].includes(r.kind)&&r.updated>since&&r.payload.completed!==false&&r.payload.messages.some(m=>m.role==='user')))await processConversation(r.id)}

// Voice messages within 15 minutes continue the same conversation, so the coach remembers what you just said.
function activeConversation(key){const fresh=c=>c&&c.kind!=='note'&&c.day===key&&(c.payload.completed===false||Date.now()-(c.touched||0)<15*60000);if(fresh(conversation))return conversation;const r=records.filter(r=>r.kind==='conversation'&&r.day===key&&r.updated>Date.now()/1000-15*60).sort((a,b)=>b.updated-a.updated)[0];return r?structuredClone(r):null}
async function saveSpokenNote(text,key){
 const source=activeConversation(key)||newConversation();source.day=key;source.payload.completed=false;source.touched=Date.now();
 // Saying the same again after a failed answer continues that turn instead of saving the words twice.
 const last=source.payload.messages.at(-1);if(!(last?.role==='user'&&last.content===text))source.payload.messages.push({role:'user',content:text});
 source.payload.title=source.payload.messages.find(m=>m.role==='user').content.slice(0,65);conversation=source;
 sheet('thinking',{you:text,reply:'Gemmer din besked…'});await persistConversation(source,false);await replySpoken(source,text,key);
}
async function replySpoken(source,text,key){
 const activity=startCoachActivity(source.id);sheet('thinking',{you:text,activity});
 let r;try{r=await requestCoach(source,key,activity)}
 catch(e){sheet('error',{you:text,reply:e.message||'Jeg fik ikke svaret. Dine ord er gemt.',retry:()=>{replySpoken(source,text,key).catch(err=>{sheet('hide');toast(err.message)})}});return}finally{finishCoachActivity(activity)}
 source.payload.messages.push({role:'assistant',content:r.text,options:r.options||[]});source.touched=Date.now();
 coachReply=r.text;coachReplyAt=Date.now();render(); // the answer stays on the coach card after the sheet closes
 sheet('reply',{you:text,reply:r.text,options:r.options||[]});
 if(r.complete){if(holdBusy)micState('processing','Opdaterer din plan…');await persistConversation(source,true)}else{await persistConversation(source,false);processConversation(source.id)}
}

$('memory-button').onclick=()=>memoryPanel();document.querySelector('.sheet-close').onclick=()=>sheet('hide');
$('panel').addEventListener('close',()=>{if(panelKind==='chat')finishChat();panelKind='';panelEvent='';directionsScheduleAuto()});

function flashDots(ms=1400){const d=$('page-dots');d.classList.add('show');clearTimeout(flashDots.t);flashDots.t=setTimeout(()=>d.classList.remove('show'),ms)}
$('brand').onclick=e=>{e.preventDefault();selectPage(0)};
let scrollTimer;$('pages').addEventListener('scroll',()=>{flashDots();clearTimeout(scrollTimer);scrollTimer=setTimeout(()=>{const i=Math.max(-1,Math.min(pageDays.length,Math.round($('pages').scrollLeft/$('pages').clientWidth)-1));if(i!==currentPage){currentPage=i;selected=i>0?pageDays[i-1]:today();renderDots();directionsScheduleAuto()}},120)},{passive:true});
window.addEventListener('resize',()=>{$('pages').scrollLeft=(currentPage+1)*$('pages').clientWidth});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&status.authenticated&&Date.now()-nudgeAt>10*60*1000)reload().then(loadNudge).catch(()=>{})});
function openReminder(data){
 const current=!data.expiresAt||Date.now()<Number(data.expiresAt)*1000;
 if(current&&data.eventId&&eventById(data.eventId)){
  if(data.period==='home')return directionsPanel(data.eventId,'home');
  return eventPanel(data.eventId);
 }
 selectPage(current&&data.period!=='overview'?1:0);
}
function receiveReminder(event){if(event.data?.type==='checkin')openReminder(event.data)}
async function init(){try{status=await api('status');$('login').hidden=status.authenticated;$('app').hidden=!status.authenticated;setupPin();if(!status.configured)$('login-message').textContent='Appen mangler en adgangskode. Se README og sæt APP_PASSWORD i .env.';if(!status.authenticated)return;await reload();setupNavigation();loadConnections();clearInterval(init.connectionTimer);init.connectionTimer=setInterval(()=>{if(!document.hidden)loadConnections()},5*60000);
 if('serviceWorker'in navigator){navigator.serviceWorker.register('sw.js').catch(()=>{});navigator.serviceWorker.removeEventListener('message',receiveReminder);navigator.serviceWorker.addEventListener('message',receiveReminder)}
 const url=new URL(location.href);
 if(url.searchParams.has('checkin')){
  openReminder({period:url.searchParams.get('checkin'),eventId:url.searchParams.get('event'),expiresAt:url.searchParams.get('expires')});
  for(const key of ['checkin','event','expires'])url.searchParams.delete(key);
  history.replaceState(history.state,'',url);
 }
 flashDots(2200);micState('','Hold nede for at tale');loadNudge();await hydrate();
 // Startup already asked for the coach; the 30-second clock should only ask again when a boundary is crossed.
 coachClockKey=coachClockState();
 // Catch up on older conversations that have not been read into memory yet.
 if(status.aiReady)api('memorize','POST',{}).then(r=>{if(r.changes)loadNudge()}).catch(e=>console.warn(e));
 // Weekly housekeeping (the server decides whether it is due).
 if(status.aiReady)api('tidy','POST',{}).then(r=>{if(!r.skipped)reload().then(loadNudge)}).catch(e=>console.warn(e))
  // Then memory: portrait and person cards, weekly (the server decides). After tidy, so it sees the cleaned calendar.
  .finally(()=>api('consolidate','POST',{}).then(r=>{if(!r.skipped)scheduleNudge()}).catch(e=>console.warn(e)));
}catch(e){toast(e.message);$('login-message').textContent=e.message}}
init();

document.addEventListener('visibilitychange',()=>{if(!document.hidden)directionsScheduleAuto()});
