<?php
require_once __DIR__.'/bootstrap.php';
require_once dirname(__DIR__).'/vendor/autoload.php';
use Minishlink\WebPush\WebPush;
use Minishlink\WebPush\Subscription;
// Specific texts by default (the user asked for them); settings.detailedPush=false keeps the lock screen neutral.
const LEAVE_HEADS_UP=10;
function due_reminders(array $settings,array $days,int $now,array $events=[],int $weekWins=0): array {
 if(empty($settings['notifications']))return [];$jobs=[];$today=date('Y-m-d',$now);$tomorrow=date('Y-m-d',strtotime($today.' +1 day'));$current=$days[$today]??[];$detail=($settings['detailedPush']??true)!==false;
 $open=array_values(array_filter($current['tasks']??[],fn($t)=>empty($t['done'])&&empty($t['waitingFor'])));
 usort($events,fn($a,$b)=>strcmp($a['date'].(($a['time']??'')?:'99'),$b['date'].(($b['time']??'')?:'99')));
 $on=fn($d)=>array_values(array_filter($events,fn($e)=>$e['date']===$d&&!in_array(plan_event_phase($e,$now),['ended','started'],true)));
 $describe=fn($list)=>implode(', ',array_map(function($e)use($now){
  $phase=plan_event_phase($e,$now);
  if($phase==='ongoing')return $e['title'].' er i gang'.(!empty($e['end'])?' til kl. '.$e['end']:'');
  return $e['title'].(!empty($e['time'])?' kl. '.$e['time']:'').($phase==='upcoming'&&!empty($e['leave'])?' (afgang '.$e['leave'].')':'');
 },$list));
 $prep=function($list)use($today,$now,$settings){
  foreach($list as $e){$p=$e['prep']??null;if($p&&plan_item_due($p,$p['date'],$today,minutes(date('H:i',$now)),$settings['evening']??'20:00')&&!empty($p['checklist'][0]))return $p['checklist'][0];}
  return '';
 };
 foreach(['morning'=>'08:00','midday'=>'13:00','evening'=>'20:00'] as $period=>$default){
  $clock=$settings[$period]??$default;if(!preg_match('/^([01]\d|2[0-3]):[0-5]\d$/',$clock))continue;$due=strtotime($today.' '.$clock);if($now<$due||$now-$due>=600)continue;
  if($period==='midday'&&(empty($settings['middayEnabled'])||!$open))continue;
  $todayEvents=$on($today);$tomorrowEvents=$on($tomorrow);
  $body=match($period){
   'morning'=>$detail&&$todayEvents?'I dag: '.$describe($todayEvents).'. Din plan er klar.':($detail&&$open?'Først: '.$open[0]['title'].'. Gør det, mens det er let.':(empty($current['tasks'])?'Hvad skal du i dag? Sig det højt, så lægger jeg planen.':'Din coach har valgt dit første skridt. Åbn og tag det nu.')),
   'midday'=>$detail?'Stadig åbent: '.$open[0]['title'].'. Tag den nu.':'Der er stadig noget åbent. Vælg én ting og gør den nu.',
   // Sunday evening: the week's wins first, as evidence (never a score to keep up).
   default=>($detail&&$weekWins&&(int)date('N',$now)===7?'Denne uge har du klaret '.$weekWins.' ting, selvom det var svært. ':'').($detail&&$tomorrowEvents?'I morgen: '.$describe($tomorrowEvents).'.'.(($firstPrep=$prep($tomorrowEvents))?' '.rtrim($firstPrep,'.').'.':''):'Hvad nåede du i dag, og hvad vil du tage med til i morgen?')};
  $jobs[]=['id'=>$today.'-'.$period.'-'.$clock,'title'=>match($period){'morning'=>'Godmorgen','midday'=>'Halvvejs',default=>'Rund dagen af'},'body'=>$body,'day'=>$today,'period'=>$period,'expiresAt'=>$due+($period==='midday'?1800:7200)];
 }
 if(($settings['taskReminders']??true)===false)return $jobs;
 foreach($days as $date=>$day)foreach($day['tasks']??[] as $task){if(!empty($task['done'])||!empty($task['waitingFor'])||empty($task['id'])||!preg_match('/^([01]\d|2[0-3]):[0-5]\d$/',$task['time']??''))continue;$due=strtotime($date.' '.$task['time']);if($due!==false)$due-=max(0,min(1440,(int)($task['reminderMinutes']??0)))*60;if($due===false||$now<$due||$now-$due>=600)continue;$jobs[]=['id'=>'task-'.$task['id'].'-'.$due,'title'=>$detail?'Kl. '.$task['time']:'Nu','body'=>$detail?$task['title'].'. Gå i gang nu.':'Det er tid til det, du planlagde. Gå i gang nu.','day'=>$date,'period'=>'task','expiresAt'=>$due+600];}
 // Preparation has its own scheduled reminder. The evening summary covers it when both are due together.
 foreach($events as $event){
  $p=$event['prep']??null;if(!$p||!empty($p['done'])||$event['date']<$today)continue;
  $time=clock((string)($p['time']??''))?:(clock((string)($settings['evening']??''))?:'20:00');$due=strtotime($p['date'].' '.$time);
  if($due===false||$now<$due||$now-$due>=600)continue;
  if($event['date']===$tomorrow&&array_filter($jobs,fn($j)=>$j['period']==='evening'))continue;
  $jobs[]=['id'=>'prep-'.$event['id'].'-'.$due,'title'=>$detail?$p['title']:'Tid til forberedelse','body'=>$detail?implode(' · ',$p['checklist']):'Dit planlagte punkt er klar. Åbn appen.','day'=>$p['date'],'period'=>'prep','expiresAt'=>$due+600];
 }
 // At home, or without a usable route, remind before the appointment starts.
 foreach($events as $event){
  if(!empty($event['leave'])||!empty($event['reminderDeparture'])||!empty($event['allDay'])||$event['date']!==$today||empty($event['time']))continue;
  $due=strtotime($today.' '.$event['time'])-LEAVE_HEADS_UP*60;if($now<$due||$now-$due>=600)continue;
  $jobs[]=['id'=>'event-'.$event['id'].'-'.$today.'-'.$event['time'],'title'=>$detail?$event['title']:'Om lidt','body'=>$detail?'Kl. '.$event['time'].' · '.$event['title'].'.':'Din næste aftale starter om lidt. Åbn appen.','day'=>$today,'period'=>'event','expiresAt'=>$due+600,'eventId'=>$event['id']];
 }
 // End of the day: next departures home from the stop near the place, 15 minutes before the usual time.
 foreach($events as $event){if($event['date']!==$today||!function_exists('place_route')||!($route=place_route(event_place($event))))continue;$due=strtotime($today.' '.home_time($event,$route))-15*60;if($now<$due||$now-$due>=600)continue;$way=way_home($event,$now);$jobs[]=['id'=>'home-'.$event['id'].'-'.$today,'title'=>$detail?'Snart hjem fra '.event_place($event):'Snart fri','body'=>$detail?way_home_text($event,$way):'Dagen er ved at være omme. Åbn appen for vejen hjem.','day'=>$today,'period'=>'home','expiresAt'=>$due+600,'eventId'=>$event['id']];}
 // "Time to go": a heads-up before the calculated departure.
 foreach($events as $event){
  $departure=$event['reminderDeparture']??(!empty($event['leave'])?strtotime($event['date'].' '.$event['leave']):null);
  if(!$departure||!empty($event['allDay']))continue;
  $due=$departure-LEAVE_HEADS_UP*60;if($now<$due||$now>=$departure)continue;
  $body='Om lidt skal du afsted. Åbn appen.';
  if($detail)$body=!empty($event['reminderRoute'])?reminder_route_body($event['reminderRoute']):'Planlagt afgang kl. '.date('H:i',$departure).' til '.$event['title'].'.';
  $jobs[]=['id'=>'leave-'.$event['id'].'-'.$event['date'],'title'=>$detail?$event['title']:'Snart afsted','body'=>$body,'day'=>$event['date'],'period'=>'leave','expiresAt'=>$departure,'eventId'=>$event['id']];
 }
 return $jobs;
}
// Prepare routes in the worker, even when the app has not been opened. The shared route cache controls refreshes.
function reminder_route_events(array $events,int $now,?callable $fetch=null): array {
 $today=date('Y-m-d',$now);$tomorrow=shift_date($today,1);$settings=directions_settings();
 if(!$settings['automatic'])return $events;
 foreach($events as &$event){
  if($event['date']<$today||$event['date']>$tomorrow||!empty($event['allDay'])||empty($event['time'])||event_home_default($event,$settings))continue;
  if(directions_start($event)<=$now)continue;
  $context=directions_context($event,$now);$cached=directions_cache_get($event['id'],$now);
  if($cached&&$cached['sig']===directions_cache_sig($event,$context)&&!empty($cached['result']['routes'][0])&&empty($cached['result']['routes'][0]['late'])){
   $event['reminderRoute']=$cached['result']['routes'][0];$event['reminderDeparture']=strtotime($event['reminderRoute']['departure']);
   if($event['reminderDeparture']<=$now)continue;
  }
  $retryId='reminder-route-'.$event['id'];$q=db()->prepare('SELECT updated FROM records WHERE id=?');$q->execute([$retryId]);
  if(($last=$q->fetchColumn())!==false&&$now-(int)$last<300)continue;
  try{
   $auto=directions_automatic($event,'outbound',$fetch,$now);
   $route=$auto['status']==='ready'?($auto['result']['routes'][0]??null):null;
   if($route&&empty($route['late'])){
    $event['reminderDeparture']=strtotime($route['departure']);$event['reminderRoute']=$route;
    db()->prepare('DELETE FROM records WHERE id=?')->execute([$retryId]);
   }
  }catch(Throwable $error){
   db()->prepare("INSERT INTO records VALUES(?,'reminder-route-error',?,'{}',?) ON CONFLICT(id) DO UPDATE SET updated=excluded.updated")->execute([$retryId,$event['date'],$now]);
   error_log('Reminder route failed '.json_encode(['eventId'=>$event['id'],'error'=>get_class($error)]));
  }
 }unset($event);
 db()->prepare("DELETE FROM records WHERE kind='reminder-route-error' AND day<?")->execute([$today]);
 return $events;
}
function reminder_route_body(array $route): string {
 $first=directions_first_line($route);$verb=($route['steps'][0]['mode']??'WALK')==='BICYCLE'||!empty($route['accessLeg'])?'Cykl':(($route['steps'][0]['mode']??'')==='DRIVE'?'Kør':'Gå');
 return $verb.' kl. '.date('H:i',strtotime($route['departure'])).($first!==''?' · '.$first:'').'.';
}
// "Gå kl. 17:16 · B-tog mod Farum kl. 17:21 fra Sydby St." Falls back to the planned time when no route is available.
function reminder_leave_body(array $events,array $job,?callable $fetch=null,?int $now=null): ?string {
 foreach($events as $event){if(($event['id']??'')!==($job['eventId']??''))continue;
  try{$auto=directions_automatic($event,'outbound',$fetch,$now);}catch(Throwable){return null;}
  $route=$auto['status']==='ready'?($auto['result']['routes'][0]??null):null;if(!$route||!empty($route['late']))return null;
  return reminder_route_body($route);
 }
 return null;
}
// Keep provider acceptance separate from attempts. Old delivery rows continue to suppress duplicates.
function send_reminder_jobs(array $jobs,array $subscriptions,?WebPush $push=null,?int $now=null): array {
 $clock=$now;$now??=time();$queued=0;$sent=0;$failed=0;
 if(!$jobs||!$subscriptions)return ['ok'=>true,'queued'=>0,'sent'=>0,'failed'=>0,'subscribedDevices'=>count($subscriptions)];
 $db=db();$db->exec('CREATE TABLE IF NOT EXISTS reminder_attempts (id TEXT PRIMARY KEY, job_id TEXT NOT NULL, device TEXT NOT NULL, attempted INTEGER NOT NULL, attempts INTEGER NOT NULL, status TEXT NOT NULL, http_status INTEGER, next_attempt INTEGER NOT NULL)');
 $push??=new WebPush(['VAPID'=>[
  'subject'=>getenv('VAPID_SUBJECT')?:'mailto:hello@example.com',
  'publicKey'=>getenv('VAPID_PUBLIC_KEY'),'privateKey'=>getenv('VAPID_PRIVATE_KEY')
 ]],['urgency'=>'high'],15);
 foreach($jobs as $job)foreach($subscriptions as $sub){
  $now=$clock??time();
  $ttl=$job['expiresAt']-$now;if($ttl<=0)continue;
  $device=hash('sha256',$sub['endpoint']);$id=$job['id'].'-'.$device;
  $q=$db->prepare('SELECT 1 FROM deliveries WHERE id=?');$q->execute([$id]);if($q->fetchColumn())continue;
  // A route refresh can change the departure. One accepted heads-up per appointment and device still suffices.
  if(in_array($job['period'],['leave','event'],true)){
   $q=$db->prepare('SELECT 1 FROM deliveries WHERE id LIKE ? OR id LIKE ? LIMIT 1');
   $q->execute(['leave-'.$job['eventId'].'-%-'.$device,'event-'.$job['eventId'].'-%-'.$device]);if($q->fetchColumn())continue;
  }
  $q=$db->prepare('SELECT * FROM reminder_attempts WHERE id=?');$q->execute([$id]);$previous=$q->fetch(PDO::FETCH_ASSOC);
  if($previous&&($previous['status']==='failed'||$previous['status']==='accepted'||(int)$previous['attempts']>=4||(int)$previous['next_attempt']>$now))continue;
  $attempts=(int)($previous['attempts']??0)+1;
  $q=$db->prepare("INSERT INTO reminder_attempts VALUES(?,?,?,?,?,'pending',NULL,?) ON CONFLICT(id) DO UPDATE SET attempted=excluded.attempted,attempts=excluded.attempts,status='pending',http_status=NULL,next_attempt=excluded.next_attempt");
  $q->execute([$id,$job['id'],$device,$now,$attempts,$now+60]);
  $queued++;$code=null;$accepted=false;$expired=false;$retryAfter=0;
  try{
   $report=$push->sendOneNotification(Subscription::create(json_decode($sub['payload'],true,512,JSON_THROW_ON_ERROR)),json_encode($job,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR),['TTL'=>$ttl,'urgency'=>'high','topic'=>substr(hash('sha256',$job['id']),0,32)]);
   $accepted=$report->isSuccess();$expired=$report->isSubscriptionExpired();$response=$report->getResponse();$code=$response?->getStatusCode();
   $retryHeader=$response?->getHeaderLine('Retry-After')??'';
   if($retryHeader!=='')$retryAfter=ctype_digit($retryHeader)?(int)$retryHeader:max(0,(strtotime($retryHeader)?:$now)-$now);
  }catch(Throwable $error){
   // Invalid local subscription data cannot recover on a retry. Transport failures produce a report above.
   $code=400;
   error_log('Reminder request failed '.json_encode(['jobId'=>$job['id'],'error'=>get_class($error)]));
  }
  $status='failed';$next=0;
  if($accepted){
   $db->prepare('INSERT OR IGNORE INTO deliveries VALUES(?,?)')->execute([$id,$now]);$sent++;$status='accepted';
  }else{
   $failed++;$next=$now+max(60*2**($attempts-1),$retryAfter);
   if(($code===null||in_array($code,[408,425,429],true)||$code>=500)&&$attempts<4&&$next<$job['expiresAt'])$status='retry';
   if($expired)$db->prepare('DELETE FROM subscriptions WHERE endpoint=?')->execute([$sub['endpoint']]);
  }
  $db->prepare('UPDATE reminder_attempts SET status=?,http_status=?,next_attempt=? WHERE id=?')->execute([$status,$code,$next,$id]);
  error_log('Reminder delivery '.json_encode(['jobId'=>$job['id'],'period'=>$job['period'],'device'=>substr($device,0,12),'status'=>$status,'httpStatus'=>$code,'attempt'=>$attempts,'expiresAt'=>$job['expiresAt']]));
 }
 return ['ok'=>$failed===0,'queued'=>$queued,'sent'=>$sent,'failed'=>$failed,'subscribedDevices'=>count($subscriptions)];
}
function run_reminders(?WebPush $push=null,?callable $routeFetch=null,?int $at=null): array {
 $lock=fopen(data_directory().'/reminders.lock','c');if(!$lock||!flock($lock,LOCK_EX|LOCK_NB))return ['ok'=>true,'skipped'=>'already_running'];
 try {
  if(!getenv('VAPID_PUBLIC_KEY')||!getenv('VAPID_PRIVATE_KEY'))return ['ok'=>true,'queued'=>0,'reason'=>'push_not_configured'];
  $q=db()->prepare('SELECT payload FROM records WHERE id=?');$q->execute(['settings']);$settings=json_decode($q->fetchColumn()?:'{}',true);
  $subscriptions=db()->query('SELECT * FROM subscriptions')->fetchAll(PDO::FETCH_ASSOC);
  if(empty($settings['notifications'])||!$subscriptions)return ['ok'=>true,'queued'=>0,'reason'=>'notifications_disabled_or_no_devices'];
  if(getenv('BRIDGE_USERNAME'))calendar_data();
  ensure_series();
  $days=[];foreach(db()->query("SELECT day,payload FROM records WHERE kind='day'")->fetchAll(PDO::FETCH_ASSOC) as $r)$days[$r['day']]=json_decode($r['payload'],true);
  $events=[];foreach(db()->query("SELECT payload FROM records WHERE kind='event' AND day>=date('now','-1 day')")->fetchAll(PDO::FETCH_COLUMN) as $p)$events[]=json_decode($p,true);
  $rules=calendar_rules();$events=array_values(array_filter($events,fn($e)=>!event_is_ignored($e,$rules)));
  // Send already-due appointments first. A slow route provider must not hold back a 06:50 training push.
  $now=$at??time();$wins=wins_count(date('Y-m-d',strtotime('monday this week')),date('Y-m-d'));
  $initial=due_reminders($settings,$days,$now,$events,$wins);
  $homeEvents=array_column(array_filter($events,fn($event)=>event_home_default($event)),'id');
  $immediate=array_filter($initial,fn($job)=>!in_array($job['period'],['leave','event'],true)||($job['period']==='event'&&in_array($job['eventId'],$homeEvents,true)));
  $result=send_reminder_jobs(array_values($immediate),$subscriptions,$push,$at);
  if(($settings['taskReminders']??true)!==false)$events=reminder_route_events($events,$at??time(),$routeFetch);
  $jobs=due_reminders($settings,$days,$at??time(),$events,$wins);
  $later=send_reminder_jobs($jobs,$subscriptions,$push,$at);
  foreach(['queued','sent','failed'] as $key)$result[$key]+=$later[$key];$result['ok']=$result['failed']===0;
  return $result;
 }finally{flock($lock,LOCK_UN);fclose($lock);}
}
if(PHP_SAPI==='cli'&&realpath($_SERVER['SCRIPT_FILENAME']??'')===__FILE__){try{$result=run_reminders();echo json_encode($result).PHP_EOL;if(empty($result['ok']))exit(1);}catch(Throwable $e){error_log('Reminder failed: '.get_class($e));exit(1);}}
