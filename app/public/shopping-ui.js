'use strict';

const shopping = {items: null, stores: [], store: '', loading: false, saving: false, products: [], searchRevision: 0};
const shoppingLogos = {
 Netto: 'netto.png', 'REMA 1000': 'rema-1000.png', Lidl: 'lidl.svg', Bilka: 'bilka.png', Føtex: 'foetex.png',
 Nemlig: 'nemlig.svg', MENY: 'meny.png', Spar: 'spar.png', 'Min Købmand': 'min-koebmand.png',
};
const shoppingOfferDate = new Intl.DateTimeFormat('da-DK', {day: 'numeric', month: 'short', timeZone: 'Europe/Copenhagen'});

function shoppingLogo(store) {
 const logo = shoppingLogos[store];
 return logo ? `<span class="shopping-logo"><img src="shopping-logos/${esc(logo)}" alt="" width="58" height="36" decoding="async"></span>` : '';
}

function shoppingPriceLabel(product) {
 if (product.isOffer === false) return 'Katalogpris';
 if (!product.validUntil) return 'Tilbud · ukendt gyldighed';
 const date = new Date(product.validUntil);
 return date <= new Date() ? 'Tilbud udløbet' : `Tilbud til og med ${shoppingOfferDate.format(date)}`;
}

function shoppingRow(item) {
 const id = esc(item.id);
 const name = esc(item.offer?.name || item.name);
 const expired = item.offer?.validUntil && new Date(item.offer.validUntil) <= new Date();
 const price = item.offer ? integrationMoney(item.offer.price)+(expired ? ' ved valg' : '') : '';
 const details = item.offer ? [item.offer.pack, price, shoppingPriceLabel(item.offer)].filter(Boolean).map(esc).join(' · ') : '';
 return `<li class="shopping-item${item.checked ? ' is-checked' : ''}">
  <label class="shopping-check"><input id="shopping-check-${id}" type="checkbox" data-shopping-check="${id}" data-shopping-write${item.checked ? ' checked' : ''}>
   <span><strong>${name}</strong>${details ? `<small>${details}</small>` : ''}</span>
  </label>
  <div class="shopping-item-store">${item.store ? shoppingLogo(item.store) : ''}<select id="shopping-store-${id}" aria-label="Butik for ${name}" data-shopping-store="${id}" data-shopping-write>
    <option value="">Vælg butik</option>${shopping.stores.map(store => `<option value="${esc(store)}"${item.store === store ? ' selected' : ''}>${esc(store)}</option>`).join('')}
  </select></div>
  <button class="icon shopping-remove" type="button" data-shopping-remove="${id}" data-shopping-write aria-label="Fjern ${name}">${trashIcon}</button>
 </li>`;
}

function paintShoppingList(focusId = '') {
 const list = $('shopping-items');
 if (!list) return;
 const items = shopping.items || [];
 const stores = shopping.stores.filter(store => items.some(item => item.store === store));
 if (!stores.includes(shopping.store)) shopping.store = '';
 const visible = shopping.store ? items.filter(item => item.store === shopping.store) : items;
 const remaining = visible.filter(item => !item.checked).length;
 $('shopping-count').textContent = shopping.items ? `${remaining} tilbage` : '';
 $('shopping-filters').innerHTML = stores.length ? [['', 'Hele listen'], ...stores.map(store => [store, store])].map(([store, label]) =>
  `<button type="button" data-shopping-filter="${esc(store)}" aria-pressed="${shopping.store === store}">${store ? shoppingLogo(store) : ''}${esc(label)}</button>`).join('') : '';
 list.innerHTML = visible.map(shoppingRow).join('');
 $('shopping-empty').textContent = shopping.loadFailed ? 'Listen kunne ikke opdateres.' :
  (shopping.items && !visible.length ? 'Listen er tom.' : (shopping.loading && !shopping.items ? 'Henter din indkøbsliste…' : ''));
 $('shopping-refresh').hidden = !shopping.loadFailed;
 setShoppingButtons();
 if (focusId && !$('shopping-view').hidden) ($(focusId) || $('shopping-list-heading')).focus({preventScroll: true});
}

function setShoppingButtons() {
 const root = $('shopping-view');
 if (!$('shopping-name')) return;
 const locked = shopping.saving || shopping.loading;
 root.querySelectorAll('[data-shopping-write]').forEach(control => {control.disabled = locked});
 $('shopping-add').disabled = locked || !$('shopping-name').value.trim();
}

function paintShoppingProducts() {
 const list = $('shopping-offers');
 const products = shopping.showAll ? shopping.products : shopping.products.slice(0, 6);
 list.innerHTML = products.map((product, index) => `<li><button type="button" data-shopping-product="${index}" data-shopping-write aria-label="Tilføj ${esc(product.name)} fra ${esc(product.store)} til ${esc(integrationMoney(product.price))}">
  ${shoppingLogo(product.store)}<span class="shopping-offer-text"><strong>${esc(product.name)}</strong>
   <small>${[product.store, product.pack, shoppingPriceLabel(product)].filter(Boolean).map(esc).join(' · ')}</small></span>
  <span class="shopping-offer-price"><strong>${esc(integrationMoney(product.price))}</strong>${product.originalPrice !== null ? `<del>${esc(integrationMoney(product.originalPrice))}</del>` : ''}</span>
  <span class="shopping-offer-add" aria-hidden="true">+</span>
 </button></li>`).join('');
 $('shopping-more-offers').hidden = shopping.showAll || shopping.products.length <= 6;
 $('shopping-offer-source').hidden = !products.length;
 setShoppingButtons();
}

function searchShoppingProducts() {
 clearTimeout(shopping.searchTimer);
 const revision = ++shopping.searchRevision;
 const query = $('shopping-name').value.trim();
 const statusLine = $('shopping-search-status');
 shopping.products = [];
 shopping.showAll = false;
 statusLine.textContent = '';
 paintShoppingProducts();
 if (query.length < 2 || !/[\p{L}\p{N}]/u.test(query)) return;
 shopping.searchTimer = setTimeout(async () => {
  statusLine.textContent = 'Søger efter varer…';
  try {
   const result = await api('shopping-products', 'POST', {query});
   if (revision !== shopping.searchRevision) return;
   shopping.products = result.products;
   statusLine.textContent = result.unavailable ? 'Varer kunne ikke hentes lige nu.' : (result.products.length ? 'Varer fra Planomo' : 'Ingen varer matcher søgningen.');
   paintShoppingProducts();
  } catch {
   if (revision === shopping.searchRevision) statusLine.textContent = 'Varer kunne ikke hentes lige nu.';
  }
 }, 500);
}

async function loadShoppingList() {
 if (shopping.loading || shopping.saving) return;
 shopping.loading = true;
 shopping.loadFailed = false;
 paintShoppingList();
 try {
  const {items, stores} = await api('shopping');
  Object.assign(shopping, {items, stores});
 } catch {
  shopping.loadFailed = true;
 } finally {
  shopping.loading = false;
  paintShoppingList();
 }
}

async function saveShoppingChange(method, payload, focusId = '') {
 if (shopping.saving || shopping.loading) return false;
 shopping.saving = true;
 setShoppingButtons();
 try {
  const {items, stores} = await api('shopping', method, payload);
  Object.assign(shopping, {items, stores, loadFailed: false});
  return true;
 } catch (error) {
  toast(error.message);
  return false;
 } finally {
  shopping.saving = false;
  paintShoppingList(focusId);
 }
}

async function addShoppingItem(product = null) {
 const field = $('shopping-name');
 const name = field.value.trim();
 if (shopping.saving || shopping.loading || !name) return;
 const key = JSON.stringify([name, product?.id]);
 if (shopping.pendingAdd?.key !== key) shopping.pendingAdd = {key, id: crypto.randomUUID()};
 const {id} = shopping.pendingAdd;
 if (!await saveShoppingChange('POST', {id, name, productId: product?.id})) return;
 shopping.pendingAdd = null;
 if (shopping.store && shopping.store !== (product?.store || '')) {
  shopping.store = '';
  paintShoppingList();
 }
 if (field.value.trim() === name) {
  field.value = '';
  searchShoppingProducts();
 }
 $('shopping-feedback').textContent = product ? `${product.name} er tilføjet til ${product.store}.` : `${name} er tilføjet til listen.`;
 if (!$('shopping-view').hidden && (document.activeElement === document.body || document.activeElement === $('shopping-add'))) field.focus({preventScroll: true});
}

function openShoppingView(root) {
 if (!$('shopping-form')) {
  root.innerHTML = `<div class="view-heading"><h1 id="shopping-title" tabindex="-1">Indkøb</h1></div>
  <div class="shopping-layout">
   <section class="card shopping-card shopping-compose" aria-label="Tilføj varer">
    <form id="shopping-form">
     <label for="shopping-name">Hvad mangler du?</label>
     <div class="shopping-input"><input id="shopping-name" placeholder="Fx kaffe, æg eller rugbrød" maxlength="100" autocomplete="off" enterkeyhint="done" required>
      <button id="shopping-add" class="primary" type="submit" data-shopping-write disabled>Tilføj</button></div>
    </form>
    <p id="shopping-search-status" role="status" class="shopping-search-status"></p>
    <ul id="shopping-offers" class="shopping-offers" aria-label="Vælg en vare"></ul>
    <button type="button" class="secondary" id="shopping-more-offers" hidden>Vis flere varer</button>
    <p id="shopping-offer-source" class="source-note" hidden><a href="https://www.planomo.dk/dagligvarer" target="_blank" rel="noopener">Se hos Planomo ↗</a></p>
    <p id="shopping-feedback" class="shopping-sr-only" role="status"></p>
   </section>
   <section class="card shopping-card" aria-labelledby="shopping-list-heading">
    <div class="shopping-list-heading"><h2 id="shopping-list-heading" tabindex="-1">Indkøbslisten</h2><span id="shopping-count"></span></div>
    <div class="shopping-filters" id="shopping-filters" role="group" aria-label="Vælg indkøbsliste"></div>
    <p id="shopping-empty" class="muted" role="status"></p>
    <button type="button" id="shopping-refresh" class="secondary" hidden>Prøv at hente listen igen</button>
    <ul id="shopping-items" class="shopping-items"></ul>
   </section>
  </div>`;
  $('shopping-form').onsubmit = event => {event.preventDefault(); addShoppingItem()};
  $('shopping-name').oninput = searchShoppingProducts;
  $('shopping-refresh').onclick = loadShoppingList;
  $('shopping-more-offers').onclick = () => {
   shopping.showAll = true;
   paintShoppingProducts();
   $('shopping-offers').querySelector('[data-shopping-product="6"]')?.focus();
  };
  root.onclick = event => {
   const button = event.target.closest('button');
   if (!button) return;
   const {shoppingFilter, shoppingProduct, shoppingRemove} = button.dataset;
   if (shoppingFilter !== undefined) {
    shopping.store = shoppingFilter;
    paintShoppingList();
    $('shopping-filters').querySelector('[aria-pressed="true"]')?.focus({preventScroll: true});
   }
   if (shoppingProduct !== undefined && shopping.products[shoppingProduct]) addShoppingItem(shopping.products[shoppingProduct]);
   if (shoppingRemove) saveShoppingChange('DELETE', {id: shoppingRemove}, 'shopping-list-heading');
  };
  root.onchange = ({target}) => {
   const {shoppingCheck, shoppingStore} = target.dataset;
   if (shoppingCheck) saveShoppingChange('PATCH', {id: shoppingCheck, checked: target.checked}, target.id);
   if (shoppingStore) saveShoppingChange('PATCH', {id: shoppingStore, store: target.value}, target.id);
  };
 }
 loadShoppingList();
}
