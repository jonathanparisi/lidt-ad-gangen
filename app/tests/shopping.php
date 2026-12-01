<?php
require dirname(__DIR__).'/src/bootstrap.php';
require dirname(__DIR__).'/src/shopping.php';

function check(bool $condition, string $message): void {
 if (!$condition) throw new RuntimeException($message);
 echo "ok $message\n";
}

putenv('SHOPPING_API_URL');
$off = shopping_products('sukker', static fn() => throw new RuntimeException('Unexpected request'));
check($off === ['configured' => false, 'products' => [], 'unavailable' => false], 'product search is optional');

$manualId = 'bb040000-0000-0000-0000-000000000002';
$manual = shopping_change('POST', ['id' => $manualId, 'name' => 'Ris']);
check($manual['items'][0]['name'] === 'Ris', 'the list works without a product feed');
shopping_change('DELETE', ['id' => $manualId]);

putenv('SHOPPING_API_URL=https://products.example.test/catalog?locale=da');
putenv('SHOPPING_API_TOKEN=synthetic-test-token');
putenv('SHOPPING_EXTRA_STORES=Eksempelbutik, Føtex');
$base = ['store' => 'Eksempelbutik', 'price' => 12, 'originalPrice' => 17.95, 'pack' => '1 kg'];
$results = shopping_products('  SUKKER ', static function (string $url, array $headers) use ($base): array {
 parse_str(parse_url($url, PHP_URL_QUERY), $query);
 if ($query !== ['locale' => 'da', 'q' => 'sukker', 'limit' => '100'] || $headers !== ['Authorization: Bearer synthetic-test-token']) {
  throw new RuntimeException('Unexpected product feed request');
 }
 return ['products' => [
  $base + ['id' => 1, 'name' => 'Ingefærshot m. æble og citron', 'isOffer' => true],
  $base + ['id' => 2, 'name' => 'COLA NUL SUKKER', 'isOffer' => true],
  $base + ['id' => 3, 'name' => 'Fanta Raspberry sukkerfri', 'isOffer' => true],
  $base + ['id' => 4, 'name' => 'Tomatketchup u. tilsat sukker og salt', 'isOffer' => true],
  $base + ['id' => 5, 'name' => 'Sukkerærter', 'isOffer' => true],
  $base + ['id' => 'sugar:cane', 'name' => 'Rørsukker', 'isOffer' => true],
  $base + ['id' => 'sugar:regular', 'name' => 'Sukker'],
  $base + ['id' => 8, 'name' => 'SUKKER', 'isOffer' => true, 'validUntil' => gmdate('c', time() - 60)],
 ]];
});
check($results['configured'] && !$results['unavailable'], 'the configured feed receives the search and optional bearer token');
$products = $results['products'];
check(array_column($products, 'name') === ['Sukker', 'Rørsukker'], 'exact sugar outranks an offer on another type and unrelated rows are excluded');
check(!$products[0]['isOffer'] && $products[0]['originalPrice'] === null && $products[1]['isOffer'], 'catalogue prices and offers are distinguished');
check(shopping_product_rank('Sportssodavand sukkerfri', 'sukkerfri') === 2, 'the actual keyword sukkerfri still works');
check(shopping_product_rank('Kernerugbrød', 'rugbrød') === 3 && shopping_product_rank('Rugbrød', 'rugb') === 3, 'compounds and partial typing still match');
check(shopping_product_rank('Scoop gear terning', 'sukker') === null, 'source matches without a relevant title are rejected');

$id = 'bb040000-0000-0000-0000-000000000001';
$added = shopping_change('POST', ['id' => $id, 'name' => 'sukker', 'productId' => $products[0]['id']]);
check($added['items'][0]['store'] === 'Eksempelbutik' && in_array('Eksempelbutik', $added['stores'], true) && !$added['items'][0]['offer']['isOffer'], 'a catalogue product can be added to its supermarket list');
shopping_change('DELETE', ['id' => $id]);
putenv('SHOPPING_API_TOKEN=another-synthetic-token');
$switched = shopping_products('sukker', static fn() => ['products' => []]);
check($switched['products'] === [], 'cached products are isolated by feed credentials');

$db = shopping_db();
$db->beginTransaction();
try {
 $added = shopping_add_from_conversation($db, [
  ['name' => '  2 liter  mælk ', 'store' => 'Netto'],
  ['name' => '2 liter MÆLK', 'store' => 'Netto'],
  ['name' => 'Rugbrød', 'store' => 'Ukendt butik'],
 ]);
 check($added === ['2 liter mælk', 'Rugbrød'], 'spoken items keep quantities and deduplicate by name');
 $items = array_column(shopping_list()['items'], null, 'name');
 check($items['2 liter mælk']['store'] === 'Netto' && $items['2 liter mælk']['offer'] === null && $items['Rugbrød']['store'] === '', 'spoken items share normal list storage and use only known stores');
 check(shopping_add_from_conversation($db, [['name' => 'rugbrød', 'store' => '']]) === [], 'a pending item is not added twice');
 shopping_change('PATCH', ['id' => $items['Rugbrød']['id'], 'checked' => true]);
 check(shopping_add_from_conversation($db, [['name' => 'Rugbrød', 'store' => '']]) === ['Rugbrød'], 'a new request can add an item again after it was checked');
} finally {
 $db->rollBack();
}
