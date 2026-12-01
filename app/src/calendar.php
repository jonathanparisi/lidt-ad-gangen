<?php
declare(strict_types=1);

// Calendar identity is separate from dates/titles. Local records keep their IDs and personal settings.
function calendar_topic(string $text): string {
 $text=mb_strtolower(trim($text));
 $text=preg_replace('/\b(arbejde|hos|som konsulent|optage|konsultation)\b/u',' ',$text);
 $text=preg_replace('/[^\pL\pN]+/u','',$text);
 return $text;
}
function calendar_local(array $source): array {
 $zone=new DateTimeZone('Europe/Copenhagen');$start=(new DateTimeImmutable($source['start']))->setTimezone($zone);$end=(new DateTimeImmutable($source['end']))->setTimezone($zone);
 $last=$end>$start?$end->modify('-1 second')->format('Y-m-d'):$start->format('Y-m-d');
 return ['title'=>trim($source['title']),'date'=>$start->format('Y-m-d'),'time'=>empty($source['allDay'])?$start->format('H:i'):'','end'=>empty($source['allDay'])?$end->format('H:i'):'','until'=>$last>$start->format('Y-m-d')?$last:'','allDay'=>!empty($source['allDay']),'calendar'=>$source['calendar'],'location'=>$source['location']??'','originalStart'=>$source['start'],'originalEnd'=>$source['end'],'includedMeals'=>$source['includedMeals']??[]];
}
function calendar_ref(array $source): array {
 return ['id'=>$source['id'],'key'=>$source['occurrenceKey']??$source['id'],'seriesKey'=>$source['seriesKey']??'','recurring'=>!empty($source['recurring']),'calendarId'=>$source['calendarId']??''];
}
function calendar_rules(): array {return array_map(fn($p)=>json_decode($p,true),db()->query("SELECT payload FROM records WHERE kind='calendar-rule'")->fetchAll(PDO::FETCH_COLUMN));}
function event_is_ignored(array $event,?array $rules=null): bool {
 if(!empty($event['calendarMissing']))return true;
 foreach($rules??calendar_rules() as $rule){if($rule['scope']==='event'&&$rule['key']===$event['id'])return true;if($rule['scope']==='series'){
  if($rule['key']===$event['id']||(!empty($event['series'])&&$rule['key']===$event['series']))return true;
  foreach($event['calendarRefs']??[] as $ref)if($ref['seriesKey']&&$rule['key']===$ref['seriesKey'])return true;
 }}return false;
}
function calendar_ignore(string $id,string $scope,bool $hidden): void {
 $event=event_get($id);if(!$event)throw new AiException('Aftalen findes ikke.',404);
 if(!in_array($scope,['event','series'],true))throw new AiException('Vælg én aftale eller hele serien.',400);
 $keys=$scope==='event'?[$id]:array_values(array_unique(array_filter(array_merge(!empty($event['series'])?[$event['series']]:[],array_column(array_filter($event['calendarRefs']??[],fn($r)=>!empty($r['recurring'])),'seriesKey')))));
 if(!$keys)throw new AiException('Aftalen er ikke en gentagen serie.',400);
 foreach($keys as $key){$ruleId='calendar-rule-'.hash('sha256',$scope.'|'.$key);if($hidden){$payload=['id'=>$ruleId,'eventId'=>$id,'key'=>$key,'scope'=>$scope,'title'=>$event['title'],'calendar'=>$event['calendar']??'Lidt','date'=>$event['date']];db()->prepare('INSERT INTO records VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated=excluded.updated')->execute([$ruleId,'calendar-rule','',json_encode($payload,JSON_UNESCAPED_UNICODE),time()]);}else{db()->prepare("DELETE FROM records WHERE id=? AND kind='calendar-rule'")->execute([$ruleId]);}}
 // A saved nudge may mention the event that was just hidden/restored.
 db()->exec("DELETE FROM records WHERE kind='nudge'");
}
function calendar_restore(string $ruleId): void {
 $q=db()->prepare("SELECT payload FROM records WHERE id=? AND kind='calendar-rule'");$q->execute([$ruleId]);$rule=json_decode($q->fetchColumn()?:'null',true);if(!$rule)throw new AiException('Den skjulte aftale findes ikke.',404);
 calendar_ignore($rule['eventId'],$rule['scope'],false);
}
function calendar_reconcile(array $data): void {
 if(!isset($data['events'])||!is_array($data['events']))return;
 // lastSync changes on every bridge sync; only the content decides whether there is anything to reconcile.
 $fingerprint=hash('sha256',json_encode(array_diff_key($data,['lastSync'=>1])));$db=db();
 $q=$db->prepare("SELECT payload FROM records WHERE id='calendar-sync'");$q->execute();$previous=$q->fetchColumn();$q->closeCursor();if((json_decode($previous?:'{}',true)['fingerprint']??'')===$fingerprint)return;
 // Reserve the writer before reading: a deferred WAL snapshot cannot be upgraded after another writer commits.
 $db->exec('BEGIN IMMEDIATE');
 try {
  $q=$db->prepare("SELECT payload FROM records WHERE id='calendar-sync'");$q->execute();$previous=$q->fetchColumn();$q->closeCursor();if((json_decode($previous?:'{}',true)['fingerprint']??'')===$fingerprint){$db->exec('COMMIT');return;}
  $rows=$db->query("SELECT payload FROM records WHERE kind='event'")->fetchAll(PDO::FETCH_COLUMN);$all=array_map(fn($p)=>json_decode($p,true),$rows);
  $groups=[];foreach($data['events'] as $source){$local=calendar_local($source);$topic=calendar_topic($local['title']);$key=$local['originalStart'].'|'.$local['originalEnd'].'|'.(int)$local['allDay'].'|'.$topic;$groups[$key][]=$source;}
  $seen=[];$topics=[];$matched=0;$created=0;$archived=0;
  foreach($groups as $sources){$source=$sources[0];$local=calendar_local($source);$topic=calendar_topic($local['title']);$topics[$topic]=true;$refs=array_map('calendar_ref',$sources);$refKeys=array_column($refs,'key');$sourceIds=array_column($refs,'id');
   $linked=array_values(array_filter($all,fn($e)=>!empty($e['external'])&&(array_intersect($refKeys,array_column($e['calendarRefs']??[],'key'))||array_intersect($sourceIds,array_column($e['calendarRefs']??[],'id')))));
   $candidates=array_values(array_filter($all,fn($e)=>empty($e['external'])&&!in_array($e['id'],$seen,true)&&calendar_topic($e['title'])===$topic&&$e['date']===$local['date']));
   // Multiple genuinely separate appointments on a day need an exact time to disambiguate.
   if(count($candidates)>1)$candidates=array_values(array_filter($candidates,fn($e)=>$e['time']===$local['time']));
   $existing=$linked[0]??(count($candidates)===1?$candidates[0]:null);
   $templates=array_values(array_filter($all,fn($e)=>calendar_topic($e['title'])===$topic));usort($templates,fn($a,$b)=>(4*(int)!empty($b['concerns'])+2*(int)!empty($b['prep'])+(int)!empty($b['note']))<=>(4*(int)!empty($a['concerns'])+2*(int)!empty($a['prep'])+(int)!empty($a['note']))?:strcmp($b['date'],$a['date']));
   $template=$templates[0]??[];
   if(!$existing){$existing=$template;unset($existing['id'],$existing['outcome'],$existing['series'],$existing['paused'],$existing['keep'],$existing['askLater']);$existing['created']=time();$created++;}else{$matched++;}
   $event=array_replace($existing,$local,['external'=>true,'calendarRefs'=>$refs,'calendarMissing'=>false]);
   if(empty($event['place'])){foreach(places_all() as $place)if(calendar_topic($place['name'])===$topic){$event['place']=$place['name'];break;}$event['place']=$event['place']??($source['location']??'');}
   if(!empty($event['prep'])){if($event['prep']['date']!==shift_date($local['date'],-1))$event['prep']['done']=false;$event['prep']['date']=shift_date($local['date'],-1);}
   $saved=event_save($event,true);$seen[]=$saved['id'];
   // Keep merged records as history; nothing personal is deleted.
   foreach(array_merge(array_slice($linked,1),count($candidates)===1?$candidates:[]) as $duplicate)if($duplicate['id']!==$saved['id']){$duplicate['mergedInto']=$saved['id'];$db->prepare("UPDATE records SET kind='event-calendar-history',payload=? WHERE id=?")->execute([json_encode($duplicate,JSON_UNESCAPED_UNICODE),$duplicate['id']]);$archived++;}
  }
  $healthy=empty($data['errors'])&&empty($data['notSynced'])&&($data['nextOffset']??null)===null;
  if($healthy){
   $from=$data['from']??date('Y-m-d');$to=$data['to']??shift_date($from,30);
   foreach($all as $event)if((($event['until']??'')?:$event['date'])>=$from&&$event['date']<$to&&!in_array($event['id'],$seen,true)){
    if(!empty($event['external'])){$event['calendarMissing']=true;event_save($event,true);}
    elseif(!empty($event['series'])&&isset($topics[calendar_topic($event['title'])])){$db->prepare("UPDATE records SET kind='event-calendar-history' WHERE id=? AND kind='event'")->execute([$event['id']]);$archived++;}
   }
   foreach($db->query("SELECT payload FROM records WHERE kind='series'")->fetchAll(PDO::FETCH_COLUMN) as $raw){$series=json_decode($raw,true);if(isset($topics[calendar_topic($series['title'])])){$series['calendarManaged']=true;$series['calendarRefs']=array_map('calendar_ref',array_values(array_filter($data['events'],fn($source)=>calendar_topic($source['title'])===calendar_topic($series['title']))));series_save($series);}}
  }
  $payload=['fingerprint'=>$fingerprint,'matched'=>$matched,'created'=>$created,'archived'=>$archived,'at'=>gmdate('c')];$db->prepare("INSERT INTO records VALUES('calendar-sync','calendar-sync','',?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated=excluded.updated")->execute([json_encode($payload),time()]);$db->exec('COMMIT');
  // No nudge deletion here: the coach's hash covers the reconciled plan, so a real calendar change already makes a new message.
 }catch(Throwable $error){$db->exec('ROLLBACK');throw $error;}
}
function calendar_present(array $raw): array {
 calendar_reconcile($raw);$events=[];$rules=calendar_rules();
 foreach(db()->query("SELECT payload FROM records WHERE kind='event'")->fetchAll(PDO::FETCH_COLUMN) as $payload){$e=json_decode($payload,true);if(empty($e['external'])||event_is_ignored($e,$rules))continue;if($e['date']>=($raw['to']??'9999')||($e['until']?:$e['date'])<($raw['from']??date('Y-m-d')))continue;$e['start']=$e['originalStart'];$e['endTime']=$e['end'];$e['end']=$e['originalEnd'];$events[]=$e;}
 usort($events,fn($a,$b)=>strcmp($a['start'],$b['start']));$raw['events']=$events;$raw['visibleTotal']=count($events);$raw['ignored']=calendar_rules();return $raw;
}
