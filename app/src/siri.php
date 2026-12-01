<?php
declare(strict_types=1);

// A separate private key lets Shortcuts call the coach without a browser session.
function siri_key(bool $create=false): string {
 $path=data_directory().'/siri-key';
 if(!$create)return is_file($path)?trim((string)file_get_contents($path)):'';
 $old=umask(0077);try{$file=fopen($path,'c+');}finally{umask($old);}
 if(!$file)throw new RuntimeException('Siri key unavailable');
 try{if(!flock($file,LOCK_EX))throw new RuntimeException('Siri key locked');$key=trim(stream_get_contents($file));if($key===''){$key=bin2hex(random_bytes(32));rewind($file);if(fwrite($file,$key)!==strlen($key)||!fflush($file))throw new RuntimeException('Siri key write failed');}return $key;}finally{flock($file,LOCK_UN);fclose($file);}
}
function siri_authorized(mixed $key): bool {
 $expected=siri_key();return is_string($key)&&preg_match('/^[a-f0-9]{64}$/',$expected)===1&&hash_equals($expected,$key);
}
function siri_message(mixed $message): string {
 if(!is_string($message)||!mb_check_encoding($message,'UTF-8'))throw new AiException('Jeg modtog ingen besked. Prøv at diktere igen.',400);
 $message=trim($message);if($message==='')throw new AiException('Jeg modtog ingen besked. Prøv at diktere igen.',400);
 if(mb_strlen($message)>12000)throw new AiException('Beskeden er for lang. Send en kortere besked.',413);
 return $message;
}
function siri_text(string $text): string {
 // Speech should not read formatting punctuation, link targets or control characters.
 $text=preg_replace('/\[([^\]]+)\]\([^)]*\)/u','$1',$text);
 $text=preg_replace('/^[ \t]*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+)/mu','',$text);
 $text=str_replace(['**','__','`'],'',$text);
 return trim(preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u','',$text));
}
function siri_db(): PDO {
 $db=db();$db->exec('CREATE TABLE IF NOT EXISTS siri_requests (id TEXT PRIMARY KEY, message_hash TEXT NOT NULL, conversation TEXT NOT NULL, reply TEXT, created INTEGER NOT NULL)');
 $db->exec('CREATE TABLE IF NOT EXISTS siri_jobs (conversation TEXT PRIMARY KEY, version TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, next_attempt INTEGER NOT NULL DEFAULT 0)');return $db;
}
function siri_save(array $row): void {
 db()->prepare('INSERT INTO records VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated=excluded.updated')->execute([$row['id'],'conversation',$row['day'],json_encode($row['payload'],JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR),time()]);
}
function siri_enqueue(string $id,int $delay=0): void {
 siri_db()->prepare('INSERT INTO siri_jobs(conversation,version,next_attempt) VALUES(?,?,?) ON CONFLICT(conversation) DO UPDATE SET version=excluded.version,attempts=0,next_attempt=excluded.next_attempt')->execute([$id,bin2hex(random_bytes(16)),time()+$delay]);
 if($delay===0&&file_put_contents(data_directory().'/siri-jobs.queue','1',LOCK_EX)===false)throw new RuntimeException('Siri queue signal failed');
}
function siri_turn(string $message,string $requestId='',?callable $reply=null): array {
 $message=siri_message($message);
 if($requestId!==''&&!preg_match('/^[a-zA-Z0-9_-]{1,80}$/',$requestId))throw new AiException('Beskedens id er ugyldigt. Prøv igen.',400);
 $lock=fopen(data_directory().'/siri.lock','c');if(!$lock)throw new RuntimeException('Siri lock unavailable');
 if(!flock($lock,LOCK_EX|LOCK_NB)){fclose($lock);throw new AiException('Coachen svarer allerede på din forrige Siri-besked. Vent et øjeblik.',409);}
 try {
  $db=siri_db();$day=date('Y-m-d');$row=null;$hash=hash('sha256',$message);
  $db->prepare('DELETE FROM siri_requests WHERE created<?')->execute([time()-86400]);
  if($requestId!==''){
   $q=$db->prepare('SELECT * FROM siri_requests WHERE id=?');$q->execute([$requestId]);$request=$q->fetch(PDO::FETCH_ASSOC);$q->closeCursor();
   if($request){
    if(!hash_equals($request['message_hash'],$hash))throw new AiException('Dette besked-id er allerede brugt til en anden besked.',409);
    if($request['reply']!==null)return ['id'=>$request['conversation'],'text'=>$request['reply']];
    $q=$db->prepare("SELECT * FROM records WHERE id=? AND kind='conversation'");$q->execute([$request['conversation']]);$row=$q->fetch(PDO::FETCH_ASSOC)?:null;$q->closeCursor();
    if(!$row)throw new AiException('Samtalen er slettet. Send beskeden igen med et nyt id.',409);
   }
  }
  // Bound valid-key requests as well as serialising them, before calling the model.
  $path=data_directory().'/siri-rate.json';$recent=is_file($path)?json_decode((string)file_get_contents($path),true):[];
  $recent=array_values(array_filter(is_array($recent)?$recent:[],fn($t)=>is_int($t)&&$t>time()-60));
  if(count($recent)>=12)throw new AiException('Der kom mange beskeder på én gang. Vent et minut og prøv igen.',429);
  $recent[]=time();if(file_put_contents($path,json_encode($recent),LOCK_EX)===false)throw new RuntimeException('Siri rate unavailable');
  if(!$row){$q=$db->prepare("SELECT * FROM records WHERE kind='conversation' AND day=? AND updated>=? AND json_extract(payload,'$.source')='siri' ORDER BY updated DESC LIMIT 1");$q->execute([$day,time()-900]);$row=$q->fetch(PDO::FETCH_ASSOC)?:null;$q->closeCursor();}
  if($row)$row['payload']=json_decode($row['payload'],true,512,JSON_THROW_ON_ERROR);
  if(!$row||count($row['payload']['messages']??[])>=40)$row=['id'=>'siri-'.bin2hex(random_bytes(16)),'day'=>$day,'payload'=>['messages'=>[],'title'=>mb_substr($message,0,65),'created'=>date('c'),'source'=>'siri']];
  $messages=&$row['payload']['messages'];$last=$messages?end($messages):null;
  if(($last['role']??'')!=='user'||($last['content']??'')!==$message)$messages[]=['role'=>'user','content'=>$message];
  $row['payload']['completed']=false;siri_save($row);
  if($requestId!=='')$db->prepare('INSERT OR IGNORE INTO siri_requests VALUES(?,?,?,NULL,?)')->execute([$requestId,$hash,$row['id'],time()]);
  // Keep pending words durable even if the provider is unavailable or Siri disconnects.
  siri_enqueue($row['id'],120);
  try{$answer=($reply??fn($messages,$day)=>coach_reply($messages,$day,spoken:true))($messages,$row['day']);}
  catch(Throwable $e){siri_enqueue($row['id']);throw new AiException('Din besked er gemt, men coachen kunne ikke svare lige nu. Prøv den samme besked igen om lidt.',502,$e);}
  $text=is_string($answer['text']??null)?siri_text($answer['text']):'';
  if($text==='')throw new AiException('Din besked er gemt, men svaret var tomt. Prøv igen om lidt.',502);
  $messages[]=['role'=>'assistant','content'=>$text,'options'=>array_slice($answer['options']??[],0,3)];$row['payload']['completed']=($answer['complete']??true)!==false;siri_save($row);
  // A new version makes the worker revisit a turn that arrived while it was processing.
  siri_enqueue($row['id']);
  if($requestId!=='')$db->prepare('UPDATE siri_requests SET reply=? WHERE id=?')->execute([$text,$requestId]);
  return ['id'=>$row['id'],'text'=>$text];
 }finally{flock($lock,LOCK_UN);fclose($lock);}
}
function run_siri_jobs(?callable $process=null): array {
 $lock=fopen(data_directory().'/siri-jobs.lock','c');if(!$lock)throw new RuntimeException('Siri worker lock unavailable');
 if(!flock($lock,LOCK_EX|LOCK_NB)){fclose($lock);return ['processed'=>0,'skipped'=>'already_running'];}
 try {
  @unlink(data_directory().'/siri-jobs.queue');$db=siri_db();$done=0;$failed=0;
  $jobs=$db->query('SELECT * FROM siri_jobs WHERE attempts<3 AND next_attempt<='.time().' LIMIT 2')->fetchAll(PDO::FETCH_ASSOC);
  foreach($jobs as $job){
   try{($process??'process_conversation')($job['conversation']);$db->prepare('DELETE FROM siri_jobs WHERE conversation=? AND version=?')->execute([$job['conversation'],$job['version']]);$done++;}
   catch(Throwable $e){$attempt=(int)$job['attempts']+1;$db->prepare('UPDATE siri_jobs SET attempts=?,next_attempt=? WHERE conversation=? AND version=?')->execute([$attempt,time()+($attempt===1?60:300),$job['conversation'],$job['version']]);$failed++;error_log('Siri planning failed: '.get_class($e));}
  }
  if($db->query('SELECT 1 FROM siri_jobs WHERE attempts<3 AND next_attempt<='.time().' LIMIT 1')->fetchColumn())file_put_contents(data_directory().'/siri-jobs.queue','1',LOCK_EX);
  return ['processed'=>$done,'failed'=>$failed];
 }finally{flock($lock,LOCK_UN);fclose($lock);}
}
