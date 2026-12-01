'use strict';
// The overview around the coach card: the rest of today in order, tomorrow at a glance in the evening,
// one question about a to-do that hangs, and the weekly home routines. All of it is worked out from the plan, not by the model.
const ROUTINES=[['shop','Køb ind',6],['wash','Vask tøj',7],['clean','Gør rent',3]];
const ROUTINE_GRACE=2,STALE_AFTER=3,BUSY_EVENTS=3,EVENING_FROM=17*60,BUDGET_WARNING=.8;
const WEEKDAY_NAMES=['mandag','tirsdag','onsdag','torsdag','fredag','lørdag','søndag'];
function routineSettings(){const saved=settings().routines||{};return Object.fromEntries(ROUTINES.map(([id,,weekday])=>[id,{on:saved[id]?.on!==false,weekday:Number(saved[id]?.weekday)||weekday}]))}
// A weekly routine is a rhythm, not a debt: undone, it stays two more days and then waits for next week.
function routineExpired(task){return !!task.routine&&!task.done&&task.day<move(today(),-ROUTINE_GRACE)}
function staleTask(){return overdue().filter(t=>!t.routine&&t.day<=move(today(),-STALE_AFTER)).sort((a,b)=>a.day.localeCompare(b.day))[0]}
function staleHTML(){const t=staleTask();if(!t)return '';return `<div class="card stale-card"><small class="eyebrow">Har stået siden ${esc(weekday(t.day))}</small><strong>${esc(t.title)}</strong><div class="chips"><button class="chip" data-stale="tomorrow">I morgen</button><button class="chip" data-stale="small">Kun 2 minutter</button><button class="chip ghost" data-stale="drop">Drop den</button></div></div>`}
// Moves the hanging to-do out of its old day: to tomorrow, to today as a two-minute start, or away.
async function resolveStale(action){
 const t=staleTask();if(!t)return;const from=structuredClone(day(t.day));from.tasks=from.tasks.filter(x=>x.id!==t.id);
 const {kind,day:_,late,...task}=t,target=action==='tomorrow'?move(today(),1):today();
 try{
  if(action!=='drop'){const to=structuredClone(day(target));to.tasks=[...to.tasks,{...task,time:'',note:action==='small'?'Bare begynd. To minutter tæller.':task.note||''}];await save('day-'+target,'day',target,to)}
  await save('day-'+t.day,'day',t.day,from);render();scheduleNudge();toast(action==='drop'?'Droppet.':action==='small'?'Ligger i dag. Kun to minutter.':'Flyttet til i morgen.');
 }catch(error){toast(error.message)}
}
function todayHTML(now){
 const stale=staleTask(),evs=events().filter(e=>e.date===now&&(!e.time||toMinutes(e.time)>=nowMinutes()-30));
 const left=[...overdue(),...taskItems(now),...prepItems().filter(p=>p.date===now)].filter(i=>!i.done&&i.id!==stale?.id).sort((a,b)=>(a.time||'99').localeCompare(b.time||'99'));
 const head=(title,link)=>`<div class="section-heading"><h2>${title}</h2>${link?'<button class="link" data-goto="1">Se dagen</button>':''}</div>`;
 return `${evs.length?head('Resten af i dag',true)+evs.map(e=>eventCard(e,0)).join(''):''}${openDay(now,evs,left)?openDayHTML():''}${head('Det du vil nå',!evs.length)}<div class="list-card todo-tiles" data-vt="v0left">${left.slice(0,6).map(i=>itemRow(i,0)).join('')||'<p class="muted todo-empty">Ingen åbne to-dos.</p>'}${left.length>6?`<button class="more" data-goto="1">+${left.length-6} mere</button>`:''}<button class="add-task" data-add="${now}">＋ Tilføj</button></div>`;
}
function tomorrowHTML(){
 if(nowMinutes()<EVENING_FROM)return '';
 const key=move(today(),1),evs=events().filter(e=>e.date===key),first=evs.find(e=>e.time)||evs[0],todos=taskItems(key).filter(t=>!t.done).length,ready=prepItems().filter(p=>p.date===today()&&!p.done);
 const lines=[first?`<strong>${first.time?esc(first.time)+' · ':''}${esc(first.title)}</strong>${first.leave?`<small>Gå hjemmefra kl. ${esc(first.leave)}</small>`:''}`:'<strong>Ingen aftaler</strong>',
  [evs.length>1?`${evs.length-1} ${evs.length===2?'aftale':'aftaler'} mere`:'',todos?`${todos} ${todos===1?'to-do':'to-dos'}`:''].filter(Boolean).map(l=>`<small>${l}</small>`).join('')];
 return `<div class="section-heading"><h2>I morgen</h2><button class="link" data-goto="2">Se dagen</button></div><div class="card tomorrow-card">${evs.length>=BUSY_EVENTS?'<span class="tag warn">Travl dag</span>':''}${lines.join('')}</div>${ready.map(p=>prepCard(p,0)).join('')}`;
}
function comingHTML(now){
 const soon=events().filter(e=>e.date>now&&e.date<=move(now,7)).slice(0,4);
 return `<div class="section-heading"><h2>De næste dage</h2><button class="link" data-view="calendar">Se alle</button></div>${soon.length?soon.map(e=>eventCard(e,0,true)).join(''):'<div class="card"><p class="muted">Ingen aftaler den næste uge.</p></div>'}`;
}
// Food spending only asks for attention when a budget is nearly used.
function budgetHTML(){const m=connections?.finance?.data?.months?.find(m=>m.month===today().slice(0,7));return m?.categories.some(c=>c.budget>0&&c.spent/c.budget>=BUDGET_WARNING)?financePreviewHTML():''}
function bindHome(root){root.querySelectorAll('[data-stale]').forEach(button=>button.onclick=()=>{root.querySelectorAll('[data-stale]').forEach(b=>b.disabled=true);resolveStale(button.dataset.stale)});
 root.querySelectorAll('[data-plan-day]').forEach(button=>button.onclick=()=>planDayPanel());
 root.querySelectorAll('[data-unblock]').forEach(button=>button.onclick=()=>{button.disabled=true;const [key,id]=button.dataset.unblock.split('|');unblockTask(key,id)})}

// ---------- Waiting: a to-do that cannot be done yet ----------
function waitingItems(){return records.filter(r=>r.kind==='day').flatMap(r=>(r.payload.tasks||[]).filter(t=>t.waitingFor&&!t.done).map(t=>({...t,kind:'task',day:r.day}))).sort((a,b)=>(a.waitingSince||a.day).localeCompare(b.waitingSince||b.day))}
function waitingHTML(){const items=waitingItems();if(!items.length)return '';
 return `<div class="section-heading"><h2>Venter på</h2></div><div class="card list-card waiting-card">${items.map(t=>`<div class="waiting-row"><button class="task-info" data-edit="${esc(t.id)}" data-day="${esc(t.day)}"><span class="task-title">${esc(t.title)}</span><small>${esc(t.waitingFor)}${t.waitingSince&&t.waitingSince<today()?' · siden '+esc(shortDate(t.waitingSince)):''}</small></button><button class="chip" data-unblock="${esc(t.day+'|'+t.id)}">Det er kommet</button></div>`).join('')}</div>`}
// The answer came: the task becomes a normal to-do today, so the coach can pick it up.
async function unblockTask(key,id){
 const from=structuredClone(day(key)),task=from.tasks.find(t=>t.id===id);if(!task)return;delete task.waitingFor;delete task.waitingSince;
 try{if(key===today()||key>today())await save('day-'+key,'day',key,from);
  else{from.tasks=from.tasks.filter(t=>t.id!==id);const to=structuredClone(day(today()));to.tasks=[...to.tasks,{...task,time:''}];await save('day-'+today(),'day',today(),to);await save('day-'+key,'day',key,from)}
  render();scheduleNudge();toast(key>today()?'Ligger '+shortDate(key)+' som før.':'Ligger i dag nu.')}catch(error){toast(error.message)}
}

// ---------- An open day: no appointments left and (almost) nothing to do. Decide what you want, one line each. ----------
function openDay(now,evs,left){return now===today()&&!evs.some(e=>e.time&&!e.allDay)&&left.filter(i=>!i.routine).length<=1&&nowMinutes()<20*60}
function openDayHTML(){return `<div class="card open-day-card"><small class="eyebrow">En åben dag</small><strong>Hvad vil du nå i dag?</strong><p class="muted">Skriv det ned, så holder appen styr på det, og coachen vælger, hvad du starter med.</p><button class="secondary" data-plan-day>Læg dagen</button></div>`}
// Things you have done before and are not on today's list: ready-made lines, no AI needed.
function planDaySuggestions(){const open=new Set(taskItems(today()).map(t=>t.title.toLocaleLowerCase('da'))),count=new Map(),label=new Map(),from=move(today(),-60);
 for(const r of records)if(r.kind==='day'&&r.day>=from&&r.day<today())for(const t of r.payload.tasks||[]){if(!t.done||t.routine||t.waitingFor)continue;const key=t.title.trim().toLocaleLowerCase('da');if(!key||open.has(key)||key.length>40)continue;count.set(key,(count.get(key)||0)+1);label.set(key,t.title.trim())}
 return [...count.entries()].sort((a,b)=>b[1]-a[1]).slice(0,6).map(([key])=>label.get(key))}
function planDayPanel(){const ideas=planDaySuggestions();
 panel('Hvad vil du nå i dag?',`<form id="plan-day-form"><label for="plan-day-text">Én ting pr. linje</label><textarea id="plan-day-text" rows="6" placeholder="Støvsuge&#10;Handle&#10;Skifte pærer i ovnen&#10;Rydde op"></textarea>${ideas.length?`<p class="source-note">Det har du gjort før:</p><div class="chips">${ideas.map(t=>`<button type="button" class="chip" data-idea="${esc(t)}">${esc(t)}</button>`).join('')}</div>`:''}<p class="source-note">Det bliver dagens to-dos. Coachen vælger, hvad du starter med. Når du ikke det hele, er det fint.</p><div class="actions"><button class="primary">Læg i dag</button></div></form>`,'plan-day');
 const text=$('plan-day-text');text.focus();
 $('panel-body').querySelectorAll('[data-idea]').forEach(b=>b.onclick=()=>{const lines=text.value.split('\n').map(l=>l.trim()).filter(Boolean);if(!lines.some(l=>l.toLocaleLowerCase('da')===b.dataset.idea.toLocaleLowerCase('da')))lines.push(b.dataset.idea);text.value=lines.join('\n');b.disabled=true});
 $('plan-day-form').onsubmit=async event=>{event.preventDefault();const titles=planDayLines(text.value);if(!titles.length){text.focus();return}event.submitter.disabled=true;
  const key=today(),next=structuredClone(day(key)),have=new Set(next.tasks.map(t=>t.title.trim().toLocaleLowerCase('da')));
  const added=titles.filter(t=>!have.has(t.toLocaleLowerCase('da'))).map(title=>({id:crypto.randomUUID(),title,time:'',note:'',done:false}));
  next.tasks=[...next.tasks,...added];
  try{await save('day-'+key,'day',key,next);closePanel();render();scheduleNudge();toast(added.length===1?'Én ting ligger i dag.':added.length+' ting ligger i dag.')}catch(error){toast(error.message);event.submitter.disabled=false}};
}
// "- støvsuge, handle" and "1. rydde op" become clean, capitalised lines; at most 12.
function planDayLines(text){const seen=new Set();return text.split(/\n|;/).flatMap(l=>l.split(/,(?![^(]*\))/)).map(l=>l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/,'').trim()).filter(Boolean).map(l=>l.slice(0,200)).map(l=>l[0].toLocaleUpperCase('da')+l.slice(1)).filter(l=>{const k=l.toLocaleLowerCase('da');if(seen.has(k))return false;seen.add(k);return true}).slice(0,12)}
function routinesPanel(){
 const current=routineSettings();
 panel('Faste rutiner',`<form id="routines-form">${ROUTINES.map(([id,label])=>`<div class="routine-row"><label class="checkbox-label"><input type="checkbox" id="routine-${id}" ${current[id].on?'checked':''}>${label}</label><select id="routine-day-${id}" aria-label="Ugedag for ${label.toLowerCase()}">${WEEKDAY_NAMES.map((name,i)=>`<option value="${i+1}" ${current[id].weekday===i+1?'selected':''}>${name}</option>`).join('')}</select></div>`).join('')}<p class="muted">Én gang om ugen som en almindelig to-do. Er dagen travl, flyttes den en dag eller to. Når du den ikke, forsvinder den efter to dage og kommer igen ugen efter.</p><div class="actions"><button class="primary">Gem</button></div></form>`);
 $('routines-form').onsubmit=async event=>{event.preventDefault();event.submitter.disabled=true;try{await save('settings','settings','',{...settings(),routines:Object.fromEntries(ROUTINES.map(([id])=>[id,{on:$('routine-'+id).checked,weekday:Number($('routine-day-'+id).value)}]))});await reload();closePanel();toast('Rutinerne er gemt.')}catch(error){toast(error.message);event.submitter.disabled=false}};
}
