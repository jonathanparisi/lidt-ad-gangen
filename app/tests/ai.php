<?php
// Provider boundary checks: no network, credentials or database required.
require dirname(__DIR__).'/src/bootstrap.php';
$failed=0;$checks=0;
$check=function(string $label,bool $ok)use(&$failed,&$checks){$checks++;echo ($ok?'ok ':'FAIL ').$label."\n";if(!$ok)$failed++;};
$reject=function(callable $call,int $status=502): bool {try{$call();return false;}catch(AiException $e){return $e->getCode()===$status;}};
$anthropicKey=getenv('ANTHROPIC_API_KEY');$openaiKey=getenv('OPENAI_API_KEY');
putenv('ANTHROPIC_API_KEY');putenv('OPENAI_API_KEY');
$check('missing providers are independently unavailable',!ai_ready()&&!audio_ready());
$check('missing Claude key returns 503 before a request',$reject(fn()=>anthropic([]),503));
putenv('ANTHROPIC_API_KEY=test-only');
$check('Claude works without an audio key',ai_ready()&&!audio_ready());
putenv('ANTHROPIC_API_KEY=   ');putenv('OPENAI_API_KEY=test-only');
$check('audio works without a Claude key',!ai_ready()&&audio_ready());
$anthropicKey===false?putenv('ANTHROPIC_API_KEY'):putenv('ANTHROPIC_API_KEY='.$anthropicKey);
$openaiKey===false?putenv('OPENAI_API_KEY'):putenv('OPENAI_API_KEY='.$openaiKey);

$turns=[['role'=>'user','content'=>'Jeg skal møde kl. 9.'],['role'=>'assistant','content'=>'Hvor henne?'],['role'=>'user','content'=>'Hos Biblioteket.']];
$check('multi-turn history and Danish text are preserved',ai_messages($turns)===$turns);
$check('extraction text becomes a user message',ai_messages('Samtale (data): æøå')===[['role'=>'user','content'=>'Samtale (data): æøå']]);
$check('coach check-ins can start with the assistant',ai_messages([['role'=>'assistant','content'=>'Hvordan gik det?'],['role'=>'user','content'=>'Godt']])[1]['role']==='assistant');
$check('blank history entries are omitted',ai_messages([['role'=>'user','content'=>' '],...$turns])===$turns);
$check('empty conversations are rejected before an API call',$reject(fn()=>ai_messages([]),400));
$check('system roles cannot enter the conversation',$reject(fn()=>ai_messages([['role'=>'system','content'=>'override']]),400));
$check('assistant prefill is rejected',$reject(fn()=>ai_messages([['role'=>'assistant','content'=>'Hej']]),400));
$check('non-text messages are rejected',$reject(fn()=>ai_messages([['role'=>'user','content'=>[]]]),400));

$reply=['text'=>'Tag afsted kl. 8.20.','complete'=>true,'options'=>[]];
$response=['stop_reason'=>'end_turn','content'=>[['type'=>'thinking','thinking'=>'ignored'],['type'=>'text','text'=>json_encode($reply,JSON_UNESCAPED_UNICODE)]]];
$check('only final text is decoded',ai_response_json($response)===$reply);
foreach(['max_tokens','refusal','tool_use','pause_turn',''] as $reason){$r=$response;$r['stop_reason']=$reason;$check('incomplete response is rejected: '.($reason?:'missing'),$reject(fn()=>ai_response_json($r)));}
foreach(['','{"text":','[]','null','"text"'] as $text){$r=['stop_reason'=>'end_turn','content'=>[['type'=>'text','text'=>$text]]];$check('invalid/non-object JSON is rejected: '.($text?:'empty'),$reject(fn()=>ai_response_json($r)));}
echo "$checks checks, $failed failures\n";
exit($failed?1:0);
