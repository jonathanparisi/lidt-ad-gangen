'use strict';
let directionsPanelToken='';
const directionsModes={TRANSIT:'Tog og bus',BICYCLE:'Cykel',WALK:'Gang',DRIVE:'Bil'};
// The event sheet shows one journey: when to leave and a short timeline of the legs. Everything else is one tap away.
function directionsEntryHTML(e){
 if(!e?.time||e.allDay||e.until)return '';
 if(directionsOngoing(e))return directionsHomeEntryHTML(e);
 if(e.travel===0||e.date<today())return '';
 const destination=String(e.location||e.place||'').replace(/\s*\n\s*/g,', ');
 return `<section class="journey-card"><div data-auto-summary="${esc(e.id)}">${directionsAutoSummaryHTML(e.id)}</div><div class="journey-actions">${destination?`<a class="text-button link" target="_blank" rel="noopener noreferrer" href="${esc(directionsMapsURL('',destination,directionsClientPreferences().mode||'TRANSIT'))}">Åbn i Google Maps</a>`:''}<button type="button" class="text-button" data-directions="${esc(e.id)}">Andre ruter</button></div></section>`}
// First line of a calendar location ("Dahl & Dahl"), and the rest without the country.
function directionsPlaceParts(text){const lines=String(text||'').split(/\n/).map(s=>s.trim()).filter(Boolean),strip=s=>s.replace(/,\s*(Denmark|Danmark)$/i,'');if(lines.length>1)return {name:strip(lines[0]),detail:strip(lines.slice(1).join(', '))};const one=strip(lines[0]||'');return {name:one,detail:''}}
const DIRECTIONS_ICONS={
 WALK:'<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="9.2" cy="2.4" r="1.5" fill="currentColor" stroke="none"/><path d="M8.6 5.2 7 10.4l-2 4.2M8.6 5.2l1 4.4 2.4 5M8.6 5.2 5.6 7.4 4.6 9.6M8.6 5.2l2.2 2.6 2.2.8"/></svg>',
 BICYCLE:'<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="3.6" cy="11" r="2.8"/><circle cx="12.4" cy="11" r="2.8"/><path d="M3.6 11 6.4 5.6h4.4L12.4 11M6.4 5.6 8.6 11h1.6M5.6 3.8h2"/></svg>',
 DRIVE:'<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 10.5V8l1.6-3.6h7.8L13.5 8v2.5zM2.5 10.5v2M13.5 10.5v2M2.5 8h11"/><circle cx="5" cy="9.4" r=".6" fill="currentColor"/><circle cx="11" cy="9.4" r=".6" fill="currentColor"/></svg>'};
const DIRECTIONS_RAIL=['RAIL','HEAVY_RAIL','COMMUTER_TRAIN','HIGH_SPEED_TRAIN','LONG_DISTANCE_TRAIN','METRO_RAIL','MONORAIL'];
// "B-tog", "Metro M3", "Bus 5C": the words people use on the platform.
function directionsLineName(step){const short=String(step.line||'').trim(),v=step.vehicle||'';
 if(v==='SUBWAY'||/^M\d$/i.test(short))return 'Metro'+(short?' '+short:'');
 if(['BUS','INTERCITY_BUS','TROLLEYBUS','SHARE_TAXI'].includes(v))return /^bus\b/i.test(short)?short:'Bus '+short;
 if(['TRAM','LIGHT_RAIL'].includes(v))return 'Letbane'+(short&&!/letbane/i.test(short)?' '+short:'');
 if(v==='FERRY')return 'Færge'+(short&&!/færge/i.test(short)?' '+short:'');
 if((DIRECTIONS_RAIL.includes(v)||!v)&&/^[A-ZÆØÅ]{1,2}x?$/i.test(short))return short+'-tog';
 return short||'Tog'}
function directionsBadge(step){const short=String(step.line||'').trim(),label=short.length<=4?short:(directionsLineName(step).split(' ')[0]||'').slice(0,4);
 return `<span class="journey-badge" style="${step.color?`--line-color:${esc(step.color)};`:''}${step.textColor?`--line-text:${esc(step.textColor)}`:''}">${esc(label||'·')}</span>`}
// Google returns every turn of a walk as its own step; people only need "Gå 5 min til Sydby St.".
function directionsJourney(route,arrive='Fremme'){
 const out=[],steps=route.steps||[],verbs={WALK:'Gå',BICYCLE:'Cykl',DRIVE:'Kør'},iso=ms=>new Date(ms).toISOString();
 let cursor=Date.parse(route.accessLeg?.stationReady||route.departure),sawTransit=false,group=null;
 if(route.accessLeg)out.push({mode:'BICYCLE',time:route.accessLeg.departure,title:`Cykl ${directionsDuration(route.accessLeg.seconds)} til ${route.accessLeg.station}`});
 const flush=next=>{if(!group)return;const g=group;group=null;if(g.seconds<45&&g.meters<60)return;
  const start=!sawTransit&&next?.departure?Date.parse(next.departure)-g.seconds*1000:cursor;cursor=start+g.seconds*1000;
  const to=next?.from||'';
  out.push({mode:g.mode,time:iso(start),title:`${verbs[g.mode]||'Gå'} ${directionsDuration(g.seconds)}${to?' til '+to:''}`})};
 for(const s of steps){
  if(s.mode==='TRANSIT'){flush(s);out.push({mode:'TRANSIT',time:s.departure,title:directionsLineName(s)+(s.headsign?' mod '+s.headsign:''),sub:s.to?`Stå af ved ${s.to}${s.stops?' · '+s.stops+' stop':''}`:'',step:s});sawTransit=true;cursor=Date.parse(s.arrival)||cursor}
  else if(group&&group.mode===s.mode){group.seconds+=s.seconds||0;group.meters+=s.meters||0}
  else{flush(null);group={mode:s.mode,seconds:s.seconds||0,meters:s.meters||0}}
 }
 flush(null);
 if(route.arrivalLeg)out.push({mode:'BICYCLE',time:route.arrivalLeg.departure,title:`Cykl ${directionsDuration(route.arrivalLeg.seconds)} til ${route.arrivalLeg.toLabel}`});
 out.push({mode:'ARRIVE',time:route.arrival,title:arrive});
 return out}
// With a clock, legs already behind you fade and the one you are on is marked.
function directionsJourneyHTML(route,now=null,arrive='Fremme'){const items=directionsJourney(route,arrive),at=items.map(i=>Date.parse(i.time));
 const current=now===null||now<at[0]||now>=at[at.length-1]?-1:at.reduce((found,time,index)=>time<=now?index:found,-1);
 return `<ol class="journey-steps">${items.map((item,index)=>`<li class="journey-step is-${item.mode.toLowerCase()}${current>=0&&index<current?' is-done':''}${index===current?' is-current':''}"${item.step?.color?` style="--line-color:${esc(item.step.color)}"`:''}><time>${esc(directionsTime(item.time))}</time><span class="journey-mark">${item.mode==='TRANSIT'?directionsBadge(item.step):item.mode==='ARRIVE'?'<span class="journey-dot"></span>':`<span class="journey-glyph">${DIRECTIONS_ICONS[item.mode]||DIRECTIONS_ICONS.WALK}</span>`}</span><span class="journey-text"><strong>${esc(item.title)}</strong>${item.sub?`<small>${esc(item.sub)}</small>`:''}</span></li>`).join('')}</ol>`}
function directionsVerb(route){const first=directionsJourney(route)[0]?.mode;return {BICYCLE:'Cykl',DRIVE:'Kør',TRANSIT:'Tag afsted'}[first]||'Gå'}
// The newest route for an event, even past the ten-minute refresh: departure times do not move much within the hour.
function directionsLatest(id){if(directionsAutoSignature!==directionsAutoFingerprint())return null;const entry=directionsAutoEntries.get(id+'|outbound'),route=entry?.data?.status==='ready'?entry.data.result.routes?.[0]:null;return route&&!route.late&&Date.now()-entry.at<90*60000?{route,data:entry.data}:null}

// "Jeg vil hjem": one tap during an appointment gives the next trip home from there. No refresh button: it is an answer, not a feed.
function directionsHomeEntryHTML(e){return `<section class="journey-card journey-home"><p class="journey-note">Når det er nok, er turen hjem klar her.</p><button type="button" class="primary" data-home-now="${esc(e.id)}">Jeg vil hjem</button></section>`}
function directionsHomeMapsLink(){const home=directionsClientPreferences().homeAddress||'';return home?`<a class="text-button link" target="_blank" rel="noopener noreferrer" href="${esc(directionsMapsURL('',home,directionsClientPreferences().mode||'TRANSIT'))}">Åbn i Google Maps</a>`:''}
function directionsHomeNowHTML(data){
 if(data?.status!=='ready')return `<section class="journey-card"><p class="journey-note">${esc(data?.message||'Turen hjem kunne ikke findes.')}</p><div class="journey-actions">${directionsHomeMapsLink()}</div></section>`;
 const routes=data.result.routes,route=routes[0],left=Math.round((Date.parse(route.departure)-Date.now())/60000),verb=directionsVerb(route);
 const later=[...new Set(routes.slice(1).map(r=>r.departure).filter(d=>Date.parse(d)>Date.parse(route.departure)).sort((a,b)=>Date.parse(a)-Date.parse(b)).map(directionsTime))];
 return `<section class="journey-card"><div class="journey-head"><div class="journey-leave"><small>${left>1?`${verb} om ${esc(directionsDuration(left*60))}`:`${verb} nu`}</small><strong>${esc(directionsTime(route.departure))}</strong></div><span class="journey-total">${esc(directionsDuration(route.seconds))}</span></div><p class="journey-meta">Hjemme ${esc(directionsTime(route.arrival))}${later.length?' · senere afgange '+later.map(esc).join(', '):''}</p>${directionsJourneyHTML(route,null,'Hjemme')}<p class="journey-source"><span translate="no">Google Maps</span> · hentet ${esc(directionsTime(data.result.fetchedAt))}</p><div class="journey-actions">${directionsHomeMapsLink()}</div></section>`}
async function directionsHomeNow(id){const event=eventById(id);if(!event)return;
 panel('Hjem',`<p class="event-when">Fra ${esc(event.title)}</p><section class="journey-card"><p class="journey-note" role="status">Finder turen hjem…</p></section>`,'home-now');panelEvent=id;
 let data;try{data=await api('directions-home-now','POST',{eventId:id})}catch(error){data={status:'error',message:error.message}}
 if(panelKind!=='home-now'||panelEvent!==id)return;
 panel('Hjem',`<p class="event-when">Fra ${esc(event.title)}</p>${directionsHomeNowHTML(data)}<div class="actions"><button type="button" class="text-button" id="home-now-back">Tilbage til aftalen</button></div>`,'home-now');
 $('home-now-back').onclick=()=>eventPanel(id)}
function bindDirectionsEntry(root){root.querySelectorAll('[data-directions]').forEach(button=>button.onclick=()=>directionsPanel(button.dataset.directions));root.querySelectorAll('[data-home-now]').forEach(button=>button.onclick=()=>directionsHomeNow(button.dataset.homeNow));directionsScheduleAuto()}
function directionsMapsURL(origin,destination,mode){const url=new URL('https://www.google.com/maps/dir/');url.searchParams.set('api','1');url.searchParams.set('destination',destination.trim());if(origin.trim())url.searchParams.set('origin',origin.trim());url.searchParams.set('travelmode',{TRANSIT:'transit',BICYCLE:'bicycling',WALK:'walking',DRIVE:'driving'}[mode]||'transit');return url.href}
function directionsTime(value){return value?new Date(value).toLocaleTimeString('da-DK',{timeZone:'Europe/Copenhagen',hour:'2-digit',minute:'2-digit',hour12:false}).replace('.',':'):''}
function directionsDuration(seconds){const minutes=Math.ceil(seconds/60);return minutes<60?minutes+' min':Math.floor(minutes/60)+' t'+(minutes%60?' '+minutes%60+' min':'')}
function directionsAccessHTML(access){if(!access)return '';return `<div class="remembered-access"><small>Din faste del af turen</small><strong>Cykl ${esc(directionsDuration(access.seconds))} fra ${esc(access.fromLabel)} til ${esc(access.station)}</strong>${access.departure?`<p>${esc(directionsTime(access.departure))} → ${esc(directionsTime(access.arrival))}</p>`:''}<p class="source-note">Din cykeltid · ${Math.round(access.bufferSeconds/60)} min luft ved stationen før resten af ruten</p><a class="text-button link" target="_blank" rel="noopener noreferrer" href="${esc(directionsMapsURL(access.from,access.station,'BICYCLE'))}">Se cykelruten til stationen</a></div>`}
function directionsArrivalHTML(leg){if(!leg)return '';return `<div class="remembered-access"><small>Din faste del af turen</small><strong>Cykl ${esc(directionsDuration(leg.seconds))} fra ${esc(leg.station)} til ${esc(leg.toLabel)}</strong>${leg.departure?`<p>${esc(directionsTime(leg.departure))} → ${esc(directionsTime(leg.arrival))}</p>`:''}<p class="source-note">Din cykeltid · ${Math.round(leg.bufferSeconds/60)} min ved stationen før cykelturen</p><a class="text-button link" target="_blank" rel="noopener noreferrer" href="${esc(directionsMapsURL(leg.station,leg.to,'BICYCLE'))}">Se cykelruten fra stationen</a></div>`}
function directionsResultsHTML(data){return `<div class="google-directions"><p class="google-attribution" translate="no">Google Maps</p><p class="source-note">Hentet ${esc(directionsTime(data.fetchedAt))}${data.when==='arrival'?' · ønsket ankomst senest '+esc(directionsTime(data.targetTime)):''}</p>${data.routes.map((route,index)=>`<article class="directions-result"><h3>${index?'Alternativ '+(index+1):'Foreslået rute'} · ${esc(directionsDuration(route.seconds))}</h3><p class="directions-times"><strong>Afgang ${esc(directionsTime(route.departure))}</strong><span>Ankomst ${esc(directionsTime(route.arrival))}</span></p><p class="muted">${new Intl.NumberFormat('da-DK',{maximumFractionDigits:1}).format(route.meters/1000)} km</p>${route.conflict?'<p class="connection-error">Du skal tage afsted, før den forrige aftale slutter. Tidsplanen skal justeres.</p>':''}${route.late?'<p class="connection-error">Denne rute ankommer efter den ønskede ankomsttid.</p>':''}${route.estimated?'<p class="source-note">Afgangstiden er beregnet ud fra rejsetiden. Bilruter inkluderer ikke aktuelle trafikoplysninger.</p>':''}${directionsAccessHTML(route.accessLeg)}<ol class="directions-steps">${route.steps.map(step=>`<li><span class="directions-step-mode">${esc(directionsModes[step.mode]||step.mode)}</span>${step.mode==='TRANSIT'?`<strong>${esc(step.line)}${step.headsign?' mod '+esc(step.headsign):''}</strong><p>${esc(directionsTime(step.departure))} · ${esc(step.from)} → ${esc(step.to)} · ${esc(directionsTime(step.arrival))}</p>${step.stops?`<small>${step.stops} stop</small>`:''}`:`<p>${esc(step.instruction||'Fortsæt til næste punkt')}</p><small>${esc(directionsDuration(step.seconds))}${step.meters?' · '+step.meters+' m':''}</small>`}</li>`).join('')}</ol>${directionsArrivalHTML(route.arrivalLeg)}</article>`).join('')}${['BICYCLE','WALK'].includes(data.mode)?'<p class="source-note">Gang- og cykelruter er i beta og kan mangle fortove eller cykelstier.</p>':''}<p class="source-note"><a href="maps-info.html" target="_blank" rel="noopener">Om kortdata og privatliv</a></p></div>`}
async function directionsSettingsPanel(){
 const token=directionsPanelToken=crypto.randomUUID();panel('Hjemmeadresse og rejser','<p class="muted">Henter indstillinger…</p>','directions-settings');
 try{const data=await api('directions-settings');if(directionsPanelToken!==token||panelKind!=='directions-settings')return;
  const s=data.settings;panel('Hjemmeadresse og rejser',`<form id="directions-settings-form"><label for="directions-home">Din hjemmeadresse</label><input id="directions-home" autocomplete="street-address" maxlength="240" placeholder="Vej, nummer, postnummer og by" value="${esc(s.homeAddress)}"><label for="directions-default-mode">Foretrukken transport</label><select id="directions-default-mode">${Object.entries(directionsModes).map(([value,label])=>`<option value="${value}" ${s.mode===value?'selected':''}>${label}</option>`).join('')}</select><p class="source-note">Hjemmeadressen bruges som start og destination på hjemturen. Når aftaler med kendte sluttider ligger højst tre timer fra hinanden, foreslår appen at rejse direkte fra den første aftale til den næste. Du kan altid vælge et andet startsted.</p><label class="checkbox-label"><input id="directions-automatic" type="checkbox" ${s.automatic!==false?'checked':''}>Hent rejsevejledning automatisk</label><p class="source-note">Ruten til næste aftale og ruten i en åbnet aftale hentes automatisk ud fra dine gemte adresser. Højst ${data.dailyLimit} opslag om dagen; nogle reserveres til manuelle opslag.</p><div class="actions"><button class="primary">Gem</button><button type="button" class="text-button" id="directions-settings-back">Tilbage</button></div></form>`,'directions-settings');
  $('directions-settings-back').onclick=settingsPanel;
  $('directions-settings-form').onsubmit=async event=>{event.preventDefault();event.submitter.disabled=true;try{await api('directions-settings','POST',{homeAddress:$('directions-home').value.trim(),mode:$('directions-default-mode').value,automatic:$('directions-automatic').checked});await reload();closePanel();toast('Hjemmeadresse og transportvalg er gemt.')}catch(error){toast(error.message);event.submitter.disabled=false}};
 }catch(error){if(directionsPanelToken===token)toast(error.message)}
}
async function directionsPanel(id,direction='outbound'){
 const event=eventById(id);if(!event)return;const token=directionsPanelToken=crypto.randomUUID();panelEvent=id;
 panel('Rejsevejledning','<p class="muted">Finder aftalens adresse og startsted…</p>','directions');
 try{const context=await api('directions-context&eventId='+encodeURIComponent(id));if(directionsPanelToken!==token||panelKind!=='directions')return;drawDirections(event,context,direction,token)}catch(error){if(directionsPanelToken===token){panel('Rejsevejledning',`<p class="connection-error">${esc(error.message)}</p><button class="secondary" id="directions-retry">Prøv igen</button>`,'directions');$('directions-retry').onclick=()=>directionsPanel(id,direction)}}
}
function drawDirections(event,context,direction,token){
 const home=direction==='home',origin=home?context.destination:context.origin,destination=home?context.homeAddress:context.destination;
 const canEnd=context.end&&new Date(context.end).getTime()>Date.now();
 panel('Rejsevejledning',`<p class="eyebrow">${esc(event.title)} · ${esc(shortDate(event.date))}${event.time?' kl. '+esc(event.time):''}</p><form id="directions-form"><div class="field-grid two"><div><label for="directions-direction">Rejsen</label><select id="directions-direction"><option value="outbound" ${!home?'selected':''}>Til aftalen</option><option value="home" ${home?'selected':''}>Hjem fra aftalen</option></select></div><div><label for="directions-mode">Transport</label><select id="directions-mode">${Object.entries(directionsModes).map(([value,label])=>`<option value="${value}" ${context.mode===value?'selected':''}>${label}</option>`).join('')}</select></div></div><label for="directions-origin-kind">Startsted</label><select id="directions-origin-kind"><option value="auto">${home?'Fra aftalen':context.previous?'Fra forrige aftale: '+esc(context.previous.title):'Hjemmefra'}</option>${!home&&context.previous?'<option value="home">Hjemmefra</option>':''}<option value="current">Min nuværende placering</option><option value="custom">Et andet startsted</option></select><label for="directions-origin">Fra · adresse eller sted</label><input id="directions-origin" maxlength="240" value="${esc(origin)}" placeholder="Din adresse eller nuværende placering"><button type="button" id="directions-location" class="text-button">Brug min placering</button><p id="directions-location-status" class="source-note" role="status"></p><label for="directions-destination">Til · adresse eller sted</label><input id="directions-destination" maxlength="240" required value="${esc(destination)}" placeholder="Vej, nummer og by"><div id="directions-access-note"></div><div id="directions-arrival-note"></div><p id="directions-origin-note" class="source-note">${!home&&context.previous?'Foreslået fra '+esc(context.previous.title)+'. Der er '+context.previous.gapMinutes+' minutter mellem aftalerne. Du kan ændre startstedet.':home?'Destinationen er din gemte hjemmeadresse.':'Brug din hjemmeadresse, eller vælg din nuværende placering.'}</p>${!home&&context.warning?`<p class="connection-error">${esc(context.warning)}</p>`:''}<div class="field-grid two"><div><label for="directions-when">Tidspunkt</label><select id="directions-when">${!home&&context.canArrive?'<option value="arrival">Ankom før aftalen</option>':''}${home&&canEnd?'<option value="end">Når aftalen slutter</option>':''}<option value="now">Tag afsted nu</option></select></div><div id="directions-buffer-field"><label for="directions-buffer">Luft før aftalen (min)</label><input id="directions-buffer" type="number" min="0" max="120" value="10" inputmode="numeric"></div></div>${event.early?`<p class="source-note">Dine ${event.early} minutter før start lægges til ankomstbufferen.</p>`:''}<label class="checkbox-label"><input id="directions-remember" type="checkbox" checked>Husk indtastede adresser og transportvalg</label><div class="actions"><button class="primary" id="directions-fetch" ${context.ready?'':'disabled'}>Hent rejsevejledning</button><a class="secondary link" id="directions-maps" target="_blank" rel="noopener noreferrer">Åbn i Google Maps</a></div><p class="source-note">${context.usedToday} af ${context.dailyLimit} ruteopslag brugt i dag. ${context.automatic?'Ruten hentes automatisk, når adresserne er klar.':'Automatisk hentning er slået fra.'}</p><p class="source-note">Når du åbner Google Maps, kan du justere ankomsttidspunktet dér.</p><div class="actions"><button type="button" id="directions-home-settings" class="text-button">Hjemmeadresse og rejser</button><button type="button" id="directions-back" class="text-button">Tilbage til aftalen</button></div></form><div id="directions-results" aria-live="polite"></div>`,'directions');
 const form=$('directions-form');let busy=false,formDirty=false;
 const originKind=()=>$('directions-origin-kind').value==='auto'?(home?'event':context.originKind):$('directions-origin-kind').value;
 const updateLink=()=>{const dest=$('directions-destination').value.trim(),candidate=home?context.homeAccess:context.originAccess,kind=originKind(),access=$('directions-mode').value==='TRANSIT'&&['event','previous'].includes(kind)&&candidate&&$('directions-origin').value.trim().toLocaleLowerCase('da')===candidate.from.trim().toLocaleLowerCase('da')?candidate:null,arrival=$('directions-mode').value==='TRANSIT'&&!home&&context.destinationAccess&&dest.toLocaleLowerCase('da')===context.destinationAccess.to.trim().toLocaleLowerCase('da')?context.destinationAccess:null;
  $('directions-access-note').innerHTML=directionsAccessHTML(access);$('directions-arrival-note').innerHTML=directionsArrivalHTML(arrival);$('directions-maps').textContent=access||arrival?'Stationsturen i Google Maps':'Åbn i Google Maps';$('directions-maps').href=directionsMapsURL(access?access.station:$('directions-origin').value,arrival?arrival.station:dest,$('directions-mode').value);$('directions-maps').hidden=!dest;$('directions-buffer-field').hidden=$('directions-when').value!=='arrival'};

 form.addEventListener('input',()=>{formDirty=true;if(!busy)$('directions-fetch').disabled=!context.ready;$('directions-results').innerHTML='';updateLink()});
 $('directions-direction').onchange=()=>directionsPanel(event.id,$('directions-direction').value);
 $('directions-origin-kind').onchange=()=>{const type=$('directions-origin-kind').value;$('directions-origin').value=type==='auto'?origin:type==='home'?context.homeAddress:'';$('directions-origin-note').textContent=type==='current'?'Tryk Brug min placering. Google Maps kan også finde den, hvis du vælger Åbn i Google Maps.':type==='custom'?'Skriv det sted, du rejser fra.':type==='auto'&&!home&&context.previous?'Foreslået fra '+context.previous.title+'. Du kan ændre startstedet.':'Kontrollér startstedet, før du henter ruten.';updateLink()};
 $('directions-location').onclick=()=>{if(!navigator.geolocation){toast('Placering understøttes ikke her. Skriv en adresse.');return}$('directions-location').disabled=true;$('directions-location-status').textContent='Finder din placering…';navigator.geolocation.getCurrentPosition(position=>{if(directionsPanelToken!==token||panelKind!=='directions')return;formDirty=true;$('directions-origin-kind').value='current';$('directions-origin').value=position.coords.latitude.toFixed(6)+','+position.coords.longitude.toFixed(6);$('directions-location').disabled=false;$('directions-location-status').textContent='Din placering er klar. Den gemmes ikke som hjemmeadresse.';$('directions-results').innerHTML='';updateLink()},()=>{if(directionsPanelToken!==token||panelKind!=='directions')return;$('directions-location').disabled=false;$('directions-location-status').textContent='Placeringen kunne ikke hentes. Tillad placering, eller skriv din adresse.'},{timeout:10000,maximumAge:60000})};
 $('directions-home-settings').onclick=directionsSettingsPanel;$('directions-back').onclick=()=>eventPanel(event.id);
 form.onsubmit=async submit=>{submit.preventDefault();if(busy)return;formDirty=true;const from=$('directions-origin').value.trim();if(!from){$('directions-origin').focus();toast('Skriv startadressen, eller tryk Brug min placering.');return}busy=true;
  const input={eventId:event.id,origin:from,destination:$('directions-destination').value.trim(),mode:$('directions-mode').value,when:$('directions-when').value,direction,originKind:originKind(),buffer:Number($('directions-buffer').value),remember:$('directions-remember').checked};
  form.querySelectorAll('input,select,button').forEach(control=>control.disabled=true);$('directions-fetch').textContent='Henter fra Google Maps…';$('directions-results').innerHTML='';
  try{const result=await api('directions','POST',input);if(directionsPanelToken!==token||panelKind!=='directions')return;$('directions-results').innerHTML=directionsResultsHTML(result);if(input.remember)await reload()}
  catch(error){if(directionsPanelToken===token&&panelKind==='directions')$('directions-results').innerHTML=`<p class="connection-error">${esc(error.message)}</p>`}
  finally{if(directionsPanelToken===token&&panelKind==='directions'){form.querySelectorAll('input,select,button').forEach(control=>control.disabled=false);$('directions-fetch').textContent='Hent rejsevejledning';busy=false}}
 };
 updateLink();
 if(context.automatic&&context.ready&&origin.trim()&&destination.trim()){
  $('directions-fetch').disabled=true;$('directions-fetch').textContent='Henter automatisk…';
  directionsAutoGet(event,direction).then(data=>{if(directionsPanelToken!==token||panelKind!=='directions'||formDirty)return;
   if(data.status==='ready')$('directions-results').innerHTML=directionsResultsHTML(data.result);else $('directions-results').innerHTML=`<p class="source-note">${esc(data.message||'Udfyld adresserne for at hente ruten.')}</p>`;
  }).finally(()=>{if(directionsPanelToken===token&&panelKind==='directions'&&!busy){$('directions-fetch').disabled=!context.ready;$('directions-fetch').textContent='Opdatér rejsevejledning'}});
 }
}

// Live route display state only: nothing is written to browser storage or the database.
const directionsAutoEntries=new Map();let directionsAutoSignature='',directionsAutoTimer;
function directionsClientPreferences(){return (typeof records==='undefined'?[]:records).find(r=>r.id==='directions-settings')?.payload||{automatic:true}}
function directionsAutoFingerprint(){const rows=typeof records==='undefined'?[]:records;return JSON.stringify([directionsClientPreferences(),rows.filter(r=>r.kind==='place').map(r=>[r.id,r.payload.route?.mode,r.payload.route?.from,r.payload.route?.access,r.payload.route?.bothWays,r.payload.route?.preferRail]).sort((a,b)=>a[0].localeCompare(b[0])),rows.filter(r=>r.kind==='event').map(r=>{const e=r.payload;return [r.id,e.date,e.time,e.end,e.until,e.early,e.travel,e.leave,e.place,e.location,e.ignored,e.calendarMissing]}).sort((a,b)=>a[0].localeCompare(b[0]))])}
// The server keeps one route per appointment and decides when Google is asked (the day before, once in the last hour).
// Asking the server again is free, so the page simply checks back every ten minutes.
function directionsAutoMaxAge(){return 10*60000}
function directionsAutoEntry(id,direction='outbound'){
 const signature=directionsAutoFingerprint();if(signature!==directionsAutoSignature){directionsAutoEntries.clear();directionsAutoSignature=signature}
 const entry=directionsAutoEntries.get(id+'|'+direction);if(entry&&!entry.pending&&Date.now()-entry.at>directionsAutoMaxAge(entry)&&!directionsKeepJourney(entry,direction)){directionsAutoEntries.delete(id+'|'+direction);return null}return entry;
}
// Routes start the day before: a route for Monday, fetched on Saturday, says little and costs a lookup.
function directionsAutoSoon(e){if(!e?.time||e.allDay)return false;const now=directionsNowKey(),tomorrow=new Date(Date.parse(now.slice(0,10)+'T12:00:00Z')+86400000).toISOString().slice(0,10);return e.date+' '+e.time>now&&e.date<=tomorrow}
function directionsKeepJourney(entry,direction='outbound'){
 const data=entry?.data,route=data?.result?.routes?.[0];
 if(direction!=='outbound'||data?.status!=='ready'||data.result?.when!=='arrival'||!route||route.late)return false;
 const now=Date.now(),departure=Date.parse(route.departure),arrival=Date.parse(route.arrival);
 return departure<=now&&now<arrival+30*60000;
}
// Wall-clock "YYYY-MM-DD HH:MM" in Copenhagen, independent of the device's timezone.
function directionsNowKey(){const parts=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Copenhagen',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(Date.now()));const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`}
function directionsPastDeparture(event){
 if(!event?.leave)return false;
 return event.date+' '+event.leave<=directionsNowKey();
}
// The appointment is under way: between its start and its end (or one hour, when the calendar has no end).
function directionsOngoing(e){
 if(!e?.time||e.allDay||e.until)return false;const [h,m]=e.time.split(':').map(Number);
 const end=e.end||String(Math.min(23,h+1)).padStart(2,'0')+':'+String(m).padStart(2,'0');
 const endDay=end<=e.time?new Date(Date.parse(e.date+'T12:00:00Z')+86400000).toISOString().slice(0,10):e.date;
 const now=directionsNowKey();return e.date+' '+e.time<=now&&now<endDay+' '+end;
}
function directionsHomeDefault(e){
 if(!e||(e.place||'').trim()||(e.location||'').trim()||Number(e.travel||0)>0)return false;
 const key='place-'+(String(e.title||'').trim().toLowerCase().replace(/æ/g,'ae').replace(/ø/g,'oe').replace(/å/g,'aa').replace(/é/g,'e').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'ukendt').slice(0,60);
 return !directionsClientPreferences().addresses?.[key];
}
function directionsQuiet(text,event){const leave=event?.leave&&!directionsPastDeparture(event)?`<div class="journey-head"><div class="journey-leave"><small>Planlagt afgang</small><strong>${esc(event.leave)}</strong></div>${event.travel?`<span class="journey-total">${esc(event.travel)} min</span>`:''}</div>`:'';return `${leave}<p class="journey-note">${text}</p>`}
// In a small event card: one line, "Gå 5 min · B-tog · Metro M3 · fremme 17:49", or nothing.
function directionsCompactHTML(id){const entry=directionsAutoEntry(id),route=entry?.data?.status==='ready'?entry.data.result?.routes?.[0]:null;if(!route||route.late)return '';
 const legs=directionsJourney(route).filter(i=>i.mode!=='ARRIVE').map(i=>i.mode==='TRANSIT'?directionsLineName(i.step):i.title.replace(/ til .*$/,''));
 return `<small class="journey-compact">${esc(legs.join(' · '))} · fremme ${esc(directionsTime(route.arrival))}</small>`}
function directionsAutoSummaryHTML(id){const entry=directionsAutoEntry(id),event=typeof eventById==='function'?eventById(id):null;
 if(directionsClientPreferences().automatic===false)return directionsQuiet('Automatisk hentning er slået fra.',event);
 const route=entry?.data?.result?.routes?.[0];
 if(directionsPastDeparture(event)&&(!route||route.late||Date.parse(route.departure)>Date.now()))return directionsQuiet('Planlagt afgang er passeret. Tryk Andre ruter for at regne resten af turen ud.',null);
 if(!entry)return directionsHomeDefault(event)?directionsQuiet('Antaget hjemme · ingen tur.',null):event&&!directionsAutoSoon(event)?directionsQuiet('Turen hentes dagen før. Tryk Andre ruter for at se den nu.',event):directionsQuiet('Turen vises her, når aftalen er den næste.',event);
 if(entry.pending)return directionsQuiet('<span role="status">Finder turen…</span>',event);
 const data=entry.data;if(data?.status!=='ready')return directionsQuiet(esc(data?.message||'Tryk Andre ruter for at vælge adresse og tidspunkt.'),event);
 const from=data.context.previous?'Fra '+data.context.previous.title:'Hjemmefra',retained=directionsKeepJourney(entry);
 return `<div class="journey-head"><div class="journey-leave"><small>${retained?'Planlagt afgang':'Afgang'}</small><strong>${esc(directionsTime(route.departure))}</strong></div><span class="journey-total">${esc(directionsDuration(route.seconds))}</span></div><p class="journey-meta">${esc(from)} · ${retained?'planlagt ankomst':'ankomst'} ${esc(directionsTime(route.arrival))}</p>${route.conflict||route.late?'<p class="connection-error">Der er for lidt tid mellem aftalerne eller til ankomst.</p>':''}${directionsJourneyHTML(route)}<p class="journey-source"><span translate="no">Google Maps</span> · hentet ${esc(directionsTime(data.result.fetchedAt))}${retained?' · den planlagte tur beholdes':''}</p>`;
}
function directionsPaintAuto(id){if(typeof coachJourneyRefresh==='function')coachJourneyRefresh(id);const entry=directionsAutoEntry(id),data=entry?.data,event=typeof eventById==='function'?eventById(id):null,route=data?.result?.routes?.[0];
 const passed=data?.status==='departure-passed'||directionsPastDeparture(event),ready=data?.status==='ready'&&!(passed&&(route.late||Date.parse(route.departure)>Date.now()));
 document.querySelectorAll('[data-auto-summary]').forEach(node=>{if(node.dataset.autoSummary===id)node.innerHTML=node.classList?.contains('compact')?directionsCompactHTML(id):directionsAutoSummaryHTML(id)});
 document.querySelectorAll('[data-auto-legacy],[data-auto-travel-warning]').forEach(node=>{if((node.dataset.autoLegacy||node.dataset.autoTravelWarning)===id)node.hidden=ready||passed});
 document.querySelectorAll('[data-auto-departure]').forEach(node=>{if(node.dataset.autoDeparture!==id)return;if(node.dataset.autoOriginal===undefined)node.dataset.autoOriginal=node.textContent;node.textContent=ready?(directionsKeepJourney(entry)?'Planlagt afgang ':'Afgang ')+directionsTime(route.departure)+(data.context.previous?' · fra '+data.context.previous.title:' · hjemmefra'):passed?'Planlagt afgang'+(event?.leave?' '+event.leave:'')+' er passeret':node.dataset.autoOriginal});
}
function directionsAutoGet(event,direction='outbound'){
 if(directionsClientPreferences().automatic===false)return Promise.resolve({status:'disabled',message:'Automatiske ruter er slået fra.'});
 const old=directionsAutoEntry(event.id,direction);if(old)return old.pending?old.promise:Promise.resolve(old.data);
 const signature=directionsAutoSignature,key=event.id+'|'+direction,entry={pending:true,at:Date.now(),data:null,promise:null};directionsAutoEntries.set(key,entry);if(direction==='outbound')directionsPaintAuto(event.id);
 entry.promise=api('directions-auto','POST',{eventId:event.id,direction}).then(data=>data,error=>({status:'error',message:error.message})).then(data=>{
  if(signature!==directionsAutoFingerprint()||directionsAutoEntries.get(key)!==entry)return {status:'changed',message:'Aftalens oplysninger er ændret.'};
  entry.pending=false;entry.at=Date.now();entry.data=data;if(direction==='outbound')directionsPaintAuto(event.id);return data;
 });return entry.promise;
}
function directionsScheduleAuto(){clearTimeout(directionsAutoTimer);directionsAutoTimer=setTimeout(()=>{
 if(document.hidden||!status.authenticated||directionsClientPreferences().automatic===false)return;
 let event=null;if($('panel').open){if(panelKind!=='event')return;event=eventById(panelEvent)}else{
  if(activeView!=='days'||currentPage<0)return;const key=currentPage>0?pageDays[currentPage-1]:null;
  event=events().find(e=>e.time&&!e.allDay&&(!key||e.date===key)&&e.date<=move(today(),7)&&(e.date>today()||(e.date===today()&&toMinutes(e.time)>nowMinutes())));
 }
 if(event&&directionsAutoSoon(event))directionsAutoGet(event).then(()=>directionsPaintAuto(event.id));
 },80)}
