<?php
require dirname(__DIR__).'/src/bootstrap.php';
$checks=0;
function check(bool $ok,string $name): void {global $checks;$checks++;if(!$ok)throw new RuntimeException($name);echo "ok $name\n";}
$calls=[];$source=function($path)use(&$calls){parse_str(parse_url($path,PHP_URL_QUERY),$query);$calls[]=$query;return ['from'=>$query['start'],'to'=>shift_date($query['start'],(int)$query['days']),'events'=>[['id'=>'overnight','start'=>'2026-11-11T22:00:00Z'],['id'=>$query['start'],'start'=>$query['start'].'T10:00:00Z']],'errors'=>[],'nextOffset'=>null,'lastSync'=>'2026-11-12T09:00:00Z','selectedCount'=>4,'notSynced'=>0];};
$result=calendar_fetch_window('2026-11-12',$source);
check($result['from']==='2026-11-05'&&$result['to']==='2026-12-12','last week is covered without shortening the 30 future days');
check(count($calls)===2&&$calls[0]['days']==7&&$calls[1]['days']==30,'bridge request lengths remain within its supported limit');
check(count($result['events'])===3&&count(array_filter($result['events'],fn($e)=>$e['id']==='overnight'))===1,'an event crossing the two windows is not duplicated');
check($result['nextOffset']===null&&$result['selectedCount']===4&&$result['lastSync']==='2026-11-12T09:00:00Z','complete window retains source health and sync metadata');
$calls=[];$paged=function($path)use(&$calls,$source){$r=$source($path);parse_str(parse_url($path,PHP_URL_QUERY),$q);$r['events']=[['id'=>$q['start'].'-'.$q['offset']]];$r['nextOffset']=$q['offset']==0?40:null;if($q['days']==7)$r['errors']=[['calendar'=>'Arbejde','error'=>'Temporary']];return $r;};
$result=calendar_fetch_window('2026-11-12',$paged);
check(count($calls)===4&&count($result['events'])===4,'pagination is collected independently for both windows');
check(count($result['errors'])===1,'an earlier window error is retained and deduplicated, preventing false cancellations');
$result=calendar_fetch_window('2026-11-12',function($path)use($source){$r=$source($path);parse_str(parse_url($path,PHP_URL_QUERY),$q);$r['nextOffset']=$q['days']==7?1000:null;return $r;});
check($result['nextOffset']===1000,'truncated history stays marked incomplete even if the future window completes');
echo "$checks calendar window checks passed\n";
