<?php
require dirname(__DIR__).'/src/bootstrap.php';
header('Cache-Control: no-store');header('Referrer-Policy: no-referrer');
$key=$_SERVER['HTTP_X_CRON_KEY']??($_GET['key']??'');$expected=getenv('CRON_TOKEN')?:'';
if(!$expected||!hash_equals($expected,(string)$key))json_response(['error'=>'Cron kræver en gyldig nøgle. Kopiér cron-URL i appens Indstillinger.'],403);
try{require dirname(__DIR__).'/src/reminders.php';json_response(run_reminders());}catch(Throwable $e){error_log('Cron failed: '.get_class($e));json_response(['error'=>'Påmindelser kunne ikke behandles.'],500);}
