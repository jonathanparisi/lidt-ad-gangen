'use strict';
let calendarDate='',calendarMode='',calendarClockTimer=null;
const CALENDAR_HOUR=64;
function calendarModeValue(){return calendarMode||(typeof matchMedia==='function'&&matchMedia('(max-width:700px)').matches?'day':'week')}
function calendarMonday(key){const d=new Date(key+'T12:00:00Z');return move(key,-((d.getUTCDay()+6)%7))}
function calendarDates(){const key=calendarDate||today(),start=calendarModeValue()==='week'?calendarMonday(key):key;return Array.from({length:calendarModeValue()==='week'?7:1},(_,i)=>move(start,i))}
function calendarBounds(){const data=connections?.calendar?.data;return {from:data?.from||today(),to:data?.to||move(today(),30)}}
function calendarEvents(){
 const local=[];const {from,to}=calendarBounds();
 for(const r of records){const e=r.payload;if(r.kind!=='event'||e.external||e.ignored||e.calendarMissing)continue;for(let key=e.date;key<to&&key<=(e.until||e.date);key=move(key,1)){if(key>=from)local.push({...e,date:key,calendar:'Lidt',time:e.allDay||key!==e.date?'':e.time,segmentTime:e.time,segmentFirst:e.date,segmentLast:e.until||e.date})}}
 return [...externalEvents(),...local].sort((a,b)=>(a.date+(a.time||'')).localeCompare(b.date+(b.time||'')));
}
function calendarMinutes(clock){if(!/^\d{2}:\d{2}$/.test(clock||''))return null;const [h,m]=clock.split(':').map(Number);return h*60+m}
function calendarSegment(e){
 const first=e.originalStart?dayKey(new Date(e.originalStart)):e.segmentFirst||e.date,last=e.originalEnd?dayKey(new Date(Math.max(new Date(e.originalStart).getTime(),new Date(e.originalEnd).getTime()-1))):e.segmentLast||e.date;
 if(e.allDay||(!e.originalStart&&!e.time&&!e.segmentTime))return null;
 const start=e.date>first?0:calendarMinutes(e.time)??0;
 let end=e.date<last||(e.originalEnd&&dayKey(new Date(e.originalEnd))>e.date)?1440:calendarMinutes(e.end);
 if(end===null||end<=start)end=Math.min(1440,start+30);
 return {event:e,start,end,displayEnd:Math.min(1440,Math.max(end,start+30))};
}
// A connected group of overlapping appointments shares its column count.
function calendarLayout(events){
 const segments=events.map(calendarSegment).filter(Boolean).sort((a,b)=>a.start-b.start||b.end-a.end);let group=[],groupEnd=-1;
 function finish(){const ends=[];for(const s of group){let lane=ends.findIndex(end=>end<=s.start);if(lane<0)lane=ends.length;ends[lane]=s.displayEnd;s.lane=lane}for(const s of group)s.lanes=ends.length;group=[]}
 for(const s of segments){if(group.length&&s.start>=groupEnd){finish();groupEnd=-1}group.push(s);groupEnd=Math.max(groupEnd,s.displayEnd)}finish();return segments;
}
function calendarColor(e){
 const name=(e.calendar||'Lidt').toLocaleLowerCase('da-DK');
 if(name.includes('arbejde'))return 'work';if(name.includes('projekter'))return 'projects';if(name.includes('fælles'))return 'shared';if(name.includes('privat'))return 'private';if(name==='lidt')return 'local';
 let hash=0;for(const c of name)hash=(hash*31+c.charCodeAt(0))>>>0;return ['work','projects','shared','private','local'][hash%5];
}
function calendarEventHTML(e,segment=null,startHour=0){
 const clock=e.allDay||!segment?'Hele dagen':`${String(Math.floor(segment.start/60)).padStart(2,'0')}:${String(segment.start%60).padStart(2,'0')}${e.end?'–'+(segment.end===1440?'24:00':e.end):''}`;
 const label=[e.title,longDate(e.date),clock,e.calendar,e.place||e.location,e.includedMeals?.length?'Mad inkluderet ifølge din kalenderregel':''].filter(Boolean).join(' · ');
 const style=segment?`top:${(segment.start-startHour*60)/60*CALENDAR_HOUR}px;height:${(segment.displayEnd-segment.start)/60*CALENDAR_HOUR}px;left:calc(${segment.lane/segment.lanes*100}% + 3px);width:calc(${100/segment.lanes}% - 6px)` : '';
 return `<button type="button" class="week-event calendar-color-${calendarColor(e)}${segment?'':' all-day-event'}${segment&&segment.displayEnd-segment.start<=30?' short-event':''}" data-calendar-id="${esc(e.id)}" style="${style}" aria-label="${esc(label)}" title="${esc(label)}"><strong>${esc(e.title)}</strong>${segment?`<span>${esc(clock)}</span>`:''}${segment&&segment.displayEnd-segment.start>=60&&(e.place||e.location)?`<small>${esc(e.place||e.location)}</small>`:''}${e.includedMeals?.length?'<small class="week-meal">Mad inkluderet</small>':''}</button>`;
}
function calendarViewHTML(){
 const source=connections?.calendar,data=source?.data,dates=calendarDates(),mode=calendarModeValue(),all=calendarEvents(),events=all.filter(e=>dates.includes(e.date)),bounds=calendarBounds();
 const segments=events.map(calendarSegment).filter(Boolean),startHour=Math.min(6,...segments.map(s=>Math.floor(s.start/60))),endHour=Math.max(23,...segments.map(s=>Math.ceil(s.displayEnd/60))),hours=Array.from({length:endHour-startHour},(_,i)=>startHour+i);
 const month=dateFrom(dates[0]).toLocaleDateString('da-DK',{month:'long',year:'numeric'}),range=dates.length===1?longDate(dates[0]):`${dateFrom(dates[0]).toLocaleDateString('da-DK',{day:'numeric',month:'short'})} – ${dateFrom(dates[6]).toLocaleDateString('da-DK',{day:'numeric',month:'short'})}`;
 const step=mode==='week'?7:1,previous=move(dates[0],-step),next=move(dates[0],step),canPrevious=move(previous,step)>bounds.from,canNext=next<bounds.to;
 const calendars=[...new Set(all.map(e=>e.calendar||'Lidt'))];
 return `<div class="view-heading calendar-heading"><div><p class="eyebrow">Din tid · Kalender</p><h1>${esc(month)}</h1><p class="muted calendar-range">${esc(range)}</p></div><div class="calendar-controls"><div class="segmented calendar-mode" aria-label="Kalendervisning"><button type="button" data-calendar-mode="day" class="${mode==='day'?'active':''}" aria-pressed="${mode==='day'}">Dag</button><button type="button" data-calendar-mode="week" class="${mode==='week'?'active':''}" aria-pressed="${mode==='week'}">Uge</button></div><div class="calendar-navigation"><button type="button" class="calendar-arrow previous" data-calendar-step="-${step}" aria-label="Forrige ${mode==='week'?'uge':'dag'}" ${canPrevious?'':'disabled'}>${chevron}</button><button type="button" class="secondary" data-calendar-today>I dag</button><button type="button" class="calendar-arrow" data-calendar-step="${step}" aria-label="Næste ${mode==='week'?'uge':'dag'}" ${canNext?'':'disabled'}>${chevron}</button></div><button type="button" class="text-button calendar-refresh" data-refresh-connections>Opdatér</button></div></div><div class="calendar-meta"><div class="calendar-legend">${calendars.map(name=>`<span class="calendar-color-${calendarColor({calendar:name})}">${esc(name)}</span>`).join('')}</div><p class="source-note">${source?.error?esc(source.error)+' ':''}${data?.lastSync?'Synkroniseret '+esc(integrationStamp(data.lastSync)):source?'Kalender · '+(source.fetchedAt?'Hentet '+esc(integrationStamp(source.fetchedAt)):'Ikke hentet endnu'):'Henter din kalender…'}</p></div>${(data?.errors||[]).map(e=>`<p class="connection-error">${esc(e.calendar)}: ${esc(e.error)}</p>`).join('')}<div class="week-calendar" data-calendar-start-hour="${startHour}" style="--calendar-days:${dates.length};--calendar-hour:${CALENDAR_HOUR}px" role="region" aria-label="${esc('Kalender, '+range)}" tabindex="0"><div class="week-canvas"><div class="week-top"><div class="week-head"><div class="week-corner">${mode==='week'?'Uge':'Dag'}</div>${dates.map(key=>`<div class="week-day-heading ${key===today()?'is-today':''} ${new Date(key+'T12:00:00Z').getUTCDay()%6===0?'is-weekend':''}"><span>${esc(dateFrom(key).toLocaleDateString('da-DK',{weekday:'short'}).replace('.',''))}</span><strong>${Number(key.slice(-2))}</strong></div>`).join('')}</div><div class="week-all-day"><span class="all-day-label">Hele dagen</span>${dates.map(key=>`<div class="all-day-column">${events.filter(e=>e.date===key&&!calendarSegment(e)).map(e=>calendarEventHTML(e)).join('')}</div>`).join('')}</div></div><div class="week-time-grid" style="height:${hours.length*CALENDAR_HOUR}px"><div class="week-hours">${hours.map(hour=>`<span style="top:${(hour-startHour)*CALENDAR_HOUR}px">${String(hour).padStart(2,'0')}:00</span>`).join('')}<span class="calendar-now-label" hidden></span></div>${dates.map(key=>`<div class="week-day-column ${key===today()?'is-today':''} ${new Date(key+'T12:00:00Z').getUTCDay()%6===0?'is-weekend':''}" data-calendar-date="${key}">${hours.map(()=>'<div class="week-hour"></div>').join('')}${key<bounds.from||key>=bounds.to?'<p class="calendar-outside">Uden for den hentede periode</p>':calendarLayout(events.filter(e=>e.date===key)).map(s=>calendarEventHTML(s.event,s,startHour)).join('')}${key===today()?'<div class="calendar-now-line" hidden></div>':''}</div>`).join('')}</div></div></div>${!events.length&&source?`<p class="source-note calendar-empty">${data?'Ingen aftaler i den valgte '+(mode==='week'?'uge.':'dag.'):'Kalenderen kunne ikke hentes. Prøv Opdatér.'}</p>`:''}${hiddenCalendarHTML()}`;
}
function updateCalendarClock(){
 const root=$('integration-view'),calendar=root?.querySelector('.week-calendar');if(!calendar||activeView!=='calendar')return;
 const clock=new Intl.DateTimeFormat('da-DK',{timeZone:'Europe/Copenhagen',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date()).replace('.',':'),position=(calendarMinutes(clock)-Number(calendar.dataset.calendarStartHour)*60)/60*CALENDAR_HOUR;
 const line=calendar.querySelector('.calendar-now-line'),label=calendar.querySelector('.calendar-now-label');
 for(const el of [line,label])if(el){el.hidden=!line||!calendar.querySelector(`[data-calendar-date="${today()}"]`)||position<0;el.style.top=position+'px'}if(label)label.textContent=clock;
}
function bindCalendarView(root,scroll=null){
 if(activeView!=='calendar')return;
 function navigate(change){const viewport=root.querySelector('.week-calendar'),position={top:viewport?.scrollTop||0,left:viewport?.scrollLeft||0};change();renderIntegrationView(position)}
 root.querySelectorAll('[data-calendar-mode]').forEach(b=>b.onclick=()=>navigate(()=>{calendarMode=b.dataset.calendarMode}));
 root.querySelectorAll('[data-calendar-step]').forEach(b=>b.onclick=()=>navigate(()=>{calendarDate=move(calendarDates()[0],Number(b.dataset.calendarStep))}));
 root.querySelector('[data-calendar-today]')?.addEventListener('click',()=>{calendarDate=today();renderIntegrationView()});
 const viewport=root.querySelector('.week-calendar');if(viewport){viewport.scrollTop=scroll?.top??Math.max(0,(7-Number(viewport.dataset.calendarStartHour))*CALENDAR_HOUR-12);viewport.scrollLeft=scroll?.left??0}
 clearInterval(calendarClockTimer);updateCalendarClock();calendarClockTimer=setInterval(updateCalendarClock,30000);
}
