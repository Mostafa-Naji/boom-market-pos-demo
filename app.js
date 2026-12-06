const $ = id => document.getElementById(id);
let state, category = 'All', token = crypto.randomUUID(), busy = false;
const cart = new Map();
const usd = cents => '$' + (cents / 100).toFixed(2);
const lbp = amount => amount.toLocaleString('en-US') + ' LBP';

function el(tag, text, cls = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = cls;
  return node;
}
function button(label, onClick, cls) {
  const node = el('button', label, cls);
  node.onclick = onClick;
  return node;
}
function change(sku, delta) {
  const qty = (cart.get(sku) || 0) + delta;
  if (busy || qty > state.products.find(p => p.sku === sku).stock) return;
  if (qty > 0) cart.set(sku, qty);
  else cart.delete(sku);
  token = crypto.randomUUID();
  $('notice').textContent = '';
  render();
}
function render() {
  const categories = ['All', ...new Set(state.products.map(p => p.category))];
  $('filters').replaceChildren(...categories.map(name => button(name, () => {
    category = name;
    render();
  }, category === name ? 'active' : '')));
  $('grid').replaceChildren();
  $('cart').replaceChildren();
  let cents = 0;
  const query = $('search').value.trim().toLowerCase();
  for (const p of state.products) {
    const qty = cart.get(p.sku) || 0;
    if ((category === 'All' || p.category === category) &&
        (p.name.toLowerCase().includes(query) || p.sku.includes(query))) {
      const tile = button('', () => change(p.sku, 1), 'tile');
      tile.append(el('small',p.category.toUpperCase()+' / '+p.sku),el('b',p.name),
        el('strong',usd(p.cents)),el('span',(p.stock-qty)+' available'));
      tile.disabled = busy || qty >= p.stock;
      $('grid').append(tile);
    }
    if (!qty) continue;
    cents += qty * p.cents;
    const row = el('div','','row line');
    const minus = button('−', () => change(p.sku,-1));
    const plus = button('+', () => change(p.sku,1));
    minus.setAttribute('aria-label','Remove one '+p.name);
    plus.setAttribute('aria-label','Add one '+p.name);
    plus.disabled = qty >= p.stock;
    row.append(el('b',p.name),minus,el('span',qty),plus,el('strong',usd(p.cents*qty)));
    $('cart').append(row);
  }
  if (!$('grid').children.length) $('grid').append(el('p','No products found.'));
  if (!cart.size) $('cart').append(el('p','Select a product to start a sale.'));
  const amounts = [usd(cents),lbp(Math.round(cents * state.rate / 100))];
  if ($('currency').value === 'LBP') amounts.reverse();
  $('total').textContent = amounts[0];
  $('alt').textContent = amounts[1] + ' · ' + state.rate.toLocaleString('en-US') + ' LBP / USD';
  $('pay').disabled = busy || !cart.size;
  $('clear').disabled = $('currency').disabled = busy;
  $('summary').textContent = state.totals.count+' sales · '+usd(state.totals.cents);
  $('history').replaceChildren(...state.receipts.map(r => {
    const item = el('details','');
    item.append(el('summary','#'+r.id+' · '+(r.currency === 'USD' ? usd(r.cents) : lbp(r.lbp))));
    for (const l of JSON.parse(r.lines)) item.append(el('p',l.qty+' × '+l.name+' · '+usd(l.qty*l.cents)));
    return item;
  }));
}
async function refresh() {
  const response = await fetch('/state');
  if (!response.ok) throw Error('Register unavailable');
  state = await response.json();
  render();
}
$('search').oninput = () => state && render();
$('currency').onchange = () => { token = crypto.randomUUID(); if (state) render(); };
$('clear').onclick = () => { cart.clear(); token = crypto.randomUUID(); render(); };
$('pay').disabled = true;
$('pay').onclick = async () => {
  if (busy || !cart.size) return;
  busy = true;
  render();
  try {
    const lines = Array.from(cart, ([sku,qty]) => ({sku,qty}));
    const response = await fetch('/sales', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({token,currency:$('currency').value,lines}),
    });
    const receipt = await response.json();
    if (!response.ok) throw Error(receipt.error);
    $('notice').textContent = 'Sale #'+receipt.id+' saved locally.';
    cart.clear();
    token = crypto.randomUUID();
  } catch (e) {
    $('notice').textContent = e.message;
  } finally {
    busy = false;
    try { await refresh(); } catch { $('notice').textContent += ' Reconnect and refresh.'; }
  }
};
refresh().catch(() => { $('notice').textContent = 'Start the local server and reload.'; });
