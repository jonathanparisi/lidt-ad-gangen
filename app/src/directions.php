<?php
declare(strict_types=1);

const DIRECTIONS_MODES=['TRANSIT','BICYCLE','WALK','DRIVE'];
function directions_ready(): bool {return trim((string)getenv('GOOGLE_MAPS_API_KEY'))!=='';}
function directions_address(mixed $value): string {if(!is_string($value))throw new AiException('Skriv en adresse eller et sted.',400);return trim(mb_substr(preg_replace('/\s+/u',' ',strip_tags($value)),0,240));}
function directions_settings(): array {
 $q=db()->query("SELECT payload FROM records WHERE id='directions-settings' AND kind='settings'");$value=json_decode($q->fetchColumn()?:'{}',true);
 return array_replace(['homeAddress'=>'','mode'=>'TRANSIT','addresses'=>[],'automatic'=>true],$value);
}
function directions_settings_save(array $input): array {
 $settings=directions_settings();
 if(array_key_exists('homeAddress',$input))$settings['homeAddress']=directions_address($input['homeAddress']);
 if(array_key_exists('mode',$input)){if(!in_array($input['mode'],DIRECTIONS_MODES,true))throw new AiException('Vælg en transportform.',400);$settings['mode']=$input['mode'];}
 if(array_key_exists('automatic',$input)){if(!is_bool($input['automatic']))throw new AiException('Vælg om ruter skal hentes automatisk.',400);$settings['automatic']=$input['automatic'];}
 if(isset($input['addresses']))$settings['addresses']=$input['addresses'];
 db()->prepare("INSERT INTO records VALUES('directions-settings','settings','',?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated=excluded.updated")->execute([json_encode($settings,JSON_UNESCAPED_UNICODE),time()]);return $settings;
}
function directions_destination(array $event,?array $settings=null): string {
 $settings??=directions_settings();return event_home_default($event,$settings)?$settings['homeAddress']:(string)($settings['addresses'][place_id(event_place($event))]??(trim($event['location']??'')?:event_place($event)));
}
// The user's fixed cycle leg is applied only when departing that event's place.
function directions_access_leg(array $event,?array $settings=null): ?array {
 $route=place_route(event_place($event));if(!$route||($route['mode']??'')!=='cykel'||empty($route['from'])||($route['access']??0)<=0)return null;
 return ['mode'=>'BICYCLE','source'=>'user','from'=>directions_destination($event,$settings),'fromLabel'=>event_place($event),'station'=>$route['from'],'seconds'=>(int)$route['access']*60,'bufferSeconds'=>TRANSIT_BUFFER*60,'preferRail'=>!empty($route['preferRail'])];
}
function directions_apply_access(array $route,array $access,?int $previousEnd): array {
 $stationStart=strtotime($route['departure']);$extra=$access['seconds']+$access['bufferSeconds'];$departure=$stationStart-$extra;
 $route['accessLeg']=$access+['departure'=>gmdate('c',$departure),'arrival'=>gmdate('c',$stationStart-$access['bufferSeconds']),'stationReady'=>gmdate('c',$stationStart)];
 $route['departure']=gmdate('c',$departure);$route['seconds']=max($route['seconds']+$extra,strtotime($route['arrival'])-$departure);$route['conflict']=$previousEnd!==null&&$departure<$previousEnd;return $route;
}
function directions_arrival_leg(array $event,?array $settings=null): ?array {
 $route=place_route(event_place($event));if(empty($route['bothWays']))return null;$leg=directions_access_leg($event,$settings);if(!$leg)return null;
 return ['mode'=>'BICYCLE','source'=>'user','from'=>$leg['station'],'station'=>$leg['station'],'to'=>$leg['from'],'toLabel'=>$leg['fromLabel'],'seconds'=>$leg['seconds'],'bufferSeconds'=>$leg['bufferSeconds'],'preferRail'=>$leg['preferRail']];
}
function directions_apply_arrival(array $route,array $leg,?int $target): array {
 $stationArrival=strtotime($route['arrival']);$departure=$stationArrival+$leg['bufferSeconds'];$arrival=$departure+$leg['seconds'];
 $route['arrivalLeg']=$leg+['stationArrival'=>gmdate('c',$stationArrival),'departure'=>gmdate('c',$departure),'arrival'=>gmdate('c',$arrival)];
 $route['arrival']=gmdate('c',$arrival);$route['seconds']=max($route['seconds']+$leg['bufferSeconds']+$leg['seconds'],$arrival-strtotime($route['departure']));$route['late']=$target!==null&&$arrival>$target;return $route;
}
function directions_start(array $event): ?int {
 if(empty($event['time'])||!empty($event['allDay']))return null;
 return (new DateTimeImmutable($event['date'].' '.$event['time'],new DateTimeZone('Europe/Copenhagen')))->getTimestamp();
}
function directions_end(array $event): ?int {
 if(empty($event['end']))return null;$day=($event['until']??'')?:$event['date'];
 $end=(new DateTimeImmutable($day.' '.$event['end'],new DateTimeZone('Europe/Copenhagen')))->getTimestamp();$start=directions_start($event);return $start&&$end<$start?$end+86400:$end;
}
function directions_limit(): int {return max(1,min(100,(int)(getenv('GOOGLE_MAPS_DAILY_LIMIT')?:30)));}
// With routes kept until the appointment is over, a day needs few lookups: two per appointment (the day before and an hour before leaving).
function directions_automatic_limit(): int {return min(10,max(0,directions_limit()-min(6,(int)ceil(directions_limit()*.4))));}
function directions_manual_limit(): int {return min(6,max(1,directions_limit()-directions_automatic_limit()));}
function directions_usage(bool $claim=false,bool $automatic=false): int {
 $db=db();$db->exec('CREATE TABLE IF NOT EXISTS directions_usage (day TEXT PRIMARY KEY, count INTEGER NOT NULL, automatic INTEGER NOT NULL DEFAULT 0)');
 $columns=array_column($db->query('PRAGMA table_info(directions_usage)')->fetchAll(PDO::FETCH_ASSOC),'name');if(!in_array('automatic',$columns,true))$db->exec('ALTER TABLE directions_usage ADD COLUMN automatic INTEGER NOT NULL DEFAULT 0');
 $today=date('Y-m-d');
 if($claim){
  if($automatic&&directions_automatic_limit()===0)throw new AiException('Dagens grænse for automatiske ruter er nået. Du kan stadig hente en rute manuelt.',429);
  $sql='INSERT INTO directions_usage(day,count,automatic) VALUES(?,1,?) ON CONFLICT(day) DO UPDATE SET count=count+1,automatic=automatic+excluded.automatic WHERE count<?'.($automatic?' AND automatic<?':' AND count-automatic<CAST(? AS INTEGER)');
  $params=[$today,(int)$automatic,directions_limit(),$automatic?directions_automatic_limit():directions_manual_limit()];$q=$db->prepare($sql);$q->execute($params);
  if(!$q->rowCount())throw new AiException($automatic?'Dagens grænse for automatiske ruter er nået. Du kan stadig prøve et manuelt opslag.':'Dagens grænse for ruteopslag er nået. Du kan stadig åbne ruten i Google Maps.',429);
 }
 $q=$db->prepare('SELECT count FROM directions_usage WHERE day=?');$q->execute([$today]);return (int)$q->fetchColumn();
}

function directions_context(array $event,?int $now=null): array {
 if(event_is_ignored($event))throw new AiException('Aftalen findes ikke i din aktive kalender.',404);
 $now??=time();$settings=directions_settings();$start=directions_start($event);$previous=null;
 if($start){foreach(event_all(shift_date($event['date'],-1),$event['date']) as $other){$at=directions_start($other);if($other['id']===$event['id']||!$at||$at>=$start)continue;if(!$previous||$at>directions_start($previous))$previous=$other;}}
 $gap=null;$warning='';
 if($previous){$end=directions_end($previous);if($end===null||$start-$end>180*60)$previous=null;else{$gap=(int)floor(($start-$end)/60);if($gap<0)$warning='Den forrige aftale slutter efter denne aftales start.';}}
 return ['ready'=>directions_ready(),'automatic'=>$settings['automatic'],'homeAddress'=>$settings['homeAddress'],'mode'=>$settings['mode'],'destination'=>directions_destination($event,$settings),'origin'=>$previous?directions_destination($previous,$settings):$settings['homeAddress'],'originKind'=>$previous?'previous':'home','originAccess'=>$previous?directions_access_leg($previous,$settings):null,'homeAccess'=>directions_access_leg($event,$settings),'destinationAccess'=>directions_arrival_leg($event,$settings),'previous'=>$previous?['id'=>$previous['id'],'title'=>$previous['title'],'end'=>gmdate('c',directions_end($previous)),'gapMinutes'=>$gap]:null,'warning'=>$warning,'canArrive'=>$start!==null&&$start-($event['early']??0)*60-600>$now&&$start<$now+100*86400,'start'=>$start?gmdate('c',$start):null,'end'=>directions_end($event)?gmdate('c',directions_end($event)):null,'dailyLimit'=>directions_automatic_limit()+directions_manual_limit(),'usedToday'=>directions_usage()];
}
function directions_waypoint(string $address): array {
 if(preg_match('/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/',$address,$m)&&abs((float)$m[1])<=90&&abs((float)$m[2])<=180)return ['location'=>['latLng'=>['latitude'=>(float)$m[1],'longitude'=>(float)$m[2]]]];return ['address'=>$address];
}
function directions_google(array $body,bool $automatic=false): array {
 if(!directions_ready())throw new AiException('Google Maps mangler opsætning. Du kan stadig åbne ruten i Google Maps.',503);
 directions_usage(true,$automatic);$curl=curl_init('https://routes.googleapis.com/directions/v2:computeRoutes');
 curl_setopt_array($curl,[CURLOPT_POST=>true,CURLOPT_RETURNTRANSFER=>true,CURLOPT_CONNECTTIMEOUT=>4,CURLOPT_TIMEOUT=>20,CURLOPT_FOLLOWLOCATION=>false,CURLOPT_HTTPHEADER=>['Content-Type: application/json','X-Goog-Api-Key: '.getenv('GOOGLE_MAPS_API_KEY'),'X-Goog-FieldMask: routes.duration,routes.distanceMeters,routes.legs.steps.staticDuration,routes.legs.steps.distanceMeters,routes.legs.steps.travelMode,routes.legs.steps.navigationInstruction.instructions,routes.legs.steps.transitDetails'],CURLOPT_POSTFIELDS=>json_encode($body,JSON_THROW_ON_ERROR)]);
 $raw=curl_exec($curl);$code=curl_getinfo($curl,CURLINFO_RESPONSE_CODE);curl_close($curl);
 if(!is_string($raw)||strlen($raw)>1500000)throw new AiException('Google Maps kunne ikke kontaktes. Prøv igen eller åbn ruten i Google Maps.',502);
 if($code<200||$code>=300){error_log('Lidt directions provider HTTP '.$code);throw new AiException($code===429?'Google Maps har nået sin forbrugsgrænse. Prøv igen senere.':'Google Maps kunne ikke hente ruten. Kontrollér API-adgang og fakturering, eller åbn ruten i Google Maps.',$code===429?429:502);}
 $data=json_decode($raw,true,512,JSON_THROW_ON_ERROR);if(!is_array($data)||!is_array($data['routes']??[]))throw new AiException('Google Maps returnerede ikke en brugbar rute.',502);return $data+['routes'=>[]];
}
function directions_seconds(mixed $duration): int {return is_string($duration)&&preg_match('/^(\d+(?:\.\d+)?)s$/',$duration,$m)?(int)ceil((float)$m[1]):0;}
function directions_parse(array $route,array $request): array {
 $seconds=directions_seconds($route['duration']??'');$steps=[];$prefix=0;$suffix=0;$first=null;$last=null;
 foreach($route['legs']??[] as $leg)foreach($leg['steps']??[] as $step){$duration=directions_seconds($step['staticDuration']??'');$transit=$step['transitDetails']??null;$text=strip_tags((string)($step['navigationInstruction']['instructions']??''));
  $item=['mode'=>$step['travelMode']??'WALK','instruction'=>mb_substr($text,0,500),'seconds'=>$duration,'meters'=>max(0,(int)($step['distanceMeters']??0))];
  if($transit){$stops=$transit['stopDetails']??[];$dep=strtotime($stops['departureTime']??'');$arr=strtotime($stops['arrivalTime']??'');if($dep&&$arr){if($first===null)$first=$dep;$last=$arr;$suffix=0;}
   $item+=['line'=>mb_substr((string)($transit['transitLine']['nameShort']??$transit['transitLine']['name']??'Offentlig transport'),0,120),'headsign'=>mb_substr((string)($transit['headsign']??''),0,120),'vehicle'=>preg_replace('/[^A-Z_]/','',(string)($transit['transitLine']['vehicle']['type']??'')),'color'=>preg_match('/^#[0-9a-f]{6}$/i',(string)($transit['transitLine']['color']??''))?$transit['transitLine']['color']:'','textColor'=>preg_match('/^#[0-9a-f]{6}$/i',(string)($transit['transitLine']['textColor']??''))?$transit['transitLine']['textColor']:'','from'=>mb_substr((string)($stops['departureStop']['name']??''),0,160),'to'=>mb_substr((string)($stops['arrivalStop']['name']??''),0,160),'departure'=>$dep?gmdate('c',$dep):null,'arrival'=>$arr?gmdate('c',$arr):null,'stops'=>max(0,(int)($transit['stopCount']??0))];
  }else{if($first===null)$prefix+=$duration;else $suffix+=$duration;}
  $steps[]=$item;
 }
 $target=$request['time'];$arrivalMode=$request['when']==='arrival';
 $depart=$first!==null?$first-$prefix:($arrivalMode?$target-$seconds:$target);$arrive=$last!==null?$last+$suffix:($arrivalMode?$target:$depart+$seconds);
 $conflict=$request['previousEnd']!==null&&$depart<$request['previousEnd'];
 return ['seconds'=>$seconds,'meters'=>max(0,(int)($route['distanceMeters']??0)),'departure'=>gmdate('c',$depart),'arrival'=>gmdate('c',$arrive),'steps'=>array_slice($steps,0,100),'estimated'=>$request['mode']!=='TRANSIT','conflict'=>$conflict,'late'=>$arrivalMode&&$arrive>$target];
}
function directions_for_event(array $event,array $input,?callable $fetch=null,?int $now=null): array {
 $now??=time();$context=directions_context($event,$now);$origin=directions_address($input['origin']??'');$destination=directions_address($input['destination']??'');
 if($origin===''||$destination==='')throw new AiException('Udfyld både startsted og destination. Du kan bruge din nuværende placering.',400);
 $mode=$input['mode']??'TRANSIT';if(!in_array($mode,DIRECTIONS_MODES,true))throw new AiException('Vælg en transportform.',400);
 $when=$input['when']??'now';if(!in_array($when,['arrival','now','end'],true))throw new AiException('Vælg tidspunkt for rejsen.',400);
 $direction=$input['direction']??'outbound';if(!in_array($direction,['outbound','home'],true))throw new AiException('Vælg til aftalen eller hjem.',400);
 $buffer=max(0,min(120,(int)($input['buffer']??10)));$time=$now;
 if($when==='arrival'){if($direction!=='outbound'||!$context['start'])throw new AiException('Aftalen skal have en starttid for at planlægge ankomst.',400);$time=strtotime($context['start'])-($buffer+($event['early']??0))*60;if($time<=$now||$time>$now+100*86400)throw new AiException('Vælg afgang nu, eller en aftale inden for de næste 100 dage.',400);}
 elseif($when==='end'){$end=directions_end($event);if(!$end)throw new AiException('Aftalen mangler en sluttid. Vælg afgang nu.',400);$time=max($now,$end);}
 $access=null;if($mode==='TRANSIT'){
  if($direction==='home'&&($input['originKind']??'')==='event')$access=$context['homeAccess'];
  elseif($direction==='outbound'&&($input['originKind']??'')==='previous')$access=$context['originAccess'];
  if($access&&mb_strtolower(directions_address($origin))!==mb_strtolower(directions_address($access['from'])))$access=null;
 }
 $arrivalAccess=$mode==='TRANSIT'&&$direction==='outbound'?$context['destinationAccess']:null;
 if($arrivalAccess&&mb_strtolower(directions_address($destination))!==mb_strtolower(directions_address($arrivalAccess['to'])))$arrivalAccess=null;
 $body=['origin'=>directions_waypoint($access?$access['station']:$origin),'destination'=>directions_waypoint($arrivalAccess?$arrivalAccess['station']:$destination),'travelMode'=>$mode,'languageCode'=>'da','regionCode'=>'dk','units'=>'METRIC'];
 $stationArrival=$time-($arrivalAccess?$arrivalAccess['seconds']+$arrivalAccess['bufferSeconds']:0);
 if($when==='arrival'&&$mode==='TRANSIT'&&$stationArrival>$now)$body['arrivalTime']=gmdate('c',$stationArrival);
 else{$departure=$when==='arrival'?max($now,$time-max(900,(int)($event['travel']??60)*60)):$time;$body['departureTime']=gmdate('c',$departure+($access?$access['seconds']+$access['bufferSeconds']:0));}
 if($mode==='TRANSIT'){$body['computeAlternativeRoutes']=true;if(!empty($access['preferRail'])||!empty($arrivalAccess['preferRail']))$body['transitPreferences']=['allowedTravelModes'=>['RAIL']];}
 $automatic=($input['automatic']??false)===true;if($automatic&&!directions_settings()['automatic'])throw new AiException('Automatisk rejsevejledning er slået fra.',403);
 $raw=$fetch?$fetch($body):directions_google($body,$automatic);
 $previous=$direction==='outbound'&&($input['originKind']??'')==='previous'&&$context['previous']?strtotime($context['previous']['end']):null;
 $parseArrival=isset($body['arrivalTime'])||($when==='arrival'&&$mode!=='TRANSIT');$parseTime=isset($body['arrivalTime'])?strtotime($body['arrivalTime']):($parseArrival?$time:strtotime($body['departureTime']));
 $request=['when'=>$parseArrival?'arrival':($when==='arrival'?'now':$when),'mode'=>$mode,'time'=>$parseTime,'previousEnd'=>$previous];$routes=[];foreach(array_slice($raw['routes']??[],0,3) as $route){$parsed=directions_parse($route,$request);if($access)$parsed=directions_apply_access($parsed,$access,$previous);if($arrivalAccess)$parsed=directions_apply_arrival($parsed,$arrivalAccess,$when==='arrival'?$time:null);elseif($when==='arrival')$parsed['late']=strtotime($parsed['arrival'])>$time;$routes[]=$parsed;}
 if(!$routes)throw new AiException('Google Maps fandt ingen rute. Prøv en anden adresse, transportform eller et andet tidspunkt.',404);
 // Only user-entered settings are stored. Google route content stays in this response.
 if(($input['remember']??false)===true){$settings=directions_settings();$settings['mode']=$mode;
  if($direction==='outbound'){$settings['addresses'][place_id(event_place($event))]=$destination;if(($input['originKind']??'')==='home')$settings['homeAddress']=$origin;elseif(($input['originKind']??'')==='previous'&&$context['previous']&&($prior=event_get($context['previous']['id'])))$settings['addresses'][place_id(event_place($prior))]=$origin;}
  else{$settings['homeAddress']=$destination;if(($input['originKind']??'')==='event')$settings['addresses'][place_id(event_place($event))]=$origin;}
  directions_settings_save($settings);
 }
 return ['source'=>'Google Maps','fetchedAt'=>gmdate('c'),'mode'=>$mode,'when'=>$when,'targetTime'=>gmdate('c',$time),'buffer'=>$buffer,'previousEnd'=>$previous?gmdate('c',$previous):null,'routes'=>$routes,'remainingToday'=>max(0,directions_limit()-directions_usage())];
}

// ---------- One route per appointment, shared by every device ----------
// The route is kept on the server until the appointment is over, then deleted. It is looked up the day before,
// again once within the hour before leaving, and again only if something changes where or how the trip starts.
function directions_cache_table(): PDO {$db=db();$db->exec('CREATE TABLE IF NOT EXISTS directions_cache (event_id TEXT PRIMARY KEY, sig TEXT NOT NULL, phase TEXT NOT NULL, fetched INTEGER NOT NULL, expires INTEGER NOT NULL, payload TEXT NOT NULL)');return $db;}
function directions_cache_sig(array $event,array $context): string {return hash('sha256',json_encode([$context['origin'],$context['destination'],$context['mode'],$context['start'],(int)($event['early']??0),$context['originKind'],$context['previous']['id']??null,$context['originAccess'],$context['destinationAccess']]));}
function directions_cache_get(string $id,?int $now=null): ?array {
 $db=directions_cache_table();$db->prepare('DELETE FROM directions_cache WHERE expires<?')->execute([$now??time()]);
 $q=$db->prepare('SELECT * FROM directions_cache WHERE event_id=?');$q->execute([$id]);$row=$q->fetch(PDO::FETCH_ASSOC);if(!$row)return null;
 return ['sig'=>$row['sig'],'phase'=>$row['phase'],'fetched'=>(int)$row['fetched'],'result'=>json_decode($row['payload'],true)];
}
function directions_cache_put(array $event,string $sig,string $phase,array $result,int $now): void {
 $end=directions_end($event)??((directions_start($event)??$now)+3*3600);
 directions_cache_table()->prepare('INSERT INTO directions_cache VALUES(?,?,?,?,?,?) ON CONFLICT(event_id) DO UPDATE SET sig=excluded.sig,phase=excluded.phase,fetched=excluded.fetched,expires=excluded.expires,payload=excluded.payload')->execute([$event['id'],$sig,$phase,$now,$end+3600,json_encode($result,JSON_UNESCAPED_UNICODE)]);
}
function directions_automatic(array $event,string $direction='outbound',?callable $fetch=null,?int $now=null): array {
 $now??=time();$context=directions_context($event,$now);
 if(!in_array($direction,['outbound','home'],true))throw new AiException('Vælg til aftalen eller hjem.',400);
 $skip=fn($state,$message)=>['status'=>$state,'message'=>$message,'context'=>$context];
 if(!$context['automatic'])return $skip('disabled','Automatiske ruter er slået fra.');
 $sig=null;
 if($direction==='outbound'){
  $sig=directions_cache_sig($event,$context);$cached=directions_cache_get($event['id'],$now);if($cached&&$cached['sig']!==$sig)$cached=null;
  $kept=$cached['result']['routes'][0]??null;$dep=$kept?strtotime($kept['departure']):null;$arr=$kept?strtotime($kept['arrival']):null;
  if($kept){
   $ready=['status'=>'ready','context'=>$context,'result'=>$cached['result'],'cached'=>true];
   $starts=$context['start']?strtotime($context['start']):null;
   if($now>=$dep&&$now<$arr+1800&&($starts===null||$now<$starts))return $ready; // on the way: the planned trip stays, on every device
   if($now<$dep&&!($cached['phase']!=='final'&&$now>=$dep-3600))return $ready; // nothing new to check yet
  }
  if(!$kept&&date('Y-m-d',$now)<shift_date($event['date'],-1))return $skip('not-yet','Turen hentes dagen før.');
 }
 // Passing departure is not a request to restart the journey from home. Explicit manual requests remain available.
 if($direction==='outbound'){
  $leave=clock((string)($event['leave']??''));$departure=$leave?strtotime($event['date'].' '.$leave):null;
  $deadline=$context['start']?strtotime($context['start'])-(10+(int)($event['early']??0))*60:null;
  if(($departure!==null&&$departure<=$now)||($deadline!==null&&$deadline<=$now))return $skip('departure-passed',$leave?'Planlagt afgang kl. '.$leave.' er passeret. Den igangværende tur genberegnes ikke hjemmefra.':'Afgangstidspunktet er passeret. Vælg dit startsted, hvis du vil beregne resten af turen.');
 }
 if(!$fetch&&!$context['ready'])return $skip('unavailable','Google Maps mangler opsætning.');
 $home=$direction==='home';$origin=$home?$context['destination']:$context['origin'];$destination=$home?$context['homeAddress']:$context['destination'];
 if(trim($origin)===''||trim($destination)==='')return $skip('missing-address','Tilføj din hjemmeadresse eller en adresse for aftalen.');
 $settings=directions_settings();if(!event_home_default($event,$settings)&&!isset($settings['addresses'][place_id(event_place($event))])&&empty($event['location'])&&empty($event['place']))return $skip('missing-address','Aftalen mangler en adresse eller et sted.');
 $start=$context['start']?strtotime($context['start']):null;$end=$context['end']?strtotime($context['end']):null;
 if(!$home&&(!$start||$start<=$now||$start>$now+100*86400))return $skip('not-upcoming','Åbn rejsevejledningen for selv at vælge tidspunkt.');
 if($home&&(!$end||$end<$now-1800||$end>$now+100*86400))return $skip('not-upcoming','Vælg tidspunkt for hjemturen i rejsevejledningen.');
 if(mb_strtolower(directions_address($origin))===mb_strtolower(directions_address($destination)))return $skip('same-place',event_home_default($event,$settings)?'Aftalen er hjemme · ingen rejse.':'Start og destination er samme sted.');
 $input=['origin'=>$origin,'destination'=>$destination,'direction'=>$direction,'mode'=>$context['mode'],'when'=>$home?'end':'arrival','originKind'=>$home?'event':$context['originKind'],'buffer'=>10,'remember'=>false,'automatic'=>true];
 $result=directions_for_event($event,$input,$fetch,$now);
 if(!$home&&$start)foreach($result['routes'] as &$route)if(strtotime($route['arrival'])>$start-($event['early']??0)*60)$route['late']=true;unset($route);
 if(!$home&&!array_filter($result['routes'],fn($route)=>empty($route['late'])))return $skip('departure-passed','Der er ikke længere en ny tur fra det planlagte startsted, der når ankomsten. Vælg dit aktuelle startsted, hvis resten af turen skal beregnes.');
 if(!$home&&$sig){$first=strtotime($result['routes'][0]['departure']);directions_cache_put($event,$sig,$now>=$first-3600?'final':'early',$result,$now);}
 return ['status'=>'ready','context'=>$context,'result'=>$result];
}

// "Jeg vil hjem": the next trip home from the appointment's place, leaving now. A tap by the user, so it uses the manual quota.
function directions_home_now(array $event,?callable $fetch=null,?int $now=null): array {
 $now??=time();$context=directions_context($event,$now);$origin=$context['destination'];$home=$context['homeAddress'];
 $skip=fn($state,$message)=>['status'=>$state,'message'=>$message,'homeAddress'=>$home];
 if(trim($home)==='')return $skip('missing-address','Tilføj din hjemmeadresse under Hjemmeadresse og rejser.');
 if(trim($origin)==='')return $skip('missing-address','Aftalen mangler en adresse, så turen kan ikke regnes ud herfra.');
 if(mb_strtolower(directions_address($origin))===mb_strtolower(directions_address($home)))return $skip('same-place','Aftalen er hjemme.');
 if(!$fetch&&!$context['ready'])return $skip('unavailable','Google Maps mangler opsætning.');
 $result=directions_for_event($event,['origin'=>$origin,'destination'=>$home,'direction'=>'home','mode'=>$context['mode'],'when'=>'now','originKind'=>'event','remember'=>false],$fetch,$now);
 return ['status'=>'ready','result'=>$result,'homeAddress'=>$home];
}
// "B-tog mod Farum kl. 17:21 fra Sydby St.": the same words as the app's timeline.
function directions_line_name(array $step): string {
 $short=trim((string)($step['line']??''));$v=(string)($step['vehicle']??'');
 if($v==='SUBWAY'||preg_match('/^M\d$/i',$short))return 'Metro'.($short!==''?' '.$short:'');
 if(in_array($v,['BUS','INTERCITY_BUS','TROLLEYBUS','SHARE_TAXI'],true))return preg_match('/^bus\b/i',$short)?$short:'Bus '.$short;
 if(in_array($v,['TRAM','LIGHT_RAIL'],true))return 'Letbane'.($short!==''&&stripos($short,'letbane')===false?' '.$short:'');
 if($v==='FERRY')return 'Færge'.($short!==''?' '.$short:'');
 if(preg_match('/^[A-ZÆØÅ]{1,2}x?$/iu',$short))return $short.'-tog';
 return $short!==''?$short:'Tog';
}
function directions_first_line(array $route): string {
 foreach($route['steps']??[] as $step)if(($step['mode']??'')==='TRANSIT')return directions_line_name($step).(!empty($step['headsign'])?' mod '.$step['headsign']:'').(!empty($step['departure'])?' kl. '.date('H:i',strtotime($step['departure'])):'').(!empty($step['from'])?' fra '.$step['from']:'');
 return '';
}

