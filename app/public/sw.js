self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));

function expired(data){
 return data?.expiresAt?Date.now()>=data.expiresAt*1000:['home','event','leave'].includes(data?.period);
}
async function showReminder(data){
 const registration=self.registration;
 try{
  for(const notice of await registration.getNotifications()){
   if(expired(notice.data))notice.close();
  }
 }catch{/* Some browsers do not expose previously displayed notifications. */}
 const fresh=!expired(data);
 await registration.showNotification(fresh&&data.title||'Lidt ad gangen',{
  body:fresh&&data.body||'Dit overblik er klar i appen.',
  icon:'icon-192.png?v=stones-20261006',tag:fresh?data.id||'checkin-'+data.period:'checkin-overview',
  data:fresh?{period:data.period,day:data.day,eventId:data.eventId,expiresAt:data.expiresAt}:{period:'overview'}
 });
}
self.addEventListener('push',event=>{
 let data={};try{data=event.data.json()||{}}catch{}
 event.waitUntil(showReminder(data));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{
  const data=expired(event.notification.data)?{period:'overview'}:event.notification.data||{};
  const windows=await self.clients.matchAll({type:'window'});
  if(windows.length){
   await windows[0].focus();windows[0].postMessage({type:'checkin',...data});return;
  }
  const url=new URL('./',self.registration.scope);
  url.searchParams.set('checkin',data.period||'overview');
  if(data.eventId)url.searchParams.set('event',data.eventId);
  if(data.expiresAt)url.searchParams.set('expires',data.expiresAt);
  await self.clients.openWindow(url.href);
 })());
});
