<?php
declare(strict_types=1);

const SHOPPING_STORES = ['Netto', 'REMA 1000', 'Lidl', 'Bilka', 'Føtex', 'Nemlig', 'MENY', 'Spar', 'Min Købmand'];

function shopping_name(mixed $value): string {
 if (!is_string($value)) return '';
 return trim(preg_replace('/\s+/u', ' ', $value) ?? '');
}

function shopping_stores(): array {
 $extra = array_map('shopping_name', explode(',', getenv('SHOPPING_EXTRA_STORES') ?: ''));
 $extra = array_filter($extra, fn(string $store) => $store !== '' && mb_strlen($store) <= 80);
 return array_values(array_unique(array_merge(SHOPPING_STORES, $extra)));
}

function shopping_offer_date(mixed $value): ?string {
 if (!is_string($value) || $value === '') return null;
 $time = strtotime($value);
 return $time === false ? null : gmdate(DATE_ATOM, $time);
}

function shopping_product(array $product, int $now, array $stores): ?array {
 $name = shopping_name($product['name'] ?? null);
 $store = shopping_name($product['store'] ?? null);
 $id = $product['id'] ?? null;
 $price = $product['price'] ?? null;
 $isOffer = ($product['isOffer'] ?? null) === true;
 $start = shopping_offer_date($product['validFrom'] ?? null);
 $end = shopping_offer_date($product['validUntil'] ?? null);
 if ((!is_int($id) && !is_string($id)) || !preg_match('/^[A-Za-z0-9._:-]{1,100}$/D', (string)$id) || $name === '' ||
     !in_array($store, $stores, true) || !is_numeric($price) || !is_finite((float)$price) || $price < 0) return null;
 if ($isOffer && (($start && strtotime($start) > $now) || ($end && strtotime($end) <= $now))) return null;

 $original = $product['originalPrice'] ?? null;
 $pack = shopping_name($product['pack'] ?? null);
 return [
  'id' => hash('sha256', $store."\0".$id),
  'name' => mb_substr($name, 0, 180),
  'store' => $store,
  'price' => (float)$price,
  'isOffer' => $isOffer,
  'originalPrice' => $isOffer && is_numeric($original) && is_finite((float)$original) && $original > $price ? (float)$original : null,
  'pack' => mb_substr($pack, 0, 40),
  'validUntil' => $isOffer ? $end : null,
 ];
}

function shopping_product_rank(string $name, string $term): ?int {
 $name = mb_strtolower($name, 'UTF-8');
 if ($name === $term) return 0;
 $phrase = preg_quote($term, '/');
 $word = '[\p{L}\p{N}]';
 if ($term === 'sukker') {
  if (preg_match('/\b(?:uden\s+|u\.\s*|med\s+|mindre\s+|nul\s+|0\s*)(?:tilsat\s+)?sukker\b|\bsukker[ -]fri\b/u', $name)) return null;
  $varieties = '(?:(?:rør|perle|strø|sylte|kokos|vanilje)?sukker(?:knalder|terninger)?|flormelis|brun farin)';
  if (!preg_match('/(?<!'.$word.')'.$varieties.'(?!'.$word.')/u', $name)) return null;
  if (!preg_match('/(?<!'.$word.')sukker(?!'.$word.')/u', $name)) return 3;
 }
 if (preg_match('/^'.$phrase.'(?!'.$word.')/u', $name)) return 1;
 if (preg_match('/(?<!'.$word.')'.$phrase.'(?!'.$word.')/u', $name)) return 2;
 // Match prefixes as you type and Danish compounds such as kernerugbrød.
 if (preg_match('/(?<!'.$word.')'.$phrase.'|'.$phrase.'(?!'.$word.')/u', $name)) return 3;
 return null;
}

function shopping_products(mixed $query, ?callable $fetch = null): array {
 $endpoint = getenv('SHOPPING_API_URL') ?: '';
 $configured = $endpoint !== '';
 $term = mb_strtolower(shopping_name($query), 'UTF-8');
 if (!$configured || mb_strlen($term) < 2 || !preg_match('/[\p{L}\p{N}]/u', $term)) {
  return ['configured' => $configured, 'products' => [], 'unavailable' => false];
 }
 if (mb_strlen($term) > 100) throw new AiException('Søg med højst 100 tegn.', 400);

 $stores = shopping_stores();
 $url = integration_query($endpoint, ['q' => $term, 'limit' => 100]);
 $cacheKey = 'shopping-products-'.hash('sha256', implode(',', $stores));
 $result = integration_feed($cacheKey, $url, getenv('SHOPPING_API_TOKEN') ?: '', function (array $response) use ($term, $stores): array {
  if (!is_array($response['products'] ?? null) || !array_is_list($response['products'])) {
   throw new RuntimeException('Invalid product feed');
  }

  $matches = [];
  $now = time();
  foreach (array_slice($response['products'], 0, 100) as $raw) {
   if (!is_array($raw) || !($product = shopping_product($raw, $now, $stores))) continue;
   $rank = shopping_product_rank($product['name'], $term);
   if ($rank === null) continue;
   $matches[$product['id']] = ['rank' => $rank, 'product' => $product];
  }
  $order = static fn(array $match) => [$match['rank'], !$match['product']['isOffer'], $match['product']['price']];
  usort($matches, fn($a, $b) => $order($a) <=> $order($b));
  return array_column($matches, 'product');
 }, 600, false, $fetch, 7);

 $now = time();
 $products = array_values(array_filter($result['data'] ?? [], fn($product) => !$product['validUntil'] || strtotime($product['validUntil']) > $now));
 return ['configured' => true, 'products' => $result['stale'] ? [] : $products, 'unavailable' => $result['stale']];
}

function shopping_db(): PDO {
 $db = db();
 $db->exec("CREATE TABLE IF NOT EXISTS shopping_items (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, store TEXT NOT NULL DEFAULT '',
  offer TEXT, checked INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL
 )");
 return $db;
}

function shopping_list(): array {
 $items = shopping_db()->query('SELECT id, name, store, offer, checked FROM shopping_items ORDER BY checked, created DESC, rowid DESC')->fetchAll(PDO::FETCH_ASSOC);
 foreach ($items as &$item) {
  $item['checked'] = (bool)$item['checked'];
  $item['offer'] = $item['offer'] === null ? null : json_decode($item['offer'], true, 512, JSON_THROW_ON_ERROR);
 }
 return ['items' => $items, 'stores' => shopping_stores()];
}

function shopping_insert(PDO $db, string $id, string $name, string $store, ?array $product = null): void {
 $db->prepare('INSERT INTO shopping_items (id, name, store, offer, created) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING')
  ->execute([$id, $name, $store, $product === null ? null : json_encode($product, JSON_THROW_ON_ERROR), time()]);
}

function shopping_add_from_conversation(PDO $db, array $items): array {
 $pending = [];
 foreach ($db->query('SELECT name, store FROM shopping_items WHERE checked = 0') as $item) {
  $pending[mb_strtolower($item['name'])][] = $item['store'];
 }
 $added = [];
 $allowedStores = shopping_stores();
 foreach ($items as $item) {
  $name = shopping_name($item['name'] ?? null);
  if ($name === '' || mb_strlen($name) > 100) continue;
  $store = $item['store'] ?? '';
  if (!in_array($store, $allowedStores, true)) $store = '';
  $key = mb_strtolower($name);
  $stores = $pending[$key] ?? [];
  if ($stores && ($store === '' || in_array($store, $stores, true))) continue;

  $id = vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex(random_bytes(16)), 4));
  shopping_insert($db, $id, $name, $store);
  $pending[$key][] = $store;
  $added[] = $name;
 }
 return $added;
}

function shopping_change(string $method, array $input): array {
 $id = $input['id'] ?? '';
 if (!is_string($id) || !preg_match('/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/D', $id)) throw new AiException('Varen har et ugyldigt id.', 400);
 $db = shopping_db();

 if ($method === 'POST') {
  $name = shopping_name($input['name'] ?? null);
  if ($name === '' || mb_strlen($name) > 100) throw new AiException('Skriv et varenavn på højst 100 tegn.', 400);
  $existing = $db->prepare('SELECT 1 FROM shopping_items WHERE id = ?');
  $existing->execute([$id]);
  $exists = $existing->fetchColumn();
  $existing->closeCursor();
  if ($exists) return shopping_list();

  $offer = null;
  $productId = $input['productId'] ?? $input['offerId'] ?? null;
  if ($productId !== null) {
   foreach (shopping_products($name)['products'] as $candidate) {
    if ($candidate['id'] === $productId && (isset($input['productId']) || $candidate['isOffer'])) { $offer = $candidate; break; }
   }
   if ($offer === null) throw new AiException('Varen kunne ikke hentes. Prøv at søge igen, eller tilføj den manuelt.', 409);
  }
  shopping_insert($db, $id, $name, $offer['store'] ?? '', $offer);
 } elseif ($method === 'DELETE') {
  $db->prepare('DELETE FROM shopping_items WHERE id = ?')->execute([$id]);
 } elseif (is_bool($input['checked'] ?? null)) {
  $db->prepare('UPDATE shopping_items SET checked = ? WHERE id = ?')->execute([(int)$input['checked'], $id]);
 } else {
  $store = $input['store'] ?? null;
  if ($store !== '' && !in_array($store, shopping_stores(), true)) throw new AiException('Vælg et supermarked fra listen.', 400);
  $db->prepare('UPDATE shopping_items SET offer = CASE WHEN store = ? THEN offer ELSE NULL END, store = ? WHERE id = ?')->execute([$store, $store, $id]);
 }
 return shopping_list();
}
