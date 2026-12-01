<?php
declare(strict_types=1);
// Public transport via Rejseplanen API 2.0 (free for non-commercial use, 50,000 requests/month; key from labs.rejseplanen.dk).
// Each place can hold a route home: how long to the stop, which stop, which lines, where to, and when the day usually ends.

const TRANSIT_BUFFER=5; // minutes on the platform before departure
const ACCESS_MODES=['cykel','gå','bil','andet'];

function transit_ready(): bool {return (getenv('REJSEPLANEN_KEY')?:'')!=='';}
function as_list(mixed $x): array {return is_array($x)?(array_is_list($x)?$x:[$x]):[];}

function rejseplanen(string $endpoint,array $params): ?array {
 if(!transit_ready())return null;
 $url='https://www.rejseplanen.dk/api/'.$endpoint.'?'.http_build_query($params+['accessId'=>getenv('REJSEPLANEN_KEY'),'format'=>'json','lang'=>'da']);
 $c=curl_init($url);curl_setopt_array($c,[CURLOPT_RETURNTRANSFER=>true,CURLOPT_TIMEOUT=>12]);$r=curl_exec($c);$code=curl_getinfo($c,CURLINFO_RESPONSE_CODE);curl_close($c);
 if($code!==200||$r===false){error_log('Rejseplanen '.$endpoint.' failed '.$code);return null;}
 return json_decode($r,true)?:null;
}

// Stop names are resolved once and cached, so a route only costs one request per lookup.
function stop_find(string $name): ?array {
 $name=trim($name);if($name==='')return null;$id='stop-'.substr(place_id($name),6);
 $q=db()->prepare("SELECT payload FROM records WHERE id=? AND kind='stop'");$q->execute([$id]);if($p=$q->fetchColumn())return json_decode($p,true);
 $r=rejseplanen('location.name',['input'=>$name,'type'=>'S','maxNo'=>1]);if(!$r)return null;
 $hits=array_merge(as_list($r['stopLocationOrCoordLocation']??[]),as_list($r['StopLocation']??[]));
 $s=$hits[0]['StopLocation']??$hits[0]??null;if(!$s||empty($s['extId']??$s['id']??''))return null;
 $stop=['query'=>$name,'name'=>$s['name'],'id'=>(string)($s['extId']??$s['id'])];
 $q=db()->prepare('INSERT INTO records VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated=excluded.updated');$q->execute([$id,'stop','',json_encode($stop,JSON_UNESCAPED_UNICODE),time()]);
 return $stop;
}

function short_line(array $leg): string {
 $p=as_list($leg['Product']??[])[0]??[];$name=trim((string)($p['name']??$leg['name']??''));
 if(preg_match('/^(Re|IC|ICL|Lyn|EC|RE|Øresundstog|Regionaltog|Kystbanen)\b/u',$name))return 'Tog';
 if(preg_match('/^(S-tog\s*)?([A-HB]x?)$/u',$name,$m))return $m[2].'-tog';
 return $name?:'Tog';
}
function hhmm(?string $t): string {return $t?substr($t,0,5):'';}

// Parses a HAFAS trip response into a few readable departures; walking legs are skipped.
function parse_trips(array $r,array $prefer=[]): array {
 $out=[];
 foreach(as_list($r['Trip']??[]) as $trip){
  $legs=array_values(array_filter(as_list($trip['LegList']['Leg']??[]),fn($l)=>($l['type']??'JNY')==='JNY'));
  if(!empty($trip['cancelled'])||array_filter($legs,fn($l)=>!empty($l['cancelled'])))continue;
  if(!$legs)continue;$first=$legs[0];$last=end($legs);
  $dep=hhmm($first['Origin']['time']??null);$rt=hhmm($first['Origin']['rtTime']??null);
  $out[]=['date'=>$first['Origin']['rtDate']??$first['Origin']['date']??'','dep'=>$dep,'rt'=>$rt&&$rt!==$dep?$rt:'','arr'=>hhmm($last['Destination']['rtTime']??$last['Destination']['time']??null),'from'=>$first['Origin']['name']??'','to'=>$last['Destination']['name']??'','track'=>(string)($first['Origin']['rtTrack']??$first['Origin']['track']??''),
   'lines'=>array_map('short_line',$legs),'changes'=>count($legs)-1];
 }
 // Prefer the lines the user actually takes, but never hide a connection if none match.
 if($prefer){$match=array_values(array_filter($out,fn($t)=>(bool)array_filter($prefer,fn($p)=>(bool)array_filter($t['lines'],fn($l)=>mb_stripos($l,$p)!==false||mb_stripos($p,$l)!==false))));if($match)$out=$match;}
 return $out;
}

function transit_trips(string $from,string $to,int $after,array $prefer=[]): ?array {
 $a=stop_find($from);$b=stop_find($to);if(!$a||!$b)return null;
 $r=rejseplanen('trip',['originId'=>$a['id'],'destId'=>$b['id'],'date'=>date('Y-m-d',$after),'time'=>date('H:i',$after),'numF'=>4]);
 if(!$r)return null;
 $date=date('Y-m-d',$after);$time=date('H:i',$after);
 $trips=array_filter(parse_trips($r,$prefer),fn($t)=>$t['date']===$date&&($t['rt']?:$t['dep'])>=$time);
 return array_slice(array_values($trips),0,3);
}

// Use the optional local timetable if the live lookup is unavailable.
function timetables(): array {
 static $t;
 $path=getenv('TRANSIT_TIMETABLE_FILE')?:'';
 return $t??=($path!==''?(json_decode(@file_get_contents($path)?:'{}',true)['timetables']??[]):[]);
}
function stop_key(string $s): string {return preg_replace('/-st$/','',substr(place_id($s),6));}
function timetable_trips(string $from,int $after,string $to=''): ?array {
 $date=date('Y-m-d',$after);$t0=date('H:i',$after);
 foreach(timetables() as $tt){
  if(stop_key($tt['from'])!==stop_key($from)||!in_array((int)date('N',$after),$tt['days'],true))continue;
  if($to!==''&&stop_key($tt['to'])!==stop_key($to))continue;
  if((!empty($tt['valid'][0])&&$date<$tt['valid'][0])||(!empty($tt['valid'][1])&&$date>$tt['valid'][1]))continue;
  $out=[];
  foreach($tt['trips'] as [$d,$a])if($d>=$t0){$out[]=['dep'=>$d,'rt'=>'','arr'=>$a,'from'=>$tt['from'],'to'=>$tt['to'],'track'=>'','lines'=>$tt['lines'],'changes'=>0,'planned'=>true];if(count($out)===3)break;}
  if($out)return $out;
 }
 return null;
}

function place_route(string $name): ?array {$p=place_get($name);return !empty($p['route']['to'])?$p['route']:null;}
function route_save(string $name,array $route): array {
 $name=trim(mb_substr($name,0,80));$p=place_get($name)?:['name'=>$name];$old=$p['route']??[];
 $clean=['from'=>trim(mb_substr((string)($route['from']??''),0,80)),'access'=>max(0,min(120,(int)($route['access']??0))),'mode'=>in_array($route['mode']??'',ACCESS_MODES,true)?$route['mode']:'',
  'bothWays'=>array_key_exists('bothWays',$route)?$route['bothWays']===true:!empty($old['bothWays']),'preferRail'=>array_key_exists('preferRail',$route)?$route['preferRail']===true:!empty($old['preferRail']),
  'to'=>trim(mb_substr((string)($route['to']??''),0,80)),'lines'=>trim(mb_substr((string)($route['lines']??''),0,80)),'home'=>clock((string)($route['home']??'')),'finish'=>trim(mb_substr((string)($route['finish']??''),0,80))];
 foreach($clean as $k=>$v)if($v===''||$v===0)$clean[$k]=$old[$k]??$v; // empty values keep what was known
 $p['route']=$clean;
 $q=db()->prepare('INSERT INTO records VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated=excluded.updated');$q->execute([place_id($name),'place','',json_encode($p,JSON_UNESCAPED_UNICODE),time()]);
 return $clean;
}

// When the day ends for an appointment: its own end time, else the usual time at that place, else mid-afternoon.
function home_time(array $e,array $route): string {return clock((string)($e['end']??''))?:($route['home']?:'15:30');}

// The way home for one appointment: next connections from the stop, and when to set off to make the first one.
function way_home(array $e,?int $now=null): ?array {
 $route=place_route(event_place($e));if(!$route)return null;$now??=time();
 // The connection you catch when you leave at your usual time (or now, if that has passed).
 $home=strtotime($e['date'].' '.home_time($e,$route));$after=max($now,$home)+($route['access']+TRANSIT_BUFFER)*60;
 $base=['route'=>$route,'home'=>home_time($e,$route),'ready'=>transit_ready(),'trips'=>[],'setOff'=>''];
 if(!$route['from']||date('Y-m-d',$after)!==$e['date'])return $base;
 $trips=transit_ready()?transit_trips($route['from'],$route['to'],$after,array_filter(array_map('trim',preg_split('/[,\/+]| og /u',$route['lines'])))):null;$source='live';
 if(!$trips){$trips=timetable_trips($route['from'],$after,$route['to']);$source='køreplan';}
 if(!$trips)return $base+['error'=>transit_ready()];
 $first=$trips[0];$dep=strtotime($e['date'].' '.($first['rt']?:$first['dep']));
 return ['trips'=>$trips,'source'=>$source,'setOff'=>date('H:i',$dep-($route['access']+TRANSIT_BUFFER)*60)]+$base;
}

function way_home_text(array $e,array $w): string {
 $r=$w['route'];$t=$w['trips'][0]??null;
 if(!$t)return 'Åbn rejsevejledningen for aktuelle afgange'.($r['from']?' fra '.$r['from']:'').' mod '.rtrim($r['to'],'.').'.';
 $next=isset($w['trips'][1])?' (næste '.($w['trips'][1]['rt']?:$w['trips'][1]['dep']).')':'';
 $how=' '.(['cykel'=>'Cykl','gå'=>'Gå','bil'=>'Kør'][$r['mode']]??'Tag afsted').' kl. '.$w['setOff'].'.';
 $plan=($w['source']??'')==='køreplan'?' (køreplan)':'';$then=$r['finish']?' Derefter '.rtrim($r['finish'],'.').'.':'';
 return 'Dagen er ved at være omme. '.implode('/',array_unique($t['lines'])).' '.($t['rt']?:$t['dep']).$plan.' fra '.$t['from'].' → '.$t['to'].' '.$t['arr'].$next.'.'.$how.$then;
}
