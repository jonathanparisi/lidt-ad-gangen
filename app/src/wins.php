<?php
declare(strict_types=1);
// Wins: things the user did although they were hard. A log of evidence (CBT's positive data log, self-efficacy
// from mastery experiences), not points or streaks: nothing can be lost, and missing a day costs nothing.

function win_save(string $text, string $hard, string $kind, string $ref, string $day): ?array {
 $text=trim(mb_substr($text,0,200));if($text==='')return null;
 $day=iso_date($day)?:date('Y-m-d');$id='win-'.substr(hash('sha256',$kind.'|'.$ref.'|'.mb_strtolower($text)),0,16);
 $q=db()->prepare('SELECT 1 FROM records WHERE id=?');$q->execute([$id]);if($q->fetchColumn())return null;
 $w=['text'=>$text,'hard'=>trim(mb_substr($hard,0,160)),'kind'=>$kind,'ref'=>$ref,'created'=>time()];
 db()->prepare('INSERT INTO records VALUES(?,?,?,?,?)')->execute([$id,'win',$day,json_encode($w,JSON_UNESCAPED_UNICODE),time()]);
 return ['id'=>$id,'day'=>$day]+$w;
}
function wins_recent(int $limit=6): array {
 $q=db()->prepare("SELECT day,payload FROM records WHERE kind='win' ORDER BY day DESC, updated DESC LIMIT ?");$q->execute([$limit]);
 return array_map(fn($r)=>['day'=>$r['day']]+json_decode($r['payload'],true),$q->fetchAll(PDO::FETCH_ASSOC));
}
function wins_count(string $from, string $to): int {$q=db()->prepare("SELECT COUNT(*) FROM records WHERE kind='win' AND day BETWEEN ? AND ?");$q->execute([$from,$to]);return (int)$q->fetchColumn();}
// For the coach: recent evidence it can point to when doubt talks, never as reassurance about a worry.
function wins_context(): string {
 $wins=wins_recent();if(!$wins)return '';
 return "Det brugeren har klaret for nylig (beviser, data):\n".implode("\n",array_map(fn($w)=>'- '.$w['day'].' · '.$w['text'].($w['hard']?' (svært: '.$w['hard'].')':''),$wins));
}
// Going through with an appointment that was hard beforehand, or that turned out hard, is a win too.
function win_from_event(array $e): ?array {
 if(empty($e['outcome'])||(!$e['concerns']&&$e['outcome']!=='Svært'))return null;
 return win_save('Du gennemførte: '.$e['title'],$e['concerns']?implode('; ',array_slice($e['concerns'],0,2)):'det var svært undervejs','aftale',$e['id'],$e['date']);
}
