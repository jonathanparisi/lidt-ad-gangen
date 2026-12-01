<?php
require __DIR__.'/bootstrap.php';
if(PHP_SAPI!=='cli')exit(1);
try{echo json_encode(run_siri_jobs()),PHP_EOL;}catch(Throwable $e){error_log('Siri worker failed: '.get_class($e));exit(1);}
