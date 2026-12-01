<?php
declare(strict_types=1);
// Weekly home routines (shopping, laundry, cleaning) for one person. Each appears once a week as an ordinary to-do.
// They are meant to be a fixed rhythm, not a debt: a missed one is shown for two more days and then lets go until next week.

const ROUTINES=[
 'shop'=>['title'=>'Køb ind','weekday'=>6,'note'=>'Åbn Indkøb for at se din liste.'],
 'wash'=>['title'=>'Vask tøj','weekday'=>7,'note'=>'Én maskine er nok.'],
 'clean'=>['title'=>'Gør rent','weekday'=>3,'note'=>'20 minutter. Stop, når tiden er gået.'],
];
// Cleaning alternates, so each area comes round every second week.
const CLEANING=['Gør rent: bad og toilet','Gør rent: støvsug'];
const ROUTINE_BUSY=3;
const ROUTINE_GRACE=2;

function routine_settings(): array {
 $saved=setting('routines',[]);$out=[];
 foreach(ROUTINES as $id=>$r){$s=is_array($saved[$id]??null)?$saved[$id]:[];$out[$id]=['on'=>($s['on']??true)!==false,'weekday'=>max(1,min(7,(int)($s['weekday']??$r['weekday'])))];}
 return $out;
}
function routine_title(string $id,string $date): string {return $id==='clean'?CLEANING[(int)date('W',strtotime($date))%2]:ROUTINES[$id]['title'];}
// A day is busy with three or more appointments, and off limits while the user is away on a trip.
function routine_day_load(string $date,array $events): ?int {
 $count=0;foreach($events as $e){if(!empty($e['until'])&&$e['date']<=$date&&$e['until']>=$date)return null;if($e['date']===$date)$count++;}
 return $count;
}
// Adds this week's routines to the coming seven days. Each routine is placed once per ISO week; ticking it off, moving it or removing it is final for that week.
function ensure_routines(?string $today=null): int {
 $today??=date('Y-m-d');$db=db();$added=0;
 $q=$db->prepare("SELECT payload FROM records WHERE id='routine-log'");$q->execute();$log=json_decode($q->fetchColumn()?:'{}',true)['placed']??[];
 $events=event_all(shift_date($today,-30),shift_date($today,9));
 foreach(routine_settings() as $id=>$s){
  if(!$s['on'])continue;
  for($i=0;$i<7;$i++){
   $date=shift_date($today,$i);if((int)date('N',strtotime($date))!==$s['weekday'])continue;
   $key=$id.'-'.date('o-\WW',strtotime($date));if(in_array($key,$log,true))break;
   $log[]=$key;$load=routine_day_load($date,$events);
   if($load===null)break; // away: skip this week without making it up later
   $target=$date;
   if($load>=ROUTINE_BUSY)foreach([1,2] as $step){$other=routine_day_load(shift_date($date,$step),$events);if($other!==null&&$other<ROUTINE_BUSY){$target=shift_date($date,$step);break;}}
   $q=$db->prepare('SELECT payload FROM records WHERE id=?');$q->execute(['day-'.$target]);$data=json_decode($q->fetchColumn()?:'{"tasks":[]}',true);$data['tasks']??=[];
   $data['tasks'][]=['id'=>'routine-'.$key,'title'=>routine_title($id,$date),'time'=>'','note'=>$target===$date?ROUTINES[$id]['note']:'Flyttet fra '.WEEKDAYS[(int)date('N',strtotime($date))].', som er travl.','done'=>false,'routine'=>$id];
   $q=$db->prepare('INSERT INTO records VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated=excluded.updated');$q->execute(['day-'.$target,'day',$target,json_encode($data,JSON_UNESCAPED_UNICODE),time()]);
   $added++;break;
  }
 }
 $q=$db->prepare('INSERT INTO records VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated=excluded.updated');$q->execute(['routine-log','routine-log','',json_encode(['placed'=>array_slice($log,-60)]),time()]);
 return $added;
}
// A routine that was not done stops counting after the grace days, so it never becomes "IKKE NÅET" for the coach.
function routine_expired(array $task,string $taskDay,string $today): bool {return !empty($task['routine'])&&empty($task['done'])&&$taskDay<shift_date($today,-ROUTINE_GRACE);}
