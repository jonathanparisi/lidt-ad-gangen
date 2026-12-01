'use strict';
const integrationViews=['calendar','spending','shopping'];
let connections=null,connectionsError='',activeView=integrationViews.includes(location.hash.slice(1))?location.hash.slice(1):'days',foodMonth='';
let budgetSource=null,budgetRequest=null;
const integrationMoney=value=>new Intl.NumberFormat('da-DK',{style:'currency',currency:'DKK',maximumFractionDigits:2}).format(value);
function integrationStamp(value){if(!value)return 'Ikke hentet endnu';return new Date(value).toLocaleString('da-DK',{timeZone:'Europe/Copenhagen',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})}
function externalEvents(){
 const result=[];for(const e of connections?.calendar?.data?.events||[]){const first=dayKey(new Date(e.start)),last=dayKey(new Date(Math.max(new Date(e.start).getTime(),new Date(e.end).getTime()-1)));for(let key=first;key<=last&&key<(connections?.calendar?.data?.to||move(today(),30));key=move(key,1)){result.push({...e,id:e.external?e.id:'external-'+e.id+'-'+key,external:true,date:key,time:e.allDay||key!==first?'':new Date(e.start).toLocaleTimeString('da-DK',{timeZone:'Europe/Copenhagen',hour:'2-digit',minute:'2-digit',hour12:false}).replace('.',':'),end:e.allDay?'':new Date(e.end).toLocaleTimeString('da-DK',{timeZone:'Europe/Copenhagen',hour:'2-digit',minute:'2-digit',hour12:false}).replace('.',':'),place:e.place||e.location,type:e.type||'kalender',concerns:e.concerns||[],travel:e.travel??null,leave:e.leave||'',originalStart:e.start,originalEnd:e.end})}}
 return result;
}
async function loadConnections(){if(activeView==='spending')loadBudget();try{connections=await api('integrations');connectionsError='';await reload();renderIntegrationView()}catch(error){connectionsError=error.message;renderIntegrationView()}}
async function loadBudget(force=false){
 if(budgetRequest){
  if(!force)return budgetRequest;
  await budgetRequest;
 }
 budgetRequest=api('budget',force?'POST':'GET').then(source=>{budgetSource=source}).catch(()=>{
  budgetSource={...budgetSource,stale:true};
 }).finally(()=>{
  budgetRequest=null;
  if(activeView==='spending')renderIntegrationView();
 });
 return budgetRequest;
}
function sourceMessage(source,label){if(!source)return `<p class="muted">${esc(label)} bliver hentet…</p>`;return `<p class="source-note ${source.error?'connection-error':''}">${source.error?esc(source.error)+' ':''}${esc(label)} · ${source.fetchedAt?'Hentet '+esc(integrationStamp(source.fetchedAt)):'Ikke hentet endnu'}</p>`}
function financePreviewHTML(){const f=connections?.finance?.data,m=f?.months?.find(m=>m.month===today().slice(0,7));return `<button class="card" data-view="spending"><div class="card-head"><h3>Madforbrug denne måned</h3></div>${m?`<div class="mini-spending">${m.categories.map(c=>`<span>${esc(c.name)}<strong>${integrationMoney(c.spent)}</strong></span>`).join('')}</div><p class="source-note">Registrerede posteringer · seneste ${esc(f.latestBooking||'ukendt dato')}${connections.finance.stale?' · opdatering fejlede':''}</p>`:'<p class="muted">Dagligvarer og mad ude</p>'}</button>`}
function bindViewLinks(root=document){root.querySelectorAll('[data-view]').forEach(button=>button.onclick=()=>{showView(button.dataset.view);if(button.dataset.view==='days')selectPage(0)});root.querySelectorAll('[data-calendar-id]').forEach(button=>button.onclick=()=>{const id=button.dataset.calendarId;if(id.startsWith('external-'))externalEventPanel(id);else eventPanel(id)})}
function showView(view,fromHistory=false){
 clearInterval(calendarClockTimer);calendarClockTimer=null;
 const previous=activeView;
 activeView=integrationViews.includes(view)?view:'days';
 const shoppingView=$('shopping-view');
 $('pages').hidden=activeView!=='days';$('integration-view').hidden=activeView==='days'||activeView==='shopping';shoppingView.hidden=activeView!=='shopping';$('app').dataset.view=activeView;
 const url=location.pathname+location.search+(activeView==='days'?'':'#'+activeView);
 if(!fromHistory&&location.hash!==new URL(url,location.href).hash)history.replaceState(null,'',url);
 updateNavigation();
 if(activeView==='shopping'){
  openShoppingView(shoppingView);
  if(previous!==activeView){shoppingView.scrollTop=0;$('shopping-title')?.focus({preventScroll:true});}
 }else if(activeView!=='days'){
  renderIntegrationView();
  if(previous!==activeView){$('integration-view').scrollTop=0;$('integration-view').querySelector('h1')?.focus({preventScroll:true});}
  if(activeView==='spending')loadBudget();
 }
 directionsScheduleAuto();
}
function updateNavigation(){document.querySelectorAll('#app-nav [data-view]').forEach(b=>{const active=b.dataset.view===activeView;b.classList.toggle('active',active);if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});document.querySelectorAll('[data-nav-day]').forEach(b=>{b.classList.toggle('active',activeView==='days'&&Number(b.dataset.navDay)===currentPage)})}
function setupNavigation(){window.onpopstate=()=>showView(location.hash.slice(1),true);const nav=$('nav-days');nav.innerHTML=[['Overblik',0],...pageDays.map((day,i)=>[i===0?'I dag':i===1?'I morgen':weekday(day),i+1])].map(([label,n])=>`<button data-nav-day="${n}">${esc(label)}</button>`).join('');nav.querySelectorAll('button').forEach(b=>b.onclick=()=>{showView('days');selectPage(Number(b.dataset.navDay))});$('nav-chat').onclick=()=>chat();$('nav-awards').onclick=()=>{showView('days');selectPage(-1)};bindViewLinks($('app-nav'));showView(activeView)}
function calendarIgnoreHTML(e){const recurring=e.series||e.calendarRefs?.some(r=>r.recurring);return `<div class="actions calendar-ignore"><button type="button" class="text-button" data-ignore-event="${esc(e.id)}" data-ignore-scope="event">Skjul denne aftale</button>${recurring?`<button type="button" class="text-button" data-ignore-event="${esc(e.id)}" data-ignore-scope="series">Ignorér hele serien</button>`:''}</div><p class="source-note">Skjulte aftaler bruges ikke i overblikket, påmindelser, eller coachen. Du kan vise dem igen under Kalender.</p>`}
function bindCalendarIgnore(root){root.querySelectorAll('[data-ignore-event]').forEach(button=>button.onclick=async()=>{button.disabled=true;try{await api('calendar-ignore','POST',{id:button.dataset.ignoreEvent,scope:button.dataset.ignoreScope});await reload();await loadConnections();closePanel();scheduleNudge();toast(button.dataset.ignoreScope==='series'?'Serien er ignoreret.':'Aftalen er skjult.')}catch(error){toast(error.message);button.disabled=false}})}
function externalEventPanel(id){const e=(typeof eventById==='function'?eventById(id):null)||externalEvents().find(e=>e.id===id);if(!e)return;panelEvent=id;
 const when=longDate(e.date)+(e.time?' · '+e.time+(e.end&&!e.end.includes('T')?'–'+e.end:''):' · hele dagen');
 const meals=e.includedMeals?.length?`<p class="tag">${esc(e.includedMeals.map(m=>['aftensmad','dinner'].includes(m)?'Aftensmad inkluderet':['frokost','lunch'].includes(m)?'Frokost inkluderet':m).join(' · '))}</p>`:'';
 const timing=e.leave?`<p class="event-detail-line">Påmindelsen regner med afgang kl. ${esc(e.leave)}: ${esc(e.travel)} min rejse${e.early?` + ${esc(e.early)} min før start`:''} + 10 min luft. Den kommer 10 min før.</p>`:'';
 const place=String(e.place||'').replace(/\s*\n\s*/g,', ');
 const more=`${timing}<form id="calendar-settings" class="calendar-settings"><label for="calendar-place">Sted til rejsetid</label><input id="calendar-place" maxlength="80" value="${esc(place)}"><div class="field-grid two"><div><label for="calendar-travel">Rejsetid (min)</label><input id="calendar-travel" type="number" min="0" max="600" inputmode="numeric" placeholder="Ingen" value="${e.travel??''}"></div><div><label for="calendar-early">Vær der før (min)</label><input id="calendar-early" type="number" min="0" max="240" inputmode="numeric" value="${e.early||0}"></div></div><label for="calendar-concerns">Det der er svært (én pr. linje)</label><textarea id="calendar-concerns" rows="2">${esc((e.concerns||[]).join('\n'))}</textarea><button class="secondary">Gem</button></form><div class="actions"><button type="button" id="calendar-route" class="text-button">${routeOf(e)?'Ret':'Tilføj'} vej hjem</button><button type="button" id="calendar-prep" class="text-button">Ny forberedelse</button></div><p class="source-note">Fra din kalender ${esc(e.calendar||'')}. Tid og titel opdateres derfra; dine indstillinger gemmes på aftalen.</p>${calendarIgnoreHTML(e)}`;
 panel(e.title,`${eventHeadHTML(e,when)}${directionsEntryHTML(e)}${meals}${eventBodyHTML(e)}${eventMoreHTML(e,more)}`,'event');
 bindCalendarIgnore($('panel-body'));bindDirectionsEntry($('panel-body'));bindEventMore($('panel-body'));$('panel-body').querySelectorAll('[data-toggle]').forEach(b=>b.onclick=()=>toggleItem('prep',b.dataset.toggle,id,b));
 $('calendar-settings').onsubmit=async event=>{event.preventDefault();event.submitter.disabled=true;try{const travel=$('calendar-travel').value;await updateEvent({id,place:$('calendar-place').value.trim(),early:Number($('calendar-early').value||0),concerns:$('calendar-concerns').value.split('\n').map(c=>c.trim()).filter(Boolean),travel:travel===''?null:Number(travel)});await reload();externalEventPanel(id);toast('Indstillingerne er gemt.')}catch(error){toast(error.message);event.submitter.disabled=false}};
 $('calendar-route').onclick=()=>routeEditor(e);$('calendar-prep').onclick=async event=>{event.currentTarget.disabled=true;try{await updateEvent({id,replan:true});externalEventPanel(id)}catch(error){toast(error.message);event.currentTarget.disabled=false}};
}
function hiddenCalendarHTML(){const rules=connections?.calendar?.data?.ignored||[],unique=rules.filter((r,i)=>rules.findIndex(o=>o.eventId===r.eventId&&o.scope===r.scope)===i);return unique.length?`<details class="card calendar-hidden"><summary>Skjulte aftaler og ignorerede serier (${unique.length})</summary>${unique.map(r=>`<div class="hidden-event"><span>${esc(r.title)}<small>${r.scope==='series'?'Hele serien':esc(r.date)} · ${esc(r.calendar)}</small></span><button class="secondary" data-restore-calendar="${esc(r.id)}">Vis igen</button></div>`).join('')}</details>`:''}

function spendingViewHTML(){
 const source=connections?.finance,data=source?.data,months=data?.months||[];
 if(!months.some(m=>m.month===foodMonth))foodMonth=months[months.length-1]?.month||'';
 const chosen=months.find(m=>m.month===foodMonth);
 if(source?.configured===false)return '<p class="budget-note">Tilslut et posteringer-API for at vise madhistorikken.</p>';
 if(!chosen)return `<p class="budget-note">${source?'Madhistorikken kunne ikke hentes.':'Henter madhistorik…'}</p>`;
 const max=Math.max(1,...months.flatMap(m=>m.categories.map(c=>Math.max(0,c.spent))));
 const monthName=key=>budgetMonthLabel.format(dateFrom(key+'-01'));
 return `<div class="budget-history">
  <label class="month-picker">Måned<select id="food-month">${[...months].reverse().map(m=>`<option value="${esc(m.month)}" ${foodMonth===m.month?'selected':''}>${esc(monthName(m.month))}</option>`).join('')}</select></label>
  <ul class="food-history-month">${chosen.categories.map(c=>`<li><span>${esc(c.name)}</span><strong>${integrationMoney(c.spent)}</strong><small>${c.budget!==null?`Budget ${integrationMoney(c.budget)}`:'Intet budget angivet'}</small></li>`).join('')}</ul>
  <h3>De seneste seks måneder</h3>
  <div class="spend-legend"><span>● Dagligvarer</span><span>● Mad ude</span></div>
  <div class="spend-chart" role="img" aria-label="Forbrug pr. måned: ${esc(months.map(m=>monthName(m.month)+', '+m.categories.map(c=>c.name+' '+integrationMoney(c.spent)).join(', ')).join('; '))}">
    ${months.map(m=>`<div class="chart-month"><div class="chart-bars">${m.categories.map((c,i)=>`<span class="chart-bar category-${i}" style="height:${Math.max(0,c.spent)/max*100}%" title="${esc(c.name+': '+integrationMoney(c.spent))}"></span>`).join('')}</div><span>${esc(dateFrom(m.month+'-01').toLocaleDateString('da-DK',{month:'short'}))}</span></div>`).join('')}
  </div>
 </div>`;
}
function renderIntegrationView(calendarScroll=null){
 const target=$('integration-view');if(!target||activeView==='days'||activeView==='shopping')return;
 const previous=target.querySelector('.week-calendar');
 if(!calendarScroll&&previous)calendarScroll={top:previous.scrollTop,left:previous.scrollLeft};
 const open=[...target.querySelectorAll('.budget-expand[open]')].map(details=>details.id);
 const focused=document.activeElement;
 const focusBudget=focused?.hasAttribute('data-refresh-budget');
 const focusMonth=focused?.id==='food-month';
 clearInterval(calendarClockTimer);
 const error=connectionsError&&activeView==='calendar'?`<p class="connection-error">${esc(connectionsError)}</p>`:'';
 target.innerHTML=error+(activeView==='calendar'?calendarViewHTML():budgetViewHTML());
 for(const id of open){const details=$(id);if(details)details.open=true}
 bindViewLinks(target);
 bindCalendarView(target,calendarScroll);
 target.querySelectorAll('[data-load-connections]').forEach(button=>button.onclick=()=>loadConnections());
 target.querySelectorAll('[data-restore-calendar]').forEach(button=>button.onclick=async()=>{button.disabled=true;try{await api('calendar-restore','POST',{ruleId:button.dataset.restoreCalendar});await loadConnections();scheduleNudge();toast('Aftalen vises igen.')}catch(error){toast(error.message);button.disabled=false}});
 target.querySelectorAll('[data-refresh-connections]').forEach(b=>b.onclick=async()=>{b.disabled=true;b.textContent='Opdaterer…';try{connections=await api('integrations-refresh','POST',{});await reload();renderIntegrationView()}catch(e){toast(e.message);b.disabled=false;b.textContent='Prøv igen'}});
 const refresh=target.querySelector('[data-refresh-budget]');
 if(refresh)refresh.onclick=async()=>{
  refresh.disabled=true;refresh.querySelector('span').textContent='Opdaterer…';
  await loadBudget(true);
 };
 $('food-month')?.addEventListener('change',event=>{foodMonth=event.target.value;renderIntegrationView()});
 if(focusBudget)refresh?.focus({preventScroll:true});
 if(focusMonth)$('food-month')?.focus({preventScroll:true});
}
