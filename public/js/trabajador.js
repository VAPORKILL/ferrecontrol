'use strict';

const $ = selector => document.querySelector(selector);
const socket = io();

let sessionActive = false;
let workerProducts = [];
let currentProductImage = null;
let removeCurrentProductImage = false;
let productImagePreviewUrl = null;
let categories = [];
let salesPage = 1;
let salesTotalPages = 1;
let movementsPage = 1;
let movementsTotalPages = 1;
let debounceSalesTimer = null;
let debounceMovementsTimer = null;

const VIEW_META = {
  overview: ['VISTA GENERAL', 'Resumen del negocio', 'Indicadores generales y actividad reciente de FerreControl.'],
  inventory: ['CONTROL DE STOCK', 'Inventario', 'Administra productos, precios y existencias.'],
  movements: ['TRAZABILIDAD', 'Movimientos de inventario', 'Consulta entradas, salidas y ajustes registrados.'],
  sales: ['OPERACIONES', 'Historial de ventas', 'Consulta operaciones y revisa el detalle de cada venta.'],
  reports: ['ANÁLISIS', 'Reportes del negocio', 'Revisa resultados por periodo y el estado actual del inventario.']
};

function money(value) {
  const amount = Number(value);
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
    maximumFractionDigits: 2
  }).format(Number.isFinite(amount) ? amount : 0);
}

function numberFormat(value) {
  return new Intl.NumberFormat('es-MX').format(Number(value) || 0);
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

function localDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatDate(value) {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  return new Intl.DateTimeFormat('es-MX', {
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(parsed);
}

function showToast(message, isError = false) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.toggle('toast-error', isError);
  toast.classList.add('toast-visible');
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => toast.classList.remove('toast-visible'), 3600);
}

function setFormMessage(id, message, isError = false) {
  const element = document.getElementById(id);
  element.textContent = message || '';
  element.classList.toggle('error', isError);
}

async function requestJson(url, options = {}) {
  const headers = {
    Accept: 'application/json',
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {})
  };
  const response = await fetch(url, {
    credentials: 'same-origin',
    ...options,
    headers
  });

  let data = {};
  try {
    data = await response.json();
  } catch {
    data = {};
  }

  if (!response.ok) {
    if (response.status === 401 && sessionActive) showLogin();
    const error = new Error(data.error || `No se pudo completar la solicitud (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return data;
}

function showLogin(message = '') {
  sessionActive = false;
  $('#dashboardSection').classList.add('hidden');
  $('#loginSection').classList.remove('hidden');
  $('#password').value = '';
  if (message) setFormMessage('loginMessage', message, true);
}

function showDashboard(user) {
  sessionActive = true;
  $('#loginSection').classList.add('hidden');
  $('#dashboardSection').classList.remove('hidden');
  $('#welcomeWorker').textContent = user.nombre || 'Trabajador';
  $('#todayLabel').textContent = new Intl.DateTimeFormat('es-MX', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
  }).format(new Date());
  initializeDateFilters();
  switchView('overview', false);
  loadDashboard();
}

async function checkExistingSession() {
  try {
    const data = await requestJson('/api/auth/me');
    showDashboard(data.usuario);
  } catch (error) {
    // Una sesión ausente o vencida es el estado normal al abrir la pantalla.
    if (error.status !== 401) {
      console.warn('No se pudo comprobar la sesión:', error.message);
    }
  }
}

async function login(event) {
  event.preventDefault();
  setFormMessage('loginMessage', '');
  const button = $('#loginForm button[type="submit"]');
  button.disabled = true;
  button.textContent = 'Validando acceso…';

  try {
    const data = await requestJson('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        correo: $('#email').value.trim(),
        password: $('#password').value
      })
    });
    $('#loginForm').reset();
    showDashboard(data.usuario);
  } catch (error) {
    setFormMessage('loginMessage', error.message, true);
  } finally {
    button.disabled = false;
    button.textContent = 'Iniciar sesión →';
  }
}

async function logout() {
  const button = $('#logoutButton');
  button.disabled = true;
  try {
    await requestJson('/api/auth/logout', { method: 'POST' });
    showLogin('Sesión cerrada correctamente.');
  } catch (error) {
    showToast(error.message, true);
  } finally {
    button.disabled = false;
  }
}

function switchView(view, refresh = true) {
  if (!VIEW_META[view]) return;
  document.querySelectorAll('[data-view]').forEach(button => {
    button.classList.toggle('active', button.dataset.view === view);
  });
  document.querySelectorAll('.view-panel').forEach(panel => panel.classList.add('hidden'));
  $(`#view-${view}`).classList.remove('hidden');

  const [eyebrow, title, description] = VIEW_META[view];
  $('#viewEyebrow').textContent = eyebrow;
  $('#viewTitle').textContent = title;
  $('#viewDescription').textContent = description;
  $('#quickAddButton').classList.toggle('hidden', view !== 'inventory');

  if (!refresh) return;
  const loaders = {
    overview: loadOverview,
    inventory: loadProducts,
    movements: loadMovements,
    sales: loadSales,
    reports: loadReport
  };
  loaders[view]?.().catch(error => showToast(error.message, true));
}

async function loadDashboard() {
  const results = await Promise.allSettled([
    loadCategories(),
    loadProducts(),
    loadOverview(),
    loadSales(),
    loadMovements()
  ]);
  const failed = results.find(result => result.status === 'rejected');
  if (failed) showToast(failed.reason.message || 'No se pudieron cargar todos los módulos.', true);
}

async function loadCategories() {
  const data = await requestJson('/api/productos/categorias');
  categories = data;
  const categoryOptions = '<option value="">Todas las categorías</option>' +
    categories.map(category =>
      `<option value="${Number(category.id_categoria)}">${escapeHtml(category.nombre)}</option>`
    ).join('');
  $('#inventoryCategory').innerHTML = categoryOptions;

  $('#productCategory').innerHTML = '<option value="">Sin categoría</option>' +
    categories.map(category =>
      `<option value="${Number(category.id_categoria)}">${escapeHtml(category.nombre)}</option>`
    ).join('');
}

async function loadProducts() {
  workerProducts = await requestJson('/api/productos');
  renderProducts();
  renderLowStock();
}

function productStatus(product) {
  const stock = Number(product.stock);
  const minimum = Number(product.stock_minimo);
  if (stock <= 0) return { key: 'out', label: 'Agotado' };
  if (stock <= minimum) return { key: 'low', label: 'Stock bajo' };
  return { key: 'ok', label: 'Disponible' };
}

function getVisibleProducts() {
  const search = $('#inventorySearch').value.trim().toLocaleLowerCase('es-MX');
  const category = $('#inventoryCategory').value;
  const stockFilter = $('#inventoryStockFilter').value;
  return workerProducts.filter(product => {
    const searchable = `${product.nombre} ${product.codigo} ${product.descripcion || ''}`.toLocaleLowerCase('es-MX');
    const matchesSearch = !search || searchable.includes(search);
    const matchesCategory = !category || String(product.id_categoria || '') === category;
    const matchesStock = !stockFilter || productStatus(product).key === stockFilter;
    return matchesSearch && matchesCategory && matchesStock;
  });
}

function renderProducts() {
  const rows = $('#workerProductRows');
  const products = getVisibleProducts();
  $('#inventoryCount').textContent = `${numberFormat(products.length)} productos`;

  if (!products.length) {
    rows.innerHTML = '<tr><td colspan="7" class="table-empty">No hay productos que coincidan con los filtros.</td></tr>';
    return;
  }

  rows.innerHTML = products.map(product => {
    const status = productStatus(product);
    return `
      <tr>
        <td><div class="table-product">${product.imagen_url
          ? `<img class="table-product-image" src="${escapeHtml(product.imagen_url)}" alt="" loading="lazy">`
          : `<span class="table-product-mark">${escapeHtml(String(product.nombre || 'FC').slice(0, 2).toUpperCase())}</span>`}<div><strong>${escapeHtml(product.nombre)}</strong><small>${escapeHtml(product.descripcion || 'Sin descripción')}</small></div></div></td>
        <td><span class="code-label">${escapeHtml(product.codigo)}</span></td>
        <td>${escapeHtml(product.categoria || 'General')}</td>
        <td class="price-cell">${money(product.precio)}</td>
        <td><strong>${numberFormat(product.stock)}</strong><small class="stock-minimum">Mín. ${numberFormat(product.stock_minimo)}</small></td>
        <td><span class="status-badge status-${status.key}"><i></i>${status.label}</span></td>
        <td><div class="row-actions"><button type="button" class="action-button" data-action="edit" data-id="${Number(product.id_producto)}" title="Editar producto">Editar</button><button type="button" class="action-button" data-action="entry" data-id="${Number(product.id_producto)}" title="Registrar entrada">Entrada</button><button type="button" class="action-button" data-action="adjust" data-id="${Number(product.id_producto)}" title="Ajustar inventario">Ajuste</button><button type="button" class="action-button action-danger" data-action="deactivate" data-id="${Number(product.id_producto)}" title="Desactivar producto">Desactivar</button></div></td>
      </tr>`;
  }).join('');
}

function renderLowStock() {
  const low = workerProducts
    .filter(product => Number(product.stock) <= Number(product.stock_minimo))
    .sort((a, b) => Number(a.stock) - Number(b.stock))
    .slice(0, 6);
  const container = $('#lowStockList');

  if (!low.length) {
    container.innerHTML = '<p class="empty-state">No hay productos agotados ni por debajo del mínimo.</p>';
    return;
  }

  container.innerHTML = low.map(product => {
    const status = productStatus(product);
    return `<div class="low-stock-row"><div><strong>${escapeHtml(product.nombre)}</strong><small>${escapeHtml(product.codigo)} · Mínimo ${numberFormat(product.stock_minimo)}</small></div><span class="status-badge status-${status.key}">${numberFormat(product.stock)} disponibles</span></div>`;
  }).join('');
}

function renderRanking(containerId, products, emptyMessage) {
  const container = document.getElementById(containerId);
  if (!products.length) {
    container.innerHTML = `<p class="empty-state">${escapeHtml(emptyMessage)}</p>`;
    return;
  }
  container.innerHTML = products.map((item, index) => `
    <div class="ranking-row">
      <span class="rank-number">${index + 1}</span>
      <div class="ranking-name"><strong>${escapeHtml(item.nombre)}</strong><small>${numberFormat(item.unidades)} unidades</small></div>
      <strong class="ranking-value">${money(item.importe)}</strong>
    </div>`).join('');
}

function renderDailySales(containerId, sales, emptyMessage) {
  const container = document.getElementById(containerId);
  if (!sales.length) {
    container.innerHTML = `<p class="empty-state">${escapeHtml(emptyMessage)}</p>`;
    return;
  }
  const maxValue = Math.max(...sales.map(item => Number(item.importe)), 1);
  container.innerHTML = sales.map(item => {
    const amount = Number(item.importe) || 0;
    const barValue = Math.max(0, Math.min(maxValue, amount));
    const dateLabel = new Intl.DateTimeFormat('es-MX', { day: '2-digit', month: 'short' })
      .format(new Date(`${item.fecha}T12:00:00`));
    return `<div class="daily-row"><div class="daily-row-head"><span>${escapeHtml(dateLabel)}</span><strong>${money(amount)}</strong></div><progress max="${maxValue}" value="${barValue}"></progress></div>`;
  }).join('');
}

async function loadOverview() {
  const today = localDateString();
  const summary = await requestJson(`/api/reportes/resumen?desde=${encodeURIComponent(today)}&hasta=${encodeURIComponent(today)}`);
  $('#metricSales').textContent = money(summary.ventas.importe);
  $('#metricTransactions').textContent = numberFormat(summary.ventas.cantidad);
  $('#metricProducts').textContent = numberFormat(summary.inventario.productos_activos);
  $('#metricLowStock').textContent = numberFormat(summary.inventario.stock_bajo + summary.inventario.agotados);
  renderRanking('topProductsList', summary.productos_mas_vendidos, 'Todavía no hay ventas registradas hoy.');
  renderDailySales('salesDayList', summary.ventas_por_dia, 'No hay actividad de ventas hoy.');
  renderLowStock();
}

function buildQuery(params) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') query.set(key, value);
  });
  const text = query.toString();
  return text ? `?${text}` : '';
}

async function loadSales() {
  const query = buildQuery({
    q: $('#salesSearch').value.trim(),
    desde: $('#salesFrom').value,
    hasta: $('#salesTo').value,
    pagina: salesPage,
    limite: 15
  });
  const result = await requestJson(`/api/ventas${query}`);
  salesTotalPages = Math.max(1, result.pagination.totalPages || 1);
  renderSales(result.items);
  updatePagination('sales', result.pagination);
}

function renderSales(sales) {
  const rows = $('#salesRows');
  if (!sales.length) {
    rows.innerHTML = '<tr><td colspan="6" class="table-empty">No se encontraron ventas para esta consulta.</td></tr>';
    return;
  }
  rows.innerHTML = sales.map(sale => `
    <tr>
      <td><span class="code-label">#${Number(sale.id_venta)}</span></td>
      <td>${escapeHtml(formatDate(sale.fecha))}</td>
      <td><strong>${escapeHtml(sale.nombre_cliente)}</strong></td>
      <td>${escapeHtml(sale.telefono_cliente || '—')}</td>
      <td class="price-cell">${money(sale.total)}</td>
      <td class="align-right"><button class="action-button" type="button" data-sale-detail="${Number(sale.id_venta)}">Ver detalle</button></td>
    </tr>`).join('');
}

async function loadMovements() {
  const query = buildQuery({
    q: $('#movementSearch').value.trim(),
    tipo: $('#movementType').value,
    desde: $('#movementFrom').value,
    hasta: $('#movementTo').value,
    pagina: movementsPage,
    limite: 20
  });
  const result = await requestJson(`/api/movimientos${query}`);
  movementsTotalPages = Math.max(1, result.pagination.totalPages || 1);
  renderMovements(result.items);
  updatePagination('movement', result.pagination);
}

function movementLabel(movement) {
  if (movement.tipo === 'ENTRADA') return { label: 'Entrada', key: 'in' };
  if (movement.tipo === 'SALIDA') return { label: 'Salida por venta', key: 'out' };
  if (!movement.sentido_ajuste) return { label: 'Ajuste', key: 'adjust' };
  const direction = movement.sentido_ajuste === 'AUMENTO' ? 'Aumento' : 'Disminución';
  return { label: `Ajuste · ${direction}`, key: 'adjust' };
}

function renderMovements(movements) {
  const rows = $('#movementRows');
  if (!movements.length) {
    rows.innerHTML = '<tr><td colspan="6" class="table-empty">No hay movimientos para mostrar.</td></tr>';
    return;
  }
  rows.innerHTML = movements.map(movement => {
    const type = movementLabel(movement);
    const reference = movement.id_venta
      ? `Venta #${Number(movement.id_venta)}`
      : (movement.nota || '—');
    return `
      <tr>
        <td>${escapeHtml(formatDate(movement.fecha))}</td>
        <td><div class="table-product compact"><div><strong>${escapeHtml(movement.producto)}</strong><small>${escapeHtml(movement.codigo)}</small></div></div></td>
        <td><span class="movement-badge movement-${type.key}">${escapeHtml(type.label)}</span></td>
        <td><strong>${numberFormat(movement.cantidad)}</strong></td>
        <td>${escapeHtml(reference)}</td>
        <td>${escapeHtml(movement.trabajador || (movement.id_venta ? 'Compra de invitado' : 'Carga inicial'))}</td>
      </tr>`;
  }).join('');
}

function updatePagination(prefix, pagination) {
  const label = document.getElementById(`${prefix}PaginationInfo`);
  const previous = document.getElementById(`${prefix}Prev`);
  const next = document.getElementById(`${prefix}Next`);
  label.textContent = `Página ${pagination.page} de ${Math.max(1, pagination.totalPages)} · ${numberFormat(pagination.total)} registros`;
  previous.disabled = pagination.page <= 1;
  next.disabled = pagination.page >= Math.max(1, pagination.totalPages);
}

async function openSaleDetail(saleId) {
  $('#saleDialogTitle').textContent = `Venta #${saleId}`;
  $('#saleDialogMeta').textContent = 'Cargando información…';
  $('#saleDialogContent').innerHTML = '<p class="empty-state">Cargando detalle…</p>';
  $('#saleDialog').showModal();

  try {
    const detail = await requestJson(`/api/ventas/${saleId}`);
    const sale = detail.venta;
    $('#saleDialogMeta').textContent = `${formatDate(sale.fecha)} · ${sale.nombre_cliente}`;
    $('#saleDialogContent').innerHTML = `
      <div class="sale-customer-grid"><div><small>Cliente</small><strong>${escapeHtml(sale.nombre_cliente)}</strong></div><div><small>Teléfono</small><strong>${escapeHtml(sale.telefono_cliente || 'No proporcionado')}</strong></div><div><small>Estado</small><strong>${escapeHtml(sale.estado || 'Confirmada')}</strong></div></div>
      <div class="table-scroll"><table class="data-table detail-table"><thead><tr><th>Producto</th><th>Cantidad</th><th>Precio unitario</th><th>Subtotal</th></tr></thead><tbody>${detail.productos.map(item => `<tr><td>${escapeHtml(item.nombre_producto)}</td><td>${numberFormat(item.cantidad)}</td><td>${money(item.precio_unitario)}</td><td>${money(item.subtotal)}</td></tr>`).join('')}</tbody></table></div>
      <div class="sale-detail-total"><span>Total de la venta</span><strong>${money(sale.total)}</strong></div>`;
  } catch (error) {
    $('#saleDialogMeta').textContent = '';
    $('#saleDialogContent').innerHTML = `<p class="form-message error">${escapeHtml(error.message)}</p>`;
  }
}

async function loadReport() {
  const from = $('#reportFrom').value;
  const to = $('#reportTo').value;
  const result = await requestJson(`/api/reportes/resumen${buildQuery({ desde: from, hasta: to })}`);
  $('#reportSales').textContent = money(result.ventas.importe);
  $('#reportTransactions').textContent = numberFormat(result.ventas.cantidad);
  $('#reportUnits').textContent = numberFormat(result.inventario.unidades);
  $('#reportInventoryValue').textContent = money(result.inventario.valor);
  renderRanking('reportTopProducts', result.productos_mas_vendidos, 'No hay productos vendidos en este periodo.');
  renderDailySales('reportDailySales', result.ventas_por_dia, 'No se registraron ventas en este periodo.');
}

function initializeDateFilters() {
  const today = new Date();
  const firstOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  const todayValue = localDateString(today);
  const firstValue = localDateString(firstOfMonth);
  $('#salesFrom').value = firstValue;
  $('#salesTo').value = todayValue;
  $('#movementFrom').value = firstValue;
  $('#movementTo').value = todayValue;
  $('#reportFrom').value = firstValue;
  $('#reportTo').value = todayValue;
}

function clearProductImagePreview() {
  if (productImagePreviewUrl) URL.revokeObjectURL(productImagePreviewUrl);
  productImagePreviewUrl = null;
}

function renderProductImagePreview(source, altText = 'Vista previa de imagen') {
  const container = $('#productImagePreview');
  if (!source) {
    container.innerHTML = '<span class="image-preview-empty">Sin imagen seleccionada</span>';
    return;
  }
  container.innerHTML = `<img src="${escapeHtml(source)}" alt="${escapeHtml(altText)}">`;
}

function openProductDialog(product = null) {
  clearProductImagePreview();
  $('#productForm').reset();
  $('#productId').value = product ? product.id_producto : '';
  $('#productDialogTitle').textContent = product ? 'Editar producto' : 'Nuevo producto';
  $('#initialStockField').classList.toggle('hidden', Boolean(product));
  $('#productMin').value = product ? product.stock_minimo : 5;
  $('#productStock').value = 0;
  currentProductImage = product?.imagen_url || null;
  removeCurrentProductImage = false;
  $('#removeProductImageButton').classList.toggle('hidden', !currentProductImage);
  renderProductImagePreview(currentProductImage, product?.nombre || 'Imagen actual');
  if (product) {
    $('#productCode').value = product.codigo || '';
    $('#productName').value = product.nombre || '';
    $('#productDescription').value = product.descripcion || '';
    $('#productPrice').value = Number(product.precio).toFixed(2);
    $('#productCategory').value = product.id_categoria || '';
  }
  setFormMessage('productMessage', '');
  $('#productDialog').showModal();
}

async function editProduct(productId) {
  try {
    const product = await requestJson(`/api/productos/${productId}`);
    openProductDialog(product);
  } catch (error) {
    showToast(error.message, true);
  }
}

async function uploadProductImage(productId, file) {
  const response = await fetch(`/api/productos/${productId}/imagen`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { Accept: 'application/json', 'Content-Type': file.type },
    body: file
  });
  let data = {};
  try { data = await response.json(); } catch { data = {}; }
  if (!response.ok) throw new Error(data.error || 'No se pudo subir la imagen.');
  return data;
}

async function saveProduct(event) {
  event.preventDefault();
  const id = $('#productId').value;
  const isEditing = Boolean(id);
  const body = {
    codigo: $('#productCode').value.trim(),
    nombre: $('#productName').value.trim(),
    descripcion: $('#productDescription').value.trim(),
    precio: $('#productPrice').value,
    stock_minimo: $('#productMin').value,
    id_categoria: $('#productCategory').value || null
  };
  if (!isEditing) body.stock = $('#productStock').value;

  const button = $('#saveProductButton');
  button.disabled = true;
  button.textContent = 'Guardando…';
  setFormMessage('productMessage', '');

  try {
    const data = await requestJson(isEditing ? `/api/productos/${id}` : '/api/productos', {
      method: isEditing ? 'PUT' : 'POST',
      body: JSON.stringify(body)
    });
    const savedId = isEditing ? Number(id) : Number(data.id_producto);
    const imageFile = $('#productImage').files[0];
    try {
      if (imageFile) {
        await uploadProductImage(savedId, imageFile);
      } else if (removeCurrentProductImage && currentProductImage) {
        await requestJson(`/api/productos/${savedId}/imagen`, { method: 'DELETE' });
      }
    } catch (imageError) {
      // El producto ya quedó guardado. Mantener el ID para que reintentar no duplique el artículo.
      $('#productId').value = String(savedId);
      $('#productDialogTitle').textContent = 'Editar producto';
      $('#initialStockField').classList.add('hidden');
      await Promise.all([loadProducts(), loadOverview()]);
      setFormMessage('productMessage', `El producto se guardó, pero la imagen no: ${imageError.message} Puedes volver a intentarlo.`, true);
      return;
    }

    $('#productDialog').close();
    showToast(data.mensaje || 'Producto guardado correctamente.');
    await Promise.all([loadProducts(), loadOverview()]);
  } catch (error) {
    setFormMessage('productMessage', error.message, true);
  } finally {
    button.disabled = false;
    button.textContent = 'Guardar producto';
  }
}

function openEntryDialog(product) {
  $('#entryForm').reset();
  $('#entryProductId').value = product.id_producto;
  $('#entryProductName').textContent = `${product.nombre} · Stock actual: ${numberFormat(product.stock)}`;
  $('#entryQuantity').value = 1;
  setFormMessage('entryMessage', '');
  $('#entryDialog').showModal();
}

async function saveEntry(event) {
  event.preventDefault();
  const id = $('#entryProductId').value;
  const button = $('#saveEntryButton');
  button.disabled = true;
  button.textContent = 'Registrando…';
  try {
    const data = await requestJson(`/api/productos/${id}/entrada`, {
      method: 'POST',
      body: JSON.stringify({ cantidad: $('#entryQuantity').value })
    });
    $('#entryDialog').close();
    showToast(data.mensaje || 'Entrada registrada.');
    await Promise.all([loadProducts(), loadOverview(), loadMovements()]);
  } catch (error) {
    setFormMessage('entryMessage', error.message, true);
  } finally {
    button.disabled = false;
    button.textContent = 'Registrar entrada';
  }
}

function openAdjustDialog(product) {
  $('#adjustForm').reset();
  $('#adjustProductId').value = product.id_producto;
  $('#adjustProductName').textContent = `${product.nombre} · Stock actual: ${numberFormat(product.stock)}`;
  $('#adjustQuantity').value = 1;
  setFormMessage('adjustMessage', '');
  $('#adjustDialog').showModal();
}

async function saveAdjustment(event) {
  event.preventDefault();
  const id = $('#adjustProductId').value;
  const button = $('#saveAdjustButton');
  button.disabled = true;
  button.textContent = 'Guardando…';
  try {
    const data = await requestJson(`/api/productos/${id}/ajuste`, {
      method: 'POST',
      body: JSON.stringify({
        cantidad: $('#adjustQuantity').value,
        sentido_ajuste: $('#adjustDirection').value,
        nota: $('#adjustNote').value.trim()
      })
    });
    $('#adjustDialog').close();
    showToast(`${data.mensaje} Nuevo stock: ${numberFormat(data.stock)}.`);
    await Promise.all([loadProducts(), loadOverview(), loadMovements()]);
  } catch (error) {
    setFormMessage('adjustMessage', error.message, true);
  } finally {
    button.disabled = false;
    button.textContent = 'Guardar ajuste';
  }
}

async function deactivateProduct(productId) {
  const product = workerProducts.find(item => Number(item.id_producto) === productId);
  if (!product) return;
  const confirmed = window.confirm(`¿Desactivar "${product.nombre}"? El producto dejará de aparecer en el catálogo, pero conservará su historial.`);
  if (!confirmed) return;

  try {
    const data = await requestJson(`/api/productos/${productId}`, { method: 'DELETE' });
    showToast(data.mensaje || 'Producto desactivado.');
    await Promise.all([loadProducts(), loadOverview()]);
  } catch (error) {
    showToast(error.message, true);
  }
}

function handleInventoryAction(event) {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const id = Number(button.dataset.id);
  const product = workerProducts.find(item => Number(item.id_producto) === id);
  if (!product) return;

  if (button.dataset.action === 'edit') editProduct(id);
  if (button.dataset.action === 'entry') openEntryDialog(product);
  if (button.dataset.action === 'adjust') openAdjustDialog(product);
  if (button.dataset.action === 'deactivate') deactivateProduct(id);
}

function debounce(callback, key) {
  window.clearTimeout(key === 'sales' ? debounceSalesTimer : debounceMovementsTimer);
  const timer = window.setTimeout(callback, 300);
  if (key === 'sales') debounceSalesTimer = timer;
  else debounceMovementsTimer = timer;
}

function refreshCurrentView() {
  const active = document.querySelector('.nav-item.active')?.dataset.view;
  const loaders = {
    overview: loadOverview,
    inventory: loadProducts,
    movements: loadMovements,
    sales: loadSales,
    reports: loadReport
  };
  loaders[active]?.().catch(error => showToast(error.message, true));
}

function setConnectionStatus(isOnline) {
  const element = $('#workerConnectionStatus');
  element.classList.toggle('connection-online', isOnline);
  element.innerHTML = `<i></i>${isOnline ? ' En línea' : ' Sin conexión'}`;
}

// Navegación principal.
document.querySelectorAll('[data-view]').forEach(button => {
  button.addEventListener('click', () => switchView(button.dataset.view));
});

document.querySelectorAll('[data-go]').forEach(button => {
  button.addEventListener('click', () => switchView(button.dataset.go));
});

document.querySelectorAll('[data-refresh]').forEach(button => {
  button.addEventListener('click', refreshCurrentView);
});

document.querySelectorAll('[data-close]').forEach(button => {
  button.addEventListener('click', () => document.getElementById(button.dataset.close).close());
});

$('#loginForm').addEventListener('submit', login);
$('#logoutButton').addEventListener('click', logout);
$('#quickAddButton').addEventListener('click', () => openProductDialog());
$('#newProductButton').addEventListener('click', () => openProductDialog());
$('#productImage').addEventListener('change', event => {
  const file = event.target.files[0];
  removeCurrentProductImage = false;
  $('#removeProductImageButton').classList.toggle('hidden', !currentProductImage);
  if (!file) {
    clearProductImagePreview();
    renderProductImagePreview(removeCurrentProductImage ? null : currentProductImage);
    return;
  }
  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowed.includes(file.type) || file.size > 3 * 1024 * 1024) {
    event.target.value = '';
    setFormMessage('productMessage', 'Selecciona una imagen JPG, PNG o WebP de máximo 3 MB.', true);
    return;
  }
  clearProductImagePreview();
  productImagePreviewUrl = URL.createObjectURL(file);
  renderProductImagePreview(productImagePreviewUrl, file.name);
  setFormMessage('productMessage', '');
});

$('#removeProductImageButton').addEventListener('click', () => {
  $('#productImage').value = '';
  removeCurrentProductImage = true;
  clearProductImagePreview();
  renderProductImagePreview(null);
  $('#removeProductImageButton').classList.add('hidden');
});

$('#productForm').addEventListener('submit', saveProduct);
$('#entryForm').addEventListener('submit', saveEntry);
$('#adjustForm').addEventListener('submit', saveAdjustment);
$('#workerProductRows').addEventListener('click', handleInventoryAction);
$('#salesRows').addEventListener('click', event => {
  const button = event.target.closest('[data-sale-detail]');
  if (button) openSaleDetail(Number(button.dataset.saleDetail));
});

$('#inventorySearch').addEventListener('input', renderProducts);
$('#inventoryCategory').addEventListener('change', renderProducts);
$('#inventoryStockFilter').addEventListener('change', renderProducts);
$('#salesSearch').addEventListener('input', () => debounce(() => { salesPage = 1; loadSales().catch(error => showToast(error.message, true)); }, 'sales'));
$('#salesFrom').addEventListener('change', () => { salesPage = 1; loadSales().catch(error => showToast(error.message, true)); });
$('#salesTo').addEventListener('change', () => { salesPage = 1; loadSales().catch(error => showToast(error.message, true)); });
$('#movementSearch').addEventListener('input', () => debounce(() => { movementsPage = 1; loadMovements().catch(error => showToast(error.message, true)); }, 'movements'));
$('#movementType').addEventListener('change', () => { movementsPage = 1; loadMovements().catch(error => showToast(error.message, true)); });
$('#movementFrom').addEventListener('change', () => { movementsPage = 1; loadMovements().catch(error => showToast(error.message, true)); });
$('#movementTo').addEventListener('change', () => { movementsPage = 1; loadMovements().catch(error => showToast(error.message, true)); });
$('#runReportButton').addEventListener('click', () => loadReport().catch(error => showToast(error.message, true)));

$('#salesPrev').addEventListener('click', () => {
  if (salesPage > 1) { salesPage -= 1; loadSales().catch(error => showToast(error.message, true)); }
});
$('#salesNext').addEventListener('click', () => {
  if (salesPage < salesTotalPages) { salesPage += 1; loadSales().catch(error => showToast(error.message, true)); }
});
$('#movementPrev').addEventListener('click', () => {
  if (movementsPage > 1) { movementsPage -= 1; loadMovements().catch(error => showToast(error.message, true)); }
});
$('#movementNext').addEventListener('click', () => {
  if (movementsPage < movementsTotalPages) { movementsPage += 1; loadMovements().catch(error => showToast(error.message, true)); }
});

socket.on('connect', () => setConnectionStatus(true));
socket.on('disconnect', () => setConnectionStatus(false));
socket.on('inventario:actualizado', () => {
  if (!sessionActive) return;
  loadProducts().catch(error => console.error('No se pudo actualizar inventario:', error));
  const view = document.querySelector('.nav-item.active')?.dataset.view;
  if (view === 'overview' || view === 'reports') refreshCurrentView();
  if (view === 'movements') loadMovements();
});

checkExistingSession();
