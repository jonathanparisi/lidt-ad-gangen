<?php
declare(strict_types=1);

// Only workflow labels leave the server here. Prompts, search terms, tool results and model thinking do not.
function coach_progress_event(string $phase,string $state='working',string $id=''): array {
 $labels=[
  'context'=>['Henter kalender og relevante minder…','Hentede kalender og relevante minder'],
  'model'=>['Coachen arbejder på dit svar…','Svaret er klar'],
  'search_memory'=>['Søger i hukommelsen…','Søgte i hukommelsen'],
  'read_memory'=>['Læser relevante minder…','Læste relevante minder'],
  'search_records'=>['Søger i tidligere samtaler og planer…','Søgte i tidligere samtaler og planer'],
  'calendar'=>['Tjekker kalenderen…','Tjekkede kalenderen'],
  'read_record'=>['Læser en relevant kilde…','Læste en relevant kilde'],
 ];
 $label=$labels[$phase]??['Undersøger relevante oplysninger…','Undersøgte relevante oplysninger'];
 return ['id'=>$id,'phase'=>array_key_exists($phase,$labels)?$phase:'lookup','state'=>$state,
  'label'=>$state==='error'?'Et opslag lykkedes ikke. Arbejder videre…':$label[$state==='done'?1:0]];
}
function coach_progress(?callable $notify,string $phase,string $state='working',string $id=''): void {
 if($notify)$notify(coach_progress_event($phase,$state,$id));
}
function coach_event_frame(string $event,array $data): string {
 if(!in_array($event,['progress','reply','error'],true))throw new InvalidArgumentException('Unknown chat event.');
 return 'event: '.$event."\n".'data: '.json_encode($data,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR)."\n\n";
}

final class CoachProgressStream {
 private static bool $active=false;
 private static float $heartbeat=0;
 public static function active(): bool {return self::$active;}
 public static function begin(): void {
  self::$active=true;self::$heartbeat=microtime(true);
  @ini_set('zlib.output_compression','0');
  if(function_exists('apache_setenv'))@apache_setenv('no-gzip','1');
  while(ob_get_level()>0)if(!@ob_end_flush())break;
  header('Content-Type: text/event-stream; charset=utf-8');
  header('Cache-Control: no-store, no-transform');header('X-Accel-Buffering: no');
  // Flush a comment through small PHP/FastCGI buffers before the first slow API request.
  echo ': '.str_repeat(' ',8192)."\n\n";flush();
 }
 public static function send(string $event,array $data): void {
  if(!self::$active)return;
  echo coach_event_frame($event,$data);flush();self::$heartbeat=microtime(true);
 }
 public static function heartbeat(): void {
  if(self::$active&&microtime(true)-self::$heartbeat>=5){echo ": keep-alive\n\n";flush();self::$heartbeat=microtime(true);}
 }
 public static function reply(array $reply): never {self::send('reply',$reply);self::$active=false;exit;}
 public static function error(string $message): never {self::send('error',['error'=>$message]);self::$active=false;exit;}
}
function coach_curl_progress(CurlHandle $curl): void {
 if(!CoachProgressStream::active())return;
 curl_setopt_array($curl,[CURLOPT_NOPROGRESS=>false,CURLOPT_XFERINFOFUNCTION=>static function(...$unused): int {CoachProgressStream::heartbeat();return connection_aborted()?1:0;}]);
}
