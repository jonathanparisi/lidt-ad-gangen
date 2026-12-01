<?php
require dirname(__DIR__).'/src/bootstrap.php';
$count=0;function check(bool $ok,string $name): void {global $count;$count++;if(!$ok)throw new RuntimeException($name);echo "ok $name\n";}
// Two Google lookups per appointment: the day before and once in the hour before leaving. Every device shares them.
$day=shift_date(date('Y-m-d'),2);$seen=0;$routeDay=$day;
$fake=function(array $body)use(&$seen,&$routeDay){$seen++;$dep=strtotime($routeDay.' 17:21');return ['routes'=>[['duration'=>'1980s','distanceMeters'=>9000,'legs'=>[['steps'=>[['travelMode'=>'WALK','staticDuration'=>'300s','distanceMeters'=>300],['travelMode'=>'TRANSIT','staticDuration'=>'900s','transitDetails'=>['stopDetails'=>['departureTime'=>gmdate('c',$dep),'arrivalTime'=>gmdate('c',$dep+900),'departureStop'=>['name'=>'Sydby St.'],'arrivalStop'=>['name'=>'Torvet St.']],'transitLine'=>['nameShort'=>'B'],'headsign'=>'Nordby','stopCount'=>4]],['travelMode'=>'WALK','staticDuration'=>'300s','distanceMeters'=>300]]]]]]];};
directions_settings_save(['homeAddress'=>'Hjemmevej 10','mode'=>'TRANSIT','automatic'=>true]);
$party=event_save(['title'=>'Julefrokost','date'=>$day,'time'=>'18:00','end'=>'22:00','place'=>'Dahl & Dahl','location'=>'Dronningens Tværgade 6, København']);
$at=fn($d,$t)=>strtotime($d.' '.$t);
check(directions_automatic($party,'outbound',$fake,$at(shift_date($day,-2),'10:00'))['status']==='not-yet'&&$seen===0,'two days before: no lookup');
check(directions_automatic($party,'outbound',$fake,$at(shift_date($day,-1),'19:00'))['status']==='ready'&&$seen===1,'the day before: one lookup');
foreach(['20:00','23:30'] as $t)directions_automatic($party,'outbound',$fake,$at(shift_date($day,-1),$t));
foreach(['08:00','12:00','15:30'] as $t)$r=directions_automatic($party,'outbound',$fake,$at($day,$t));
check($seen===1&&!empty($r['cached']),'reloads, other devices and the morning reuse it');
directions_automatic($party,'outbound',$fake,$at($day,'16:30'));check($seen===2,'one fresh check within the hour before leaving');
directions_automatic($party,'outbound',$fake,$at($day,'16:50'));directions_automatic($party,'outbound',$fake,$at($day,'17:05'));check($seen===2,'and only one');
$on=directions_automatic($party,'outbound',$fake,$at($day,'17:30'));check($on['status']==='ready'&&$seen===2,'on the way the planned trip stays, with no new lookup');
// Something that changes where the trip starts (an appointment just before) gives one new lookup.
$routeDay=shift_date($day,1);$party2=event_save(['title'=>'Middag','date'=>shift_date($day,1),'time'=>'18:00','end'=>'21:00','place'=>'Restaurant','location'=>'Restaurantvej 1, København']);
directions_automatic($party2,'outbound',$fake,$at($day,'20:00'));$before=$seen;
event_save(['title'=>'Kaffe','date'=>shift_date($day,1),'time'=>'16:00','end'=>'17:00','place'=>'Café','location'=>'Cafévej 2, København']);
directions_automatic(event_get($party2['id']),'outbound',$fake,$at($day,'21:00'));check($seen===$before+1,'a new appointment before it changes the start: one new lookup');
directions_automatic(event_get($party2['id']),'outbound',$fake,$at($day,'22:00'));check($seen===$before+1,'then it is kept again');
// After the appointment the route is deleted.
directions_cache_get('x',$at(shift_date($day,1),'23:59'));check(directions_cache_get($party['id'],$at(shift_date($day,1),'23:59'))===null,'the route is deleted when the appointment is over');
echo "$count route cache checks passed\n";
