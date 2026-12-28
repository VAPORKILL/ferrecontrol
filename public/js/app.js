'use strict';

const $ = selector => document.querySelector(selector);
const cart = new Map();
const socket = io();
let products = [];
let categories = [];

function money(value) {
  const amount = Number(value);
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
    maximumFractionDigits: 2
  }).format(Number.isFinite(amount) ? amount : 0);
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function showMessage(message, isError = false) {
  const element = $('#checkoutMessage');
  element.textContent = message || '';
  element.classList.toggle('error', isError);
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    credentials: 'same-origin',
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {})
    }
  });
  let data = {};
  try { data = await response.json(); } catch { data = {}; }
  if (!response.ok) throw new Error(data.error || 'No se pudo completar la solicitud.');
  return data;
}

async function loadProducts() {
  try {
    products = await requestJson('/api/productos');
    refreshCartProducts();
    renderProducts();
    renderCart();
  } catch (error) {
    $('#productGrid').innerHTML = `<p class="empty-state">${escapeHtml(error.message)}</p>`;
  }
}

async function loadCategories() {
  try {
    categories = await requestJson('/api/productos/categorias');
    $('#categoryFilter').innerHTML = '<option value="">Todas las categorías</option>' +
      categories.map(category =>
        `<option value="${Number(category.id_categoria)}">${escapeHtml(category.nombre)}</option>`
      ).join('');
  } catch (error) {
    console.warn('No se pudieron consultar las categorías:', error.message);
  }
}

function refreshCartProducts() {
  for (const [id, item] of cart.entries()) {
    const current = products.find(product => Number(product.id_producto) === Number(id));
    if (!current || Number(current.stock) <= 0) {
      cart.delete(id);
      showMessage(`${item.product.nombre} ya no tiene existencias y se retiró del carrito.`, true);
      continue;
    }
    item.product = current;
    if (item.cantidad > Number(current.stock)) {
      item.cantidad = Number(current.stock);
      showMessage(`La cantidad de ${current.nombre} se ajustó a las existencias actuales.`, true);
    }
  }
}

function getVisibleProducts() {
  const search = $('#productSearch').value.trim().toLocaleLowerCase('es-MX');
  const category = $('#categoryFilter').value;
  return products.filter(product => {
    const searchable = `${product.nombre} ${product.codigo} ${product.descripcion || ''} ${product.categoria || ''}`
      .toLocaleLowerCase('es-MX');
    return (!search || searchable.includes(search)) &&
      (!category || String(product.id_categoria || '') === category);
  });
}

function renderProducts() {
  const visibleProducts = getVisibleProducts();
  const grid = $('#productGrid');
  $('#productCount').textContent = `${visibleProducts.length} de ${products.length} productos`;

  if (!visibleProducts.length) {
    grid.innerHTML = '<p class="empty-state">No encontramos productos con esos filtros.</p>';
    return;
  }

  grid.innerHTML = visibleProducts.map(product => {
    const stock = Number(product.stock);
    const minimum = Number(product.stock_minimo);
    const stockClass = stock <= 0 ? 'stock-out' : stock <= minimum ? 'stock-low' : 'stock-ok';
    const stockText = stock <= 0 ? 'Agotado' : `${stock} disponibles`;
    const mark = String(product.categoria || 'FC').slice(0, 2).toUpperCase();
    return `
      <article class="store-product-card">
        <div class="store-product-media">
          ${product.imagen_url
            ? `<img class="store-product-image" src="${escapeHtml(product.imagen_url)}" alt="${escapeHtml(product.nombre)}" loading="lazy">`
            : `<span class="store-product-placeholder" aria-label="Sin imagen">${escapeHtml(mark)}</span>`}
          <span class="store-category">${escapeHtml(product.categoria || 'General')}</span>
        </div>
        <h3>${escapeHtml(product.nombre)}</h3>
        <span class="store-product-code">Código: ${escapeHtml(product.codigo)}</span>
        <p>${escapeHtml(product.descripcion || 'Artículo disponible en nuestro catálogo.')}</p>
        <div class="store-product-bottom">
          <div><div class="store-price">${money(product.precio)}</div><div class="store-stock ${stockClass}">${stockText}</div></div>
          <button class="store-add" type="button" data-add="${Number(product.id_producto)}" ${stock <= 0 ? 'disabled' : ''}>Agregar +</button>
        </div>
      </article>`;
  }).join('');
}

function addToCart(productId) {
  const product = products.find(item => Number(item.id_producto) === productId);
  if (!product || Number(product.stock) <= 0) return;
  const current = cart.get(productId)?.cantidad || 0;
  if (current >= Number(product.stock)) {
    showMessage('No puedes agregar más unidades que las disponibles.', true);
    return;
  }
  cart.set(productId, { product, cantidad: current + 1 });
  showMessage(`${product.nombre} se agregó al carrito.`);
  renderCart();
}

function changeQuantity(productId, difference) {
  const current = cart.get(productId);
  if (!current) return;
  const next = current.cantidad + difference;
  if (next <= 0) cart.delete(productId);
  else if (next <= Number(current.product.stock)) current.cantidad = next;
  else showMessage('No hay suficiente existencia para esa cantidad.', true);
  renderCart();
}

function renderCart() {
  const container = $('#cartItems');
  const items = [...cart.entries()];
  const count = items.reduce((sum, [, item]) => sum + item.cantidad, 0);
  const total = items.reduce((sum, [, item]) => sum + Number(item.product.precio) * item.cantidad, 0);
  $('#cartCount').textContent = `${count} ${count === 1 ? 'artículo' : 'artículos'}`;
  $('#cartTotal').textContent = money(total);

  if (!items.length) {
    container.innerHTML = '<p class="empty-state">Todavía no agregas productos.</p>';
    return;
  }

  container.innerHTML = items.map(([id, item]) => `
    <div class="order-item">
      <div><strong>${escapeHtml(item.product.nombre)}</strong><small>${money(item.product.precio)} por unidad</small></div>
      <div class="quantity-control"><button type="button" data-minus="${Number(id)}" aria-label="Restar una unidad">−</button><strong>${item.cantidad}</strong><button type="button" data-plus="${Number(id)}" aria-label="Agregar una unidad">+</button></div>
      <strong>${money(Number(item.product.precio) * item.cantidad)}</strong>
    </div>`).join('');
}

async function checkout(event) {
  event.preventDefault();
  const items = [...cart.entries()].map(([id, item]) => ({
    id_producto: Number(id),
    cantidad: item.cantidad
  }));
  if (!items.length) {
    showMessage('Agrega al menos un producto antes de confirmar.', true);
    return;
  }

  const button = $('#checkoutButton');
  button.disabled = true;
  button.textContent = 'Registrando pedido…';
  showMessage('');

  try {
    const result = await requestJson('/api/ventas', {
      method: 'POST',
      body: JSON.stringify({
        nombre: $('#customerName').value.trim(),
        telefono: $('#customerPhone').value.trim(),
        items
      })
    });
    cart.clear();
    $('#checkoutForm').reset();
    renderCart();
    showMessage(`Pedido registrado correctamente. Folio #${result.id_venta}. Total: ${money(result.total)}.`);
    await loadProducts();
  } catch (error) {
    showMessage(error.message, true);
    await loadProducts();
  } finally {
    button.disabled = false;
    button.textContent = 'Confirmar pedido →';
  }
}

$('#productGrid').addEventListener('click', event => {
  const button = event.target.closest('[data-add]');
  if (button) addToCart(Number(button.dataset.add));
});

$('#cartItems').addEventListener('click', event => {
  const minus = event.target.closest('[data-minus]');
  const plus = event.target.closest('[data-plus]');
  if (minus) changeQuantity(Number(minus.dataset.minus), -1);
  if (plus) changeQuantity(Number(plus.dataset.plus), 1);
});

$('#checkoutForm').addEventListener('submit', checkout);
$('#productSearch').addEventListener('input', renderProducts);
$('#categoryFilter').addEventListener('change', renderProducts);

function setConnectionStatus(isOnline) {
  const status = $('#connectionStatus');
  status.classList.toggle('connection-online', isOnline);
  status.innerHTML = `<i></i>${isOnline ? ' En línea' : ' Sin conexión'}`;
}

socket.on('connect', () => setConnectionStatus(true));
socket.on('disconnect', () => setConnectionStatus(false));
socket.on('inventario:actualizado', loadProducts);

loadCategories();
loadProducts();
