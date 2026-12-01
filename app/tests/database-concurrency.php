<?php
require dirname(__DIR__).'/src/bootstrap.php';
$checks=0;function check(bool $ok,string $message): void {global $checks;$checks++;if(!$ok)throw new RuntimeException($message);}
if(($argv[1]??'')==='worker'){
 for($i=0;$i<15;$i++)calendar_reconcile(['from'=>date('Y-m-d'),'to'=>shift_date(date('Y-m-d'),30),'events'=>[['id'=>'shared','occurrenceKey'=>'shared','seriesKey'=>'test','recurring'=>false,'calendarId'=>'test','start'=>date('Y-m-d').'T09:00:00Z','end'=>date('Y-m-d').'T10:00:00Z','allDay'=>false,'title'=>'Samtidig aftale','calendar'=>'Test','location'=>'','includedMeals'=>[]]],'revision'=>$i,'errors'=>[]]);
 exit;
}
integration_cache('shared',fn()=>['n'=>1],100,true);integration_cache('unrelated',fn()=>['n'=>1],100,true);
$other=new PDO('sqlite:'.data_directory().'/app.sqlite');$other->setAttribute(PDO::ATTR_ERRMODE,PDO::ERRMODE_EXCEPTION);$other->exec('PRAGMA busy_timeout=5000');
$result=integration_cache('shared',function()use($other){$other->exec("UPDATE integration_cache SET fetched=fetched+1 WHERE name='unrelated'");return ['n'=>2];},100,true);
check(!$result['stale']&&$result['data']['n']===2,'an unrelated writer during network fetching does not lock cache storage');
$result=integration_cache('shared',function()use($other){$other->exec("UPDATE integration_cache SET fetched=fetched+1 WHERE name='unrelated'");throw new RuntimeException('private');},100,true);
check($result['stale']&&$result['data']['n']===2,'the failure fallback also releases its old snapshot before writing');
$workers=[];for($i=0;$i<6;$i++){$pipes=[];$process=proc_open([PHP_BINARY,__FILE__,'worker'],[1=>['pipe','w'],2=>['pipe','w']],$pipes);$workers[]=[$process,$pipes];}
foreach($workers as [$process,$pipes]){$out=stream_get_contents($pipes[1]);$err=stream_get_contents($pipes[2]);fclose($pipes[1]);fclose($pipes[2]);check(proc_close($process)===0,'concurrent calendar import failed: '.$out.$err);}
check((int)db()->query("SELECT COUNT(*) FROM records WHERE kind='event'")->fetchColumn()===1,'concurrent imports preserve a single calendar occurrence');
check(db()->query('PRAGMA quick_check')->fetchColumn()==='ok','database integrity after concurrent imports');
echo "$checks database concurrency checks passed\n";
