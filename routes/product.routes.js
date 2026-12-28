const express = require('express');

const router = express.Router();

const { requireWorker } = require('../middleware/auth');

const {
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
} = require('../controllers/product.controller');


// CONSULTAR PRODUCTOS
router.get('/', listProducts);

// CONSULTAR CATEGORIAS
router.get('/categorias', listCategories);

// CONSULTAR PRODUCTO INDIVIDUAL
router.get('/:id', getProductById);

// CREAR PRODUCTO
router.post('/', requireWorker, createProduct);

// ACTUALIZAR PRODUCTO
router.put('/:id', requireWorker, updateProduct);

// SUBIR O REEMPLAZAR LA IMAGEN (binario JPEG/PNG/WebP, máximo 3 MB).
router.put('/:id/imagen', requireWorker, express.raw({
    type: ['image/jpeg', 'image/png', 'image/webp'],
    limit: '3mb'
}), uploadProductImage);

// QUITAR LA IMAGEN DEL PRODUCTO.
router.delete('/:id/imagen', requireWorker, deleteProductImage);

// DESACTIVAR PRODUCTO
router.delete('/:id', requireWorker, deleteProduct);

// REGISTRAR ENTRADA DE INVENTARIO
router.post('/:id/entrada', requireWorker, addStock);

// AJUSTAR EXISTENCIAS CON MOTIVO Y DIRECCION
router.post('/:id/ajuste', requireWorker, adjustStock);

module.exports = router;