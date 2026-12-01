<?php
declare(strict_types=1);
require dirname(__DIR__).'/src/bootstrap.php';
header('Content-Type: text/plain; charset=utf-8');header('Cache-Control: no-store, private');header('Referrer-Policy: no-referrer');header('X-Content-Type-Options: nosniff');
try {
 $method=$_SERVER['REQUEST_METHOD']??'GET';
 if(!in_array($method,['GET','POST'],true)){header('Allow: GET, POST');throw new AiException('Brug GET eller POST til at sende en besked.',405);}
 $key=$_SERVER['HTTP_X_SIRI_KEY']??($_GET['key']??'');
 if(preg_match('/^Bearer (.+)$/i',$_SERVER['HTTP_AUTHORIZATION']??'',$match))$key=$match[1];
 if(!siri_authorized($key))throw new AiException('Siri-adgangen kræver din private nøgle. Find adressen under Indstillinger og Siri-genvej i appen.',403);
 $data=$_GET;
 if($method==='POST'){
  if((int)($_SERVER['CONTENT_LENGTH']??0)>60000)throw new AiException('Beskeden er for lang. Send en kortere besked.',413);
  if(str_starts_with(strtolower($_SERVER['CONTENT_TYPE']??''),'application/json')){
   $raw=file_get_contents('php://input',false,null,0,60001);if(strlen($raw)>60000)throw new AiException('Beskeden er for lang. Send en kortere besked.',413);
   try{$body=json_decode($raw,true,32,JSON_THROW_ON_ERROR);}catch(JsonException){throw new AiException('Beskeden kunne ikke læses. Send et JSON-objekt med message.',400);}
   if(!is_array($body)||array_is_list($body))throw new AiException('Send et JSON-objekt med message.',400);$data=$body;
  }else $data=$_POST;
 }
 $message=siri_message($data['message']??null);$requestId=$data['requestId']??'';
 if(!is_string($requestId))throw new AiException('Beskedens id er ugyldigt.',400);
 // Finish a started turn even if the phone stops waiting; both words and reply remain in the app.
 ignore_user_abort(true);$reply=siri_turn($message,$requestId);echo $reply['text'];
}catch(AiException $e){http_response_code(in_array($e->getCode(),[400,403,405,409,413,429,502,503],true)?$e->getCode():502);echo $e->getMessage();}
catch(Throwable $e){error_log('Siri request failed: '.get_class($e));http_response_code(503);echo 'Coachen er optaget lige nu. Prøv igen om et øjeblik.';}
