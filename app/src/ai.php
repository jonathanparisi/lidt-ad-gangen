<?php
declare(strict_types=1);

// Claude handles text and decisions. Audio and embeddings keep their OpenAI connection.
class AiException extends RuntimeException {}

function ai_ready(): bool {return trim(getenv('ANTHROPIC_API_KEY')?:'')!=='';}
function audio_ready(): bool {return trim(getenv('OPENAI_API_KEY')?:'')!=='';}
function ai_model(string $default=MODEL_PLAN): string {return getenv('ANTHROPIC_MODEL')?:$default;}

function ai_messages(mixed $input): array {
 if(is_string($input))$input=[['role'=>'user','content'=>$input]];
 if(!is_array($input))throw new AiException('Samtalen kunne ikke læses. Dine ord er bevaret.',400);
 $messages=[];
 foreach($input as $message){
  if(!is_array($message)||!in_array($message['role']??'', ['user','assistant'],true)||!is_string($message['content']??null))throw new AiException('Samtalen kunne ikke læses. Dine ord er bevaret.',400);
  if(trim($message['content'])==='')continue;
  $messages[]=['role'=>$message['role'],'content'=>$message['content']];
 }
 if(!$messages||$messages[array_key_last($messages)]['role']!=='user')throw new AiException('Skriv en besked først.',400);
 // A check-in can start with the coach's question, before the first user turn.
 if($messages[0]['role']==='assistant')array_unshift($messages,['role'=>'user','content'=>'Fortsæt denne samtale.']);
 return $messages;
}

function anthropic(array $body,int $timeout=70): array {
 if(!ai_ready())throw new AiException('Claude er ikke tilsluttet endnu. Du kan stadig skrive, gemme og planlægge.',503);
 $curl=curl_init('https://api.anthropic.com/v1/messages');
 curl_setopt_array($curl,[CURLOPT_POST=>true,CURLOPT_RETURNTRANSFER=>true,CURLOPT_HTTPHEADER=>[
  'x-api-key: '.getenv('ANTHROPIC_API_KEY'),'anthropic-version: 2023-06-01','Content-Type: application/json'
 ],CURLOPT_POSTFIELDS=>json_encode($body,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR),CURLOPT_CONNECTTIMEOUT=>min(10,$timeout),CURLOPT_TIMEOUT=>$timeout]);
 coach_curl_progress($curl);
 $result=curl_exec($curl);$status=curl_getinfo($curl,CURLINFO_RESPONSE_CODE);curl_close($curl);
 if($result===false||$status<200||$status>=300){
  // Do not log prompts, responses or credentials.
  error_log('Anthropic request failed: HTTP '.$status);
  throw new AiException('Claude kunne ikke svare lige nu. Dit input er bevaret. Prøv igen; kontrollér nøgle og API-kredit hvis det fortsætter.',502);
 }
 try{$response=json_decode($result,true,512,JSON_THROW_ON_ERROR);}catch(JsonException){throw new AiException('Svaret fra Claude kunne ikke læses. Dit input er bevaret. Prøv igen.',502);}
 if(!is_array($response))throw new AiException('Svaret fra Claude kunne ikke læses. Dit input er bevaret. Prøv igen.',502);
 return $response;
}

function ai_response_json(array $response): array {
 // Refusals and token limits may return HTTP 200 without a complete structured result.
 if(($response['stop_reason']??'')!=='end_turn')throw new AiException('Claude kunne ikke færdiggøre svaret. Dit input er bevaret. Prøv igen.',502);
 $text='';foreach($response['content']??[] as $block)if(($block['type']??'')==='text')$text.=$block['text']??'';
 try{$data=json_decode($text,false,512,JSON_THROW_ON_ERROR);}catch(JsonException){throw new AiException('Svaret fra Claude kunne ikke læses. Dit input er bevaret. Prøv igen.',502);}
 if(!$data instanceof stdClass)throw new AiException('Svaret fra Claude kunne ikke læses. Dit input er bevaret. Prøv igen.',502);
 return json_decode($text,true,512,JSON_THROW_ON_ERROR);
}

function ai_request_body(string $instructions,mixed $input,array $schema,int $max,string $model,?string $cachePrefix=null): array {
 // Cache only an explicitly stable prefix. Changing context/messages always remain fresh input.
 // Five-minute writes cost 1.25x; one reuse already pays for that overhead.
 $cachePrefix??=ai_instructions();$system=$instructions;
 if($cachePrefix!==''&&str_starts_with($instructions,$cachePrefix)){
  $system=[['type'=>'text','text'=>$cachePrefix,'cache_control'=>['type'=>'ephemeral']]];
  $suffix=substr($instructions,strlen($cachePrefix));if(trim($suffix)!=='')$system[]=['type'=>'text','text'=>$suffix];
 }
 return ['model'=>ai_model($model),'system'=>$system,'messages'=>ai_messages($input),
  'max_tokens'=>$max,'output_config'=>['format'=>['type'=>'json_schema','schema'=>$schema]]];
}

function ai_json(string $instructions,mixed $input,string $name,array $schema,int $max=4000,string $model=MODEL_PLAN): array {
 return ai_response_json(anthropic(ai_request_body($instructions,$input,$schema,$max,$model)));
}

const AI_TOOL_ROUNDS=3;
const AI_TOOL_CALLS=8;
const AI_TOOL_SECONDS=90;

// Keep tool-use blocks intact, then return all corresponding results together before asking Claude again.
// The callbacks make the boundary testable without API calls or model-selected writes.
function ai_tool_loop(array $body,array $tools,callable $request,callable $runTool,?array &$trace=null,?callable $progress=null,int $seconds=AI_TOOL_SECONDS): array {
 $trace=[];$calls=0;$deadline=microtime(true)+$seconds;$allowed=array_column($tools,'name');$body['tools']=$tools;
 for($round=0;$round<=AI_TOOL_ROUNDS;$round++){
  $remaining=(int)ceil($deadline-microtime(true));
  if($remaining<=0)throw new AiException('Opslaget tog for lang tid. Dit input er bevaret. Prøv igen.',502);
  $finished=$round===AI_TOOL_ROUNDS||$calls>=AI_TOOL_CALLS||$remaining<=20;
  $body['tool_choice']=['type'=>$finished?'none':'auto'];
  if($finished){$limitInstruction="\nOpslagsgrænsen er nået. Svar ud fra de fundne oplysninger. Sig kort, hvis en nødvendig oplysning mangler; opfind den aldrig.";if(is_array($body['system']))$body['system'][]=['type'=>'text','text'=>$limitInstruction];else $body['system'].=$limitInstruction;}
  coach_progress($progress,'model','working','model-'.$round);
  $response=$request($body,min(70,$remaining));
  if(($response['stop_reason']??'')!=='tool_use'){$reply=ai_response_json($response);coach_progress($progress,'model','done','model-'.$round);return $reply;}
  if($finished)throw new AiException('Claude kunne ikke afslutte opslagene. Dit input er bevaret. Prøv igen.',502);
  $uses=array_values(array_filter($response['content']??[],fn($block)=>($block['type']??'')==='tool_use'));
  if(!$uses)throw new AiException('Opslaget fra Claude kunne ikke læses. Dit input er bevaret.',502);
  $body['messages'][]=['role'=>'assistant','content'=>$response['content']];$results=[];$ids=[];
  foreach($uses as $use){
   $id=$use['id']??'';
   if(!is_string($id)||$id===''||isset($ids[$id]))throw new AiException('Opslaget fra Claude kunne ikke læses. Dit input er bevaret.',502);
   $ids[$id]=true;$name=$use['name']??'';$ok=false;$progressStep='tool-'.$round.'-'.count($ids);
   try{
    if($calls>=AI_TOOL_CALLS)throw new InvalidArgumentException('Opslagsgrænsen er nået.');
    if(microtime(true)>$deadline-20)throw new InvalidArgumentException('Opslagstiden er brugt. Svar ud fra de fundne oplysninger.');
    $calls++;
    if(!is_string($name)||!in_array($name,$allowed,true))throw new InvalidArgumentException('Værktøjet findes ikke. Brug kun de angivne læseværktøjer.');
    if(!is_array($use['input']??null))throw new InvalidArgumentException('Argumenterne skal være et objekt.');
    $phase=$name;
    if($name==='search_records'&&!empty($use['input']['kinds'])&&is_array($use['input']['kinds'])&&count(array_filter($use['input']['kinds'],'is_string'))===count($use['input']['kinds'])&&!array_diff($use['input']['kinds'],['event','day','series','place']))$phase='calendar';
    coach_progress($progress,$phase,'working',$progressStep);
    $data=$runTool($name,$use['input']);
    $content=json_encode(['data_only'=>true,'result'=>$data],JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR);
    if(mb_strlen($content)>18000)throw new InvalidArgumentException('Opslaget er for stort. Bed om færre resultater eller et kortere uddrag.');
    $ok=true;
   }catch(InvalidArgumentException $e){$content=json_encode(['error'=>$e->getMessage()],JSON_UNESCAPED_UNICODE);}
   catch(Throwable){$content='{"error":"Opslaget mislykkedes. Prøv en enklere søgning, eller sig at oplysningerne mangler."}';}
   $results[]=['type'=>'tool_result','tool_use_id'=>$id,'content'=>$content,'is_error'=>!$ok];
   $trace[]=['tool'=>in_array($name,$allowed,true)?$name:'unknown','ok'=>$ok];
   coach_progress($progress,$phase??'lookup',$ok?'done':'error',$progressStep);unset($phase);
  }
  $body['messages'][]=['role'=>'user','content'=>$results];
 }
 throw new AiException('Claude kunne ikke færdiggøre svaret. Dit input er bevaret.',502);
}

function ai_agent_json(string $instructions,mixed $input,string $name,array $schema,int $max=2000,string $model=MODEL_CHAT,?array &$trace=null,?callable $progress=null,bool $spoken=false): array {
 set_time_limit(240);
 // Put the shared lookup rules before the changing calendar/memory context, so both stay cacheable.
 $base=ai_instructions();$cachePrefix='';
 if(str_starts_with($instructions,$base)){$cachePrefix=$base."\n".retrieval_instructions();$instructions=$cachePrefix.substr($instructions,strlen($base));}
 else $instructions.="\n".retrieval_instructions();
 $body=ai_request_body($instructions,$input,$schema,$max,$model,$cachePrefix);
 if($spoken){$body['output_config']['effort']='low';if(str_starts_with($body['model'],'claude-sonnet-5-5'))$body['thinking']=['type'=>'between_tools'];}
 return ai_tool_loop($body,retrieval_tools(),'anthropic','retrieval_dispatch',$trace,$progress,$spoken?25:AI_TOOL_SECONDS);
}
