const express = require('express')
const { authMiddleware, soloAdmin } = require('../middleware/auth')
const router = express.Router()

router.get('/', async (req, res) => {
  try {
    const [rows] = await req.tenantPool.query('SELECT * FROM configuracion WHERE id = 1 LIMIT 1')
    res.json({ success: true, data: rows[0] || {} })
  } catch (err) { res.status(500).json({ success: false, error: { message: err.message } }) }
})

router.put('/', authMiddleware, soloAdmin, async (req, res) => {
  try {
    // Actualización parcial: solo se tocan los campos que llegan (antes, al guardar sin
    // imprimir_auto/mostrar_costos se reseteaban a 0, y el eslogan no se guardaba).
    const b = req.body || {}
    const texto = ['nombre_negocio', 'nit', 'telefono', 'ciudad', 'direccion', 'slogan']
    const flags = ['imprimir_auto', 'mostrar_costos', 'pedidos_publicos']
    const cols = [], vals = []
    for (const k of texto) if (b[k] !== undefined) { cols.push(k); vals.push(String(b[k] ?? '').trim() || null) }
    for (const k of flags) if (b[k] !== undefined) { cols.push(k); vals.push(b[k] ? 1 : 0) }
    if (cols.includes('nombre_negocio') && !vals[cols.indexOf('nombre_negocio')]) {
      return res.status(400).json({ success: false, error: { message: 'El nombre del negocio es obligatorio' } })
    }
    if (cols.length) {
      await req.tenantPool.query('INSERT IGNORE INTO configuracion (id) VALUES (1)')
      await req.tenantPool.query(`UPDATE configuracion SET ${cols.map(c => `\`${c}\` = ?`).join(', ')} WHERE id = 1`, vals)
    }
    res.json({ success: true })
  } catch (err) { res.status(500).json({ success: false, error: { message: err.message } }) }
})

router.put('/logo', authMiddleware, soloAdmin, async (req, res) => {
  try {
    const { logo_url } = req.body
    await req.tenantPool.query('UPDATE configuracion SET logo_url = ? WHERE id = 1', [logo_url])
    res.json({ success: true })
  } catch (err) { res.status(500).json({ success: false, error: { message: err.message } }) }
})

router.delete('/logo', authMiddleware, soloAdmin, async (req, res) => {
  try {
    await req.tenantPool.query('UPDATE configuracion SET logo_url = NULL WHERE id = 1')
    res.json({ success: true })
  } catch (err) { res.status(500).json({ success: false, error: { message: err.message } }) }
})

module.exports = router
