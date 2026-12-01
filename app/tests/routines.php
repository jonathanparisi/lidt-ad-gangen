<?php
require dirname(__DIR__).'/src/bootstrap.php';
$checks=0;function check(bool $ok,string $name): void {global $checks;$checks++;if(!$ok)throw new RuntimeException($name);echo "ok $name\n";}
function tasks_on(string $d): array {$q=db()->prepare('SELECT payload FROM records WHERE id=?');$q->execute(['day-'.$d]);return json_decode($q->fetchColumn()?:'{"tasks":[]}',true)['tasks'];}
function week_tasks(string $from): array {$all=[];for($i=0;$i<7;$i++)foreach(tasks_on(shift_date($from,$i)) as $t)if(!empty($t['routine']))$all[$t['routine']]=shift_date($from,$i);return $all;}
// 2026-11-09 is a Monday.
$monday='2026-11-09';
check(ensure_routines($monday)===3,'a week gets shopping, laundry and cleaning once each');
$placed=week_tasks($monday);check($placed===['clean'=>'2026-11-11','shop'=>'2026-11-14','wash'=>'2026-11-15'],'defaults are Wednesday, Saturday and Sunday');
check(ensure_routines($monday)===0&&ensure_routines('2026-11-10')===0,'opening the app again adds nothing');
$clean=tasks_on('2026-11-11')[0];check($clean['done']===false&&$clean['time']===''&&str_starts_with($clean['title'],'Gør rent: '),'cleaning is a small untimed to-do with one area');
db()->prepare('UPDATE records SET payload=? WHERE id=?')->execute(['{"tasks":[]}','day-2026-11-14']);ensure_routines('2026-11-12');check(tasks_on('2026-11-14')===[],'a routine the user removed stays away that week');
ensure_routines('2026-11-16');check(week_tasks('2026-11-16')===['clean'=>'2026-11-18','shop'=>'2026-11-21','wash'=>'2026-11-22'],'next week comes by itself');
check(tasks_on('2026-11-18')[0]['title']!==$clean['title'],'cleaning alternates between two areas');
// Busy day: three appointments on Wednesday the 25th moves cleaning to Thursday.
foreach(['09:00','12:00','15:00'] as $t)event_save(['title'=>'Aftale '.$t,'date'=>'2026-11-25','time'=>$t,'place'=>'','type'=>'aftale','concerns'=>[],'source'=>'test','created'=>time()]);
ensure_routines('2026-11-23');$moved=tasks_on('2026-11-26');check(tasks_on('2026-11-25')===[]&&count($moved)===1&&str_contains($moved[0]['note'],'Flyttet fra onsdag'),'a busy day moves the routine to the next calm day and says so');
// Away on a trip over the weekend: no shopping or laundry that week, and no catching up.
event_save(['title'=>'London','date'=>'2026-12-04','until'=>'2026-12-07','time'=>'','place'=>'London','type'=>'rejse','concerns'=>[],'source'=>'test','created'=>time()]);
ensure_routines('2026-11-30');$away=week_tasks('2026-11-30');check(array_keys($away)===['clean'],'routines are skipped while the user is away');
check(ensure_routines('2026-12-01')===0,'skipped routines are not made up later in the week');
// Settings: turn laundry off and shop on Thursdays.
db()->prepare('INSERT INTO records VALUES(?,?,?,?,?)')->execute(['settings','settings','',json_encode(['routines'=>['wash'=>['on'=>false],'shop'=>['weekday'=>4]]]),time()]);
ensure_routines('2026-12-14');check(week_tasks('2026-12-14')===['clean'=>'2026-12-16','shop'=>'2026-12-17'],'the user chooses the days and can turn a routine off');
// Not a debt: after two days an undone routine is gone from the coach's view and never "IKKE NÅET".
$t=['title'=>'Vask tøj','routine'=>'wash','done'=>false];
check(!routine_expired($t,'2026-11-15','2026-11-17')&&routine_expired($t,'2026-11-15','2026-11-18'),'an undone routine lets go after two days');
check(!routine_expired(['title'=>'Ring til tandlægen','done'=>false],'2026-11-01','2026-11-18'),'ordinary to-dos are not affected');
$context=plan_context('2026-11-13');check(str_contains($context,'Gør rent')&&str_contains($context,'(fast ugentlig rutine)')&&!preg_match('/IKKE NÅET · Gør rent/u',$context),'the coach sees a late routine as open, not as missed');
check(!str_contains(plan_context('2026-11-20'),'2026-11-11'),'the coach no longer sees last week\'s undone routine');
echo "$checks routine checks passed\n";
