<?php
require dirname(__DIR__).'/src/bootstrap.php';

function check(bool $condition, string $message): void {
 if (!$condition) throw new RuntimeException($message);
 echo "ok $message\n";
}

putenv('FOOD_API_URL');
putenv('BUDGET_API_URL');
$unexpected = static fn() => throw new RuntimeException('Unexpected request');
check(finance_data(false, $unexpected)['configured'] === false && budget_data(false, $unexpected)['configured'] === false,
 'finance feeds are disabled on a fresh installation');

putenv('FOOD_API_URL=https://finance.example.test/history');
$history = finance_data(false, static function (string $url, array $headers): array {
 if ($url !== 'https://finance.example.test/history' || $headers !== []) throw new RuntimeException('Unexpected food history request');
 return ['currency' => 'DKK', 'months' => []];
});
check($history['configured'] && $history['data']['months'] === [], 'a food adapter needs no provider name or token');

putenv('BUDGET_API_URL=https://finance.example.test/budget?locale=da');
putenv('BUDGET_API_TOKEN=synthetic-test-token');
$month = (new DateTimeImmutable('now', new DateTimeZone('Europe/Copenhagen')))->format('Y-m');
$categories = [['name' => 'Dagligvarer', 'group' => 'variable', 'budget' => 2400, 'spent' => 1480]];
$reply = budget_data(false, static function (string $url, array $headers) use ($month, $categories): array {
 parse_str(parse_url($url, PHP_URL_QUERY), $query);
 if ($query !== ['locale' => 'da', 'month' => $month] || $headers !== ['Authorization: Bearer synthetic-test-token']) {
  throw new RuntimeException('Unexpected monthly budget request');
 }
 return ['currency' => 'DKK', 'month' => $month, 'categories' => $categories];
});
check($reply['configured'] && $reply['data']['categories'] === $categories, 'budget data is read from the configured API for the current month');

$bad = budget_data(true, static fn() => ['currency' => 'DKK', 'month' => '2000-01', 'categories' => []]);
check($bad['stale'] && $bad['data']['categories'] === $categories, 'an invalid refresh keeps the last budget for the same month');
putenv('BUDGET_API_URL=https://other.example.test/budget');
$changed = budget_data(false, static fn() => throw new RuntimeException('Offline adapter'));
check($changed['configured'] && $changed['stale'] && $changed['data'] === null, 'a different adapter cannot get the previous adapter’s budget');
