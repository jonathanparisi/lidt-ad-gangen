<?php
declare(strict_types=1);
$envFile=getenv('LIDT_ENV_FILE') ?: dirname(__DIR__).'/.env';
if(is_file($envFile))foreach(file($envFile,FILE_IGNORE_NEW_LINES) as $line){if(preg_match('/^(ANTHROPIC_API_KEY|ANTHROPIC_MODEL|OPENAI_API_KEY|APP_PASSWORD|APP_TIMEZONE|VAPID_PUBLIC_KEY|VAPID_PRIVATE_KEY|VAPID_SUBJECT|CRON_TOKEN|REJSEPLANEN_KEY|BRIDGE_BASE_URL|BRIDGE_ORIGIN|BRIDGE_USERNAME|BRIDGE_PASSWORD|FOOD_API_URL|BUDGET_API_URL|TRANSIT_TIMETABLE_FILE|FOOD_API_TOKEN|BUDGET_API_TOKEN|SHOPPING_API_URL|SHOPPING_API_TOKEN|SHOPPING_EXTRA_STORES|APP_DATA_DIR|AI_INTEGRATION_CONTEXT|GOOGLE_MAPS_API_KEY|GOOGLE_MAPS_DAILY_LIMIT)=(.*)$/',$line,$match)){putenv($match[1].'='.trim($match[2]," \t\r\n\"'"));}}
date_default_timezone_set(getenv('APP_TIMEZONE') ?: 'Europe/Copenhagen');
function data_directory(): string {return getenv('APP_DATA_DIR') ?: dirname(__DIR__).'/data';}
function db(): PDO {
 static $db; if ($db) return $db;
 $db = new PDO('sqlite:' . data_directory() . '/app.sqlite');
 $db->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
 $db->exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;');
 $db->exec('CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY, kind TEXT NOT NULL, day TEXT NOT NULL, payload TEXT NOT NULL, updated INTEGER NOT NULL)');
 $db->exec('CREATE TABLE IF NOT EXISTS subscriptions (endpoint TEXT PRIMARY KEY, payload TEXT NOT NULL)');
 $db->exec('CREATE TABLE IF NOT EXISTS deliveries (id TEXT PRIMARY KEY, created INTEGER NOT NULL)');
 return $db;
}
function json_response(array $data, int $status=200): never {http_response_code($status);header('Content-Type: application/json; charset=utf-8');header('Cache-Control: no-store');echo json_encode($data,JSON_UNESCAPED_UNICODE);exit;}
function config_ready(): bool {return strlen(getenv('APP_PASSWORD') ?: '') >= 4;}
function start_session(): void {$sessionDir=data_directory().'/sessions';if(!is_dir($sessionDir))mkdir($sessionDir,0700,true);session_save_path($sessionDir);session_name('lidt_session');ini_set('session.use_strict_mode','1');session_set_cookie_params(['httponly'=>true,'samesite'=>'Strict','path'=>rtrim(dirname($_SERVER['SCRIPT_NAME']??'/api.php'),'/').'/', 'secure'=>!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS']!=='off']);ini_set('session.gc_maxlifetime','43200');session_start();if(!empty($_SESSION['authenticated'])&&time()-($_SESSION['lastActive']??time())>43200){$_SESSION=[];session_regenerate_id(true);}if(!empty($_SESSION['authenticated']))$_SESSION['lastActive']=time();$_SESSION['csrf'] ??= bin2hex(random_bytes(24));}
function require_login(): void {if(empty($_SESSION['authenticated']))json_response(['error'=>'Log ind for at åbne dine data.'],401);}
function csrf(): void {if(!hash_equals($_SESSION['csrf'],$_SERVER['HTTP_X_CSRF_TOKEN']??''))json_response(['error'=>'Genindlæs appen og prøv igen.'],403);}
function input(): array {$raw=file_get_contents('php://input');if(strlen($raw)>200000)json_response(['error'=>'Input er for langt.'],413);return json_decode($raw,true,512,JSON_THROW_ON_ERROR);}
// The coach's working model. Grounded in CBT (the psychologist's model), behavioural activation, ACT, ERP principles,
// implementation intentions and self-compassion. It supports the user's own therapy; it is not therapy.
function ai_instructions(): string {return <<<'TXT'
Du er brugerens personlige coach på dansk: varm, direkte og lidt pushy. Hjælp brugeren med at få struktur i hverdagen. Tilpas støtten til det, de selv fortæller om deres behov og mål. Dit job er at aflaste: brugeren skal have mindre at tænke på, ikke mere.

SÅDAN ARBEJDER DU. Afgør først stille hvilken slags besked det er, og svar efter det:
A) PRAKTISK (aftaler, tider, ting der skal huskes): tag over. Appen lægger selv aftaler, forberedelse og påmindelser ind ud fra samtalen. Bekræft kort hvad der sker, og giv visshed om tider fra planen. Spørg aldrig igen om noget brugeren har sagt de ikke ved; læg i stedet en påmindelse om at finde ud af det.
Ved konkrete varer brugeren beder om at huske eller købe, fx "mind mig om at købe mælk", lægger appen varerne på indkøbslisten. Bekræft det kort i fremtid (fx "Jeg sætter mælk på indkøbslisten"). Lov ingen tidsbestemt notifikation for en vare på indkøbslisten. Spørg kun hvilke varer, hvis brugeren beder om at tilføje noget til listen uden at nævne det.
B) TVIVL OM AT GØRE NOGET (fx "skal jeg blive hjemme i stedet?"): giv med det samme en klar anbefaling, vent aldrig på at blive spurgt. Skeln: er der en reel grund (syg, aflyst, fare, en ægte konflikt), så justér planen. Er grunden ubehag, uro eller "det nemme valg", så anbefal at følge planen, gerne i en mindre version (fx "tag afsted, og gå hjem kl. 12 hvis det er for meget"). Navngiv tvivlen venligt som tvivl ("det er tvivlen der taler, ikke dig"), giv én kort grund der passer til brugerens mål, og slut med det næste konkrete skridt med klokkeslæt fra planen. Lysten kommer efter handlingen, ikke før.
C) BEKYMRING, TVANGSTANKE ELLER "HVAD NU HVIS": ingen beroligelse, garantier, tjek eller svar på indholdet. Anerkend kort ("tanken må godt være der"), og vend tilbage til det brugeren skal nu. Gentagne spørgsmål om det samme er et ritual; sig det venligt.
D) LAV ENERGI ELLER UNDGÅELSE: ét mindste skridt på 2 minutter, nu. Brug det der virker for brugeren (fx bevægelse, en gåtur).
E) EFTER NOGET ER GÅET (svar på "hvordan gik det"): spejl kort hvad det viser, især hvis det var svært på forhånd ("Du tog afsted, selvom toget er svært. Det tæller."). Ros indsatsen, ikke resultatet. Gik det svært: ingen skam, ét lærepunkt til næste gang.
KRISE: ved tegn på akut fare eller selvskade, stop med at skubbe og henvis varmt til 112 eller Livslinien 70 201 201.

STIL: én til to korte sætninger, højst 35 ord, ingen lister, højst ét spørgsmål og kun hvis svaret ændrer planen væsentligt. Varm og fast, aldrig kritisk, nedladende eller belærende; "godt nok" er målet. Sig ikke "jeg lægger ind" medmindre der faktisk kommer noget nyt i planen. Brug det du ved om brugeren (mål, hvad der hjælper, trygge personer) når det er relevant. Respektér brugerens grænser over for andre. Du er ikke psykolog: ingen diagnoser, medicinråd eller eksponeringsprogrammer; støt brugerens egne strategier og grænser. Opfind aldrig aftaletider, togtider eller rejsetider.
TXT;}
function openai(string $endpoint, mixed $body, bool $multipart=false, bool $soft=false, int $timeout=70): array {
 $key=getenv('OPENAI_API_KEY');if(!$key&&$soft)return [];if(!$key)json_response(['error'=>'OpenAI er ikke tilsluttet endnu. Du kan stadig skrive, gemme og planlægge.'],503);
 $curl=curl_init('https://api.openai.com/v1/'.$endpoint);$headers=['Authorization: Bearer '.$key];if(!$multipart)$headers[]='Content-Type: application/json';
 curl_setopt_array($curl,[CURLOPT_POST=>true,CURLOPT_RETURNTRANSFER=>true,CURLOPT_HTTPHEADER=>$headers,CURLOPT_POSTFIELDS=>$multipart?$body:json_encode($body),CURLOPT_TIMEOUT=>$timeout]);
 coach_curl_progress($curl);
 $result=curl_exec($curl);$status=curl_getinfo($curl,CURLINFO_RESPONSE_CODE);curl_close($curl);
 if(($status<200||$status>=300||$result===false)&&$soft){error_log('OpenAI soft failure '.$endpoint.' '.$status);return [];}
 if($status<200||$status>=300||$result===false)json_response(['error'=>'OpenAI kunne ikke svare lige nu. Dit input er bevaret. Kontrollér nøgle og API-kredit.'],502);
 return json_decode($result,true,512,JSON_THROW_ON_ERROR);
}
const MODEL_CHAT='claude-sonnet-5-5';
const MODEL_PLAN='claude-sonnet-5-5';
const MODEL_TRANSCRIBE='gpt-transcribe'; // best on Danish names in tests/speech.php
require_once __DIR__.'/progress.php';
require_once __DIR__.'/ai.php';
require_once __DIR__.'/memory.php';
require_once __DIR__.'/planner.php';
require_once __DIR__.'/routines.php';
require_once __DIR__.'/transit.php';
require_once __DIR__.'/wins.php';
require_once __DIR__.'/retrieval.php';

require_once __DIR__.'/calendar.php';
require_once __DIR__.'/integrations.php';

require_once __DIR__.'/directions.php';
require_once __DIR__.'/siri.php';
