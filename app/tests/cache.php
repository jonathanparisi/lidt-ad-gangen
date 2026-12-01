<?php
// Stable prompt prefixes must survive new turns and tool-budget changes. No API or database.
require dirname(__DIR__).'/src/bootstrap.php';
$failed=0;$checks=0;$check=function(string $label,bool $ok)use(&$failed,&$checks){$checks++;echo ($ok?'ok ':'FAIL ').$label."\n";if(!$ok)$failed++;};
$schema=obj(['text'=>str(),'complete'=>['type'=>'boolean'],'options'=>strs()]);
$static=ai_instructions();$suffix="\nCalendar today: synthetic-10:15. Memory: synthetic-current.";
$turns=[['role'=>'user','content'=>'Syntetisk besked']];
$body=ai_request_body($static.$suffix,$turns,$schema,2000,MODEL_CHAT);
$check('shared coach instructions have a five-minute ephemeral breakpoint',$body['system'][0]===['type'=>'text','text'=>$static,'cache_control'=>['type'=>'ephemeral']]);
$check('current calendar and memory remain uncached',$body['system'][1]===['type'=>'text','text'=>$suffix]);
$check('splitting preserves every instruction byte',implode('',array_column($body['system'],'text'))===$static.$suffix);
$next=ai_request_body($static."\nCalendar updated: synthetic-11:00.",[...$turns,['role'=>'assistant','content'=>'Hej'],['role'=>'user','content'=>'Ny besked']],$schema,2000,MODEL_CHAT);
$check('new calendar and messages reuse only the identical stable prefix',$body['system'][0]===$next['system'][0]&&$body['system'][1]!==$next['system'][1]&&$next['messages'][2]['content']==='Ny besked');
$check('conversation messages do not gain cache markers',$body['messages']===$turns&&!isset($body['cache_control']));
$plain=ai_request_body('Task-specific instructions without a reusable prefix','Hej',$schema,2000,MODEL_CHAT);
$check('one-off extraction prompts are not blindly cached',is_string($plain['system'])&&!isset($plain['cache_control']));
$fullPrefix=$static."\n".retrieval_instructions();
$agent=ai_request_body($fullPrefix.$suffix,$turns,$schema,2000,MODEL_CHAT,$fullPrefix);
$check('stable retrieval rules fit in the same breakpoint',$agent['system'][0]['text']===$fullPrefix&&count($agent['system'])===2);
$only=ai_request_body($static,$turns,$schema,2000,MODEL_CHAT);
$check('an empty context adds no invalid empty text block',count($only['system'])===1);
$mismatch=ai_request_body('Actual instructions',$turns,$schema,2000,MODEL_CHAT,'Different prefix');
$check('a mismatched prefix cannot replace actual instructions',$mismatch['system']==='Actual instructions');

$requests=[];$executed=0;$final=['stop_reason'=>'end_turn','content'=>[['type'=>'text','text'=>'{"text":"Svar","complete":true,"options":[]}']]];
$request=function($b)use(&$requests,$final){$requests[]=$b;return $b['tool_choice']['type']==='none'?$final:['stop_reason'=>'tool_use','content'=>[['type'=>'tool_use','id'=>'t-'.count($requests),'name'=>'search_memory','input'=>['query'=>'synthetic']]]];};
$out=ai_tool_loop($agent,retrieval_tools(),$request,function()use(&$executed){$executed++;return ['matches'=>[]];},$trace);
$check('cached requests keep existing tool budgets and structured answers',$executed===AI_TOOL_ROUNDS&&count($requests)===AI_TOOL_ROUNDS+1&&$out['text']==='Svar');
$last=end($requests);
$check('tool limits append fresh instructions without altering the cached prefix',$last['system'][0]===$agent['system'][0]&&$last['system'][1]===$agent['system'][1]&&!isset($last['system'][2]['cache_control'])&&str_contains($last['system'][2]['text'],'Opslagsgrænsen er nået'));
$check('tool definitions are unchanged across lookup rounds',count(array_unique(array_map(fn($r)=>json_encode($r['tools']),$requests)))===1);
echo "$checks checks, $failed failures\n";exit($failed?1:0);
