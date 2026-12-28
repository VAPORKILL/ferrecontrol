'use strict';

const pool = require('../config/db');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { detectImageMime, imageExtension } = require('../utils/image-upload');

const PRODUCT_IMAGE_DIR = path.join(__dirname, '..', 'uploads', 'products');
const MAX_PRODUCT_IMAGE_BYTES = 3 * 1024 * 1024;
const {
  MAX_INT_STOCK,
  parseInteger,
  parseMoneyCents,
  normalizeRequiredText,
  normalizeOptionalText,
  calculateStockAdjustment
} = require('../utils/validation');

function notifyInventory(req) {
  req.app.get('io')?.emit('inventario:actualizado');
}

function parseCategory(value) {
  if (value === undefined || value === null || value === '') {
    return { valid: true, value: null };
  }
  const parsed = parseInteger(value, 1, 4_294_967_295);
  return { valid: parsed !== null, value: parsed };
}

// Lista el catálogo activo. Esta consulta es pública.
async function listProducts(req, res) {
  try {
    const [products] = await pool.execute(`
      SELECT p.id_producto, p.codigo, p.nombre, p.descripcion,
             p.precio, p.stock, p.stock_minimo, p.imagen_url,
             p.id_categoria, c.nombre AS categoria
      FROM productos p
      LEFT JOIN categorias c ON c.id_categoria = p.id_categoria
      WHERE p.activo = 1
      ORDER BY p.nombre
    `);
    return res.json(products);
  } catch (error) {
    console.error('Error listando productos:', error);
    return res.status(500).json({ error: 'No se pudieron consultar los productos.' });
  }
}

// Devuelve categorías para los filtros y el formulario del trabajador.
async function listCategories(req, res) {
  try {
    const [rows] = await pool.execute(
      'SELECT id_categoria, nombre FROM categorias ORDER BY nombre'
    );
    return res.json(rows);
  } catch (error) {
    console.error('Error listando categorías:', error);
    return res.status(500).json({ error: 'No se pudieron consultar las categorías.' });
  }
}

// Da de alta un producto. El stock inicial se registra en el historial.
async function createProduct(req, res) {
  const body = req.body || {};
  const codigo = normalizeRequiredText(body.codigo, 30);
  const nombre = normalizeRequiredText(body.nombre, 120);
  const descripcion = normalizeOptionalText(body.descripcion, 255);
  const precioCentavos = parseMoneyCents(body.precio);
  const stock = parseInteger(body.stock, 0, MAX_INT_STOCK);
  const stockMinimo = parseInteger(body.stock_minimo ?? 5, 0, MAX_INT_STOCK);
  const categoria = parseCategory(body.id_categoria);

  if (!codigo || !nombre || !descripcion.valid || precioCentavos === null ||
      stock === null || stockMinimo === null || !categoria.valid) {
    return res.status(400).json({
      error: 'Revisa código (máximo 30), nombre (máximo 120), descripción (máximo 255), precio, stock y categoría.'
    });
  }

  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [result] = await connection.execute(
      `INSERT INTO productos
       (codigo, nombre, descripcion, precio, stock, stock_minimo, id_categoria)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [codigo, nombre, descripcion.value, (precioCentavos / 100).toFixed(2),
        stock, stockMinimo, categoria.value]
    );

    if (stock > 0) {
      await connection.execute(
        `INSERT INTO movimientos (id_producto, id_usuario, tipo, cantidad, nota)
         VALUES (?, ?, 'ENTRADA', ?, 'Stock inicial del producto')`,
        [result.insertId, req.user.id, stock]
      );
    }

    await connection.commit();
    notifyInventory(req);
    return res.status(201).json({
      mensaje: 'Producto creado correctamente.',
      id_producto: result.insertId
    });
  } catch (error) {
    if (connection) await connection.rollback();
    console.error('Error creando producto:', error);

    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'Ya existe un producto con ese código.' });
    }
    if (error.code === 'ER_NO_REFERENCED_ROW_2') {
      return res.status(400).json({ error: 'La categoría seleccionada no existe.' });
    }
    return res.status(500).json({ error: 'No se pudo crear el producto.' });
  } finally {
    if (connection) connection.release();
  }
}

// Registra una entrada de mercancía y suma las existencias sin desbordar INT.
async function addStock(req, res) {
  const idProducto = parseInteger(req.params.id, 1, 4_294_967_295);
  const cantidad = parseInteger(req.body?.cantidad, 1, MAX_INT_STOCK);

  if (idProducto === null || cantidad === null) {
    return res.status(400).json({ error: 'Indica un producto y una cantidad válida.' });
  }

  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [products] = await connection.execute(
      'SELECT id_producto, stock FROM productos WHERE id_producto = ? AND activo = 1 FOR UPDATE',
      [idProducto]
    );

    if (!products.length) {
      await connection.rollback();
      return res.status(404).json({ error: 'Producto no encontrado.' });
    }

    const currentStock = Number(products[0].stock);
    if (!Number.isInteger(currentStock) || currentStock < 0 ||
        currentStock > MAX_INT_STOCK - cantidad) {
      await connection.rollback();
      return res.status(409).json({ error: 'La entrada supera el máximo de existencias permitido.' });
    }

    await connection.execute(
      'UPDATE productos SET stock = stock + ? WHERE id_producto = ?',
      [cantidad, idProducto]
    );

    await connection.execute(
      `INSERT INTO movimientos (id_producto, id_usuario, tipo, cantidad, nota)
       VALUES (?, ?, 'ENTRADA', ?, 'Entrada registrada por trabajador')`,
      [idProducto, req.user.id, cantidad]
    );

    await connection.commit();
    notifyInventory(req);
    return res.json({ mensaje: 'Entrada registrada correctamente.' });
  } catch (error) {
    if (connection) await connection.rollback();
    console.error('Error agregando stock:', error);
    return res.status(500).json({ error: 'No se pudo registrar la entrada.' });
  } finally {
    if (connection) connection.release();
  }
}

// Ajusta existencias hacia arriba o abajo y conserva el sentido y motivo en movimientos.
async function adjustStock(req, res) {
  const idProducto = parseInteger(req.params.id, 1, 4_294_967_295);
  const body = req.body || {};
  const cantidad = parseInteger(body.cantidad, 1, MAX_INT_STOCK);
  const sentido = body.sentido_ajuste;
  const nota = normalizeRequiredText(body.nota, 255);

  if (idProducto === null || cantidad === null ||
      !['AUMENTO', 'DISMINUCION'].includes(sentido) || !nota) {
    return res.status(400).json({
      error: 'Indica una cantidad, el sentido del ajuste y un motivo de hasta 255 caracteres.'
    });
  }

  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [products] = await connection.execute(
      'SELECT id_producto, stock FROM productos WHERE id_producto = ? AND activo = 1 FOR UPDATE',
      [idProducto]
    );

    if (!products.length) {
      await connection.rollback();
      return res.status(404).json({ error: 'Producto no encontrado.' });
    }

    const currentStock = Number(products[0].stock);
    const newStock = calculateStockAdjustment(currentStock, cantidad, sentido);

    if (newStock === null) {
      await connection.rollback();
      return res.status(409).json({
        error: sentido === 'DISMINUCION'
          ? 'El ajuste no puede dejar existencias negativas.'
          : 'El ajuste supera el máximo de existencias permitido.'
      });
    }

    await connection.execute(
      'UPDATE productos SET stock = ? WHERE id_producto = ?',
      [newStock, idProducto]
    );
    await connection.execute(
      `INSERT INTO movimientos
       (id_producto, id_usuario, tipo, sentido_ajuste, cantidad, nota)
       VALUES (?, ?, 'AJUSTE', ?, ?, ?)`,
      [idProducto, req.user.id, sentido, cantidad, nota]
    );

    await connection.commit();
    notifyInventory(req);
    return res.json({ mensaje: 'Ajuste registrado correctamente.', stock: newStock });
  } catch (error) {
    if (connection) await connection.rollback();
    console.error('Error ajustando stock:', error);
    return res.status(500).json({ error: 'No se pudo registrar el ajuste.' });
  } finally {
    if (connection) connection.release();
  }
}

// Consulta un producto activo por ID.
async function getProductById(req, res) {
  const id = parseInteger(req.params.id, 1, 4_294_967_295);
  if (id === null) return res.status(400).json({ error: 'ID no válido.' });

  try {
    const [products] = await pool.execute(
      `SELECT id_producto, codigo, nombre, descripcion, precio, stock,
              stock_minimo, id_categoria, imagen_url
       FROM productos WHERE id_producto = ? AND activo = 1`,
      [id]
    );
    if (!products.length) return res.status(404).json({ error: 'Producto no encontrado.' });
    return res.json(products[0]);
  } catch (error) {
    console.error('Error consultando producto:', error);
    return res.status(500).json({ error: 'No se pudo consultar el producto.' });
  }
}

// Actualiza datos comerciales; el stock solo cambia mediante movimientos.
async function updateProduct(req, res) {
  const id = parseInteger(req.params.id, 1, 4_294_967_295);
  const body = req.body || {};
  const codigo = normalizeRequiredText(body.codigo, 30);
  const nombre = normalizeRequiredText(body.nombre, 120);
  const descripcion = normalizeOptionalText(body.descripcion, 255);
  const precioCentavos = parseMoneyCents(body.precio);
  const stockMinimo = parseInteger(body.stock_minimo, 0, MAX_INT_STOCK);
  const categoria = parseCategory(body.id_categoria);

  if (id === null || !codigo || !nombre || !descripcion.valid ||
      precioCentavos === null || stockMinimo === null || !categoria.valid) {
    return res.status(400).json({ error: 'Datos del producto no válidos.' });
  }

  let connection;
  try {
    connection = await pool.getConnection();
    await connection.beginTransaction();

    const [existing] = await connection.execute(
      'SELECT id_producto FROM productos WHERE id_producto = ? AND activo = 1 FOR UPDATE',
      [id]
    );
    if (!existing.length) {
      await connection.rollback();
      return res.status(404).json({ error: 'Producto no encontrado.' });
    }

    await connection.execute(
      `UPDATE productos
       SET codigo = ?, nombre = ?, descripcion = ?, precio = ?,
           stock_minimo = ?, id_categoria = ?
       WHERE id_producto = ? AND activo = 1`,
      [codigo, nombre, descripcion.value, (precioCentavos / 100).toFixed(2),
        stockMinimo, categoria.value, id]
    );

    await connection.commit();
    notifyInventory(req);
    return res.json({ mensaje: 'Producto actualizado correctamente.' });
  } catch (error) {
    if (connection) await connection.rollback();
    console.error('Error actualizando producto:', error);
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'El código del producto ya existe.' });
    }
    if (error.code === 'ER_NO_REFERENCED_ROW_2') {
      return res.status(400).json({ error: 'La categoría seleccionada no existe.' });
    }
    return res.status(500).json({ error: 'No se pudo actualizar el producto.' });
  } finally {
    if (connection) connection.release();
  }
}



async function removeStoredProductImage(imageUrl) {
  if (!imageUrl) return;
  const filename = path.basename(String(imageUrl));
  if (!/^[a-f0-9-]{36}\.(?:jpg|png|webp)$/i.test(filename)) return;
  try {
    await fs.unlink(path.join(PRODUCT_IMAGE_DIR, filename));
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('No se pudo eliminar la imagen anterior:', error.message);
  }
}

// Recibe el archivo binario en una ruta protegida. No confía en el nombre del archivo del cliente.
async function uploadProductImage(req, res) {
  const id = parseInteger(req.params.id, 1, 4_294_967_295);
  if (id === null) return res.status(400).json({ error: 'ID de producto no válido.' });
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
    return res.status(400).json({ error: 'Selecciona una imagen JPEG, PNG o WebP.' });
  }
  if (req.body.length > MAX_PRODUCT_IMAGE_BYTES) {
    return res.status(413).json({ error: 'La imagen no puede superar 3 MB.' });
  }

  const declaredMime = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  const actualMime = detectImageMime(req.body);
  if (!actualMime || actualMime !== declaredMime) {
    return res.status(400).json({ error: 'El contenido no coincide con una imagen JPEG, PNG o WebP válida.' });
  }

  let filename;
  let newImageUrl;
  try {
    const [rows] = await pool.execute(
      'SELECT imagen_url FROM productos WHERE id_producto = ? AND activo = 1', [id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Producto no encontrado.' });

    await fs.mkdir(PRODUCT_IMAGE_DIR, { recursive: true });
    filename = `${randomUUID()}.${imageExtension(actualMime)}`;
    newImageUrl = `/uploads/products/${filename}`;
    await fs.writeFile(path.join(PRODUCT_IMAGE_DIR, filename), req.body, { flag: 'wx' });

    await pool.execute(
      'UPDATE productos SET imagen_url = ? WHERE id_producto = ? AND activo = 1',
      [newImageUrl, id]
    );
    await removeStoredProductImage(rows[0].imagen_url);
    notifyInventory(req);
    return res.status(201).json({ mensaje: 'Imagen del producto guardada correctamente.', imagen_url: newImageUrl });
  } catch (error) {
    if (filename) await removeStoredProductImage(`/uploads/products/${filename}`);
    console.error('Error guardando imagen del producto:', error);
    return res.status(500).json({ error: 'No se pudo guardar la imagen del producto.' });
  }
}

async function deleteProductImage(req, res) {
  const id = parseInteger(req.params.id, 1, 4_294_967_295);
  if (id === null) return res.status(400).json({ error: 'ID de producto no válido.' });

  try {
    const [rows] = await pool.execute(
      'SELECT imagen_url FROM productos WHERE id_producto = ? AND activo = 1', [id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Producto no encontrado.' });
    await pool.execute('UPDATE productos SET imagen_url = NULL WHERE id_producto = ?', [id]);
    await removeStoredProductImage(rows[0].imagen_url);
    notifyInventory(req);
    return res.json({ mensaje: 'Imagen del producto eliminada correctamente.' });
  } catch (error) {
    console.error('Error eliminando imagen del producto:', error);
    return res.status(500).json({ error: 'No se pudo eliminar la imagen del producto.' });
  }
}

// Desactivación lógica: conserva las relaciones con ventas y movimientos.
async function deleteProduct(req, res) {
  const id = parseInteger(req.params.id, 1, 4_294_967_295);
  if (id === null) return res.status(400).json({ error: 'ID no válido.' });

  try {
    const [result] = await pool.execute(
      'UPDATE productos SET activo = 0 WHERE id_producto = ? AND activo = 1',
      [id]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Producto no encontrado.' });
    }
    notifyInventory(req);
    return res.json({ mensaje: 'Producto desactivado correctamente.' });
  } catch (error) {
    console.error('Error desactivando producto:', error);
    return res.status(500).json({ error: 'No se pudo desactivar el producto.' });
  }
}

module.exports = {
  listProducts,
  listCategories,
  createProduct,
  addStock,
  adjustStock,
  getProductById,
  updateProduct,
  uploadProductImage,
  deleteProductImage,
  deleteProduct
};
