<?php
// Workflow events, not model reasoning. No network or application data required.
require dirname(__DIR__).'/src/bootstrap.php';
$failed=0;$checks=0;$check=function($label,$ok)use(&$failed,&$checks){$checks++;echo ($ok?'ok ':'FAIL ').$label."\n";if(!$ok)$failed++;};
$check('memory lookup has a concrete working label',coach_progress_event('search_memory')['label']==='Søger i hukommelsen…');
$check('completed lookup uses past tense',coach_progress_event('read_record','done')['label']==='Læste en relevant kilde');
$check('unknown phases cannot inject a label',!str_contains(json_encode(coach_progress_event("private\ntext")),'private'));
$event=coach_progress_event('context','working','context');$frame=coach_event_frame('progress',$event);
$check('SSE framing has a named event and an exact JSON payload',$frame==="event: progress\ndata: ".json_encode($event,JSON_UNESCAPED_UNICODE)."\n\n");
$reply=['text'=>"æøå\nEt svar",'complete'=>true,'options'=>[]];$frame=coach_event_frame('reply',$reply);
$check('newlines in the answer cannot break event framing',substr_count($frame,"\n\n")===1&&str_contains($frame,'\\nEt svar'));
try{coach_event_frame("reply\nevent: error",[]);$invalid=false;}catch(InvalidArgumentException){$invalid=true;}
$check('event names cannot inject frames',$invalid);
$check('progress streaming is off for ordinary JSON requests',!CoachProgressStream::active());

$final=['stop_reason'=>'end_turn','content'=>[['type'=>'text','text'=>'{"text":"Et svar","complete":true,"options":[]}']]];
$tool=['type'=>'tool_use','id'=>'tool-a','name'=>'search_memory','input'=>['query'=>'private-query-sentinel']];
$requestCount=0;$events=[];$request=function($body)use(&$requestCount,$tool,$final){$requestCount++;return $requestCount===1?['stop_reason'=>'tool_use','content'=>[['type'=>'thinking','thinking'=>'private-thought-sentinel','signature'=>'opaque'],$tool]]:$final;};
$body=ai_request_body('private-prompt-sentinel','Hej',obj(['text'=>str(),'complete'=>['type'=>'boolean'],'options'=>strs()]),2000,MODEL_CHAT);
$notify=function($event)use(&$events){$events[]=$event;};
$out=ai_tool_loop($body,retrieval_tools(),$request,fn()=>['matches'=>[['text'=>'private-result-sentinel']]],$trace,$notify);
$check('progress leaves the final chat contract unchanged',$out===['text'=>'Et svar','complete'=>true,'options'=>[]]);
$check('events follow real model and lookup execution',array_column($events,'phase')===['model','search_memory','search_memory','model','model']&&array_column($events,'state')===['working','working','done','working','done']);
$check('lookup start and completion have the same stable id',$events[1]['id']===$events[2]['id']);
$serialized=json_encode($events);
$check('progress contains no prompt, thinking, query or result text',!str_contains($serialized,'private-'));

$requestCount=0;$events=[];
ai_tool_loop($body,retrieval_tools(),$request,fn()=>throw new RuntimeException('private-error-sentinel'),$trace,$notify);
$check('a failed lookup emits a safe error and continues',$events[2]['state']==='error'&&end($events)['state']==='done'&&!str_contains(json_encode($events),'private-'));
$events=[];try{ai_tool_loop($body,retrieval_tools(),fn()=>['stop_reason'=>'max_tokens','content'=>[]],fn()=>[],$trace,$notify);$invalid=false;}catch(AiException){$invalid=true;}
$check('an incomplete answer is not announced as complete',$invalid&&array_column($events,'state')===['working']);

$requestCount=0;$events=[];$calendar=$tool;$calendar['name']='search_records';$calendar['input']=['kinds'=>['event','day']];
$calendarRequest=function($body)use(&$requestCount,$calendar,$final){$requestCount++;return $requestCount===1?['stop_reason'=>'tool_use','content'=>[$calendar]]:$final;};
ai_tool_loop($body,retrieval_tools(),$calendarRequest,fn()=>['matches'=>[]],$trace,$notify);
$check('calendar-only lookups have a specific calendar status',$events[1]['phase']==='calendar');
echo "$checks checks, $failed failures\n";exit($failed?1:0);
