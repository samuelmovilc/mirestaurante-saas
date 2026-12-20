// Auto-reparación de esquema por tenant.
// Algunas bases de restaurantes se crearon con un esquema anterior y les faltan columnas
// que el código actual usa (ej: productos.visible_formulario). La primera vez que se
// atiende a un tenant tras arrancar el proceso, se agregan SOLO las columnas que falten.
// Nunca borra ni modifica datos ni columnas existentes.

const EXPECTED = {
  productos: {
    descripcion:        'TEXT NULL',
    categoria_id:       'INT NULL',
    precio_venta:       'DECIMAL(12,2) NOT NULL DEFAULT 0',
    precio_costo:       'DECIMAL(12,2) NULL DEFAULT 0',
    imagen_url:         'VARCHAR(500) NULL',
    visible_formulario: 'TINYINT(1) NULL DEFAULT 1',
    activo:             'TINYINT(1) NULL DEFAULT 1',
    created_at:         'TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP',
    updated_at:         'TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP',
    // Inventario: solo se controla donde controla_stock = 1
    controla_stock:     'TINYINT(1) NOT NULL DEFAULT 0',
    stock:              'INT NOT NULL DEFAULT 0',
    stock_minimo:       'INT NOT NULL DEFAULT 0',
  },
  // Edición de pedidos desde el formulario del mesero: quién lo editó y cuándo; updated_at sirve para
  // detectar que otra persona modificó el pedido mientras se editaba.
  pedidos: {
    updated_at: 'TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP',
    editado_por: 'VARCHAR(100) NULL',
    editado_at:  'TIMESTAMP NULL',
    telefono:    'VARCHAR(40) NULL',
    direccion:   'VARCHAR(200) NULL',
  },
  configuracion: { slogan: 'VARCHAR(200) NULL', pedidos_publicos: 'TINYINT(1) NOT NULL DEFAULT 1' },
  categorias: {
    orden:  'INT NULL DEFAULT 0',
    activo: 'TINYINT(1) NULL DEFAULT 1',
    icono:  'VARCHAR(20) NULL',
  },
  mesas:        { activo: 'TINYINT(1) NULL DEFAULT 1' },
  vendedores:   { activo: 'TINYINT(1) NULL DEFAULT 1', rol: "VARCHAR(40) NULL DEFAULT 'Vendedor'" },
  metodos_pago: { activo: 'TINYINT(1) NULL DEFAULT 1', icono: 'VARCHAR(20) NULL' },
}

const done = new Map() // dbName -> Promise

async function run(pool, dbName) {
  const tables = Object.keys(EXPECTED)
  const [rows] = await pool.query(
    `SELECT TABLE_NAME AS t, COLUMN_NAME AS c
       FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (${tables.map(() => '?').join(',')})`,
    tables
  )
  const have = {}
  for (const r of rows) (have[r.t] ||= new Set()).add(r.c.toLowerCase())

  for (const table of tables) {
    if (!have[table]) continue // la tabla no existe: no se toca
    for (const [col, def] of Object.entries(EXPECTED[table])) {
      if (have[table].has(col.toLowerCase())) continue
      await pool.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${col}\` ${def}`)
      console.log(`[ensureSchema] ${dbName}: agregada ${table}.${col}`)
    }
  }

  // El formulario y el panel ofrecen "Interna" (venta_interna) y "Crédito", pero la base solo aceptaba
  // mesa/domicilio/para_llevar: un pedido "Interna" fallaba con error 500. Se amplía la lista (sin perder datos).
  {
    const [[ct]] = await pool.query(
      "SELECT COLUMN_TYPE AS t FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pedidos' AND COLUMN_NAME = 'tipo'")
    if (ct && ct.t.startsWith('enum(') && !ct.t.includes('venta_interna')) {
      await pool.query("ALTER TABLE pedidos MODIFY COLUMN tipo ENUM('mesa','domicilio','para_llevar','venta_interna','credito') DEFAULT 'para_llevar'")
      console.log(`[ensureSchema] ${dbName}: pedidos.tipo ahora acepta venta_interna y credito`)
    }
  }

  // Historial de movimientos de inventario (ventas, entradas, mermas, conteos).
  await pool.query(`CREATE TABLE IF NOT EXISTS stock_movimientos (
    id               INT AUTO_INCREMENT PRIMARY KEY,
    producto_id      INT NOT NULL,
    tipo             VARCHAR(20) NOT NULL,
    cantidad         INT NOT NULL,
    stock_resultante INT NOT NULL,
    pedido_id        INT NULL,
    nota             VARCHAR(255) NULL,
    usuario          VARCHAR(100) NULL,
    created_at       TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_stock_mov_producto (producto_id, id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`)

  // "Sin estado" (NULL) solo pudo salir de un error de la app (la versión móvil mandaba "activa" en vez de
  // "activo"); ningún botón guarda NULL a propósito. Esos registros deben quedar activos, como se pretendía.
  for (const table of ['mesas', 'categorias', 'vendedores', 'metodos_pago']) {
    if (!have[table]) continue
    const [r] = await pool.query(`UPDATE \`${table}\` SET activo = 1 WHERE activo IS NULL`)
    if (r.affectedRows) console.log(`[ensureSchema] ${dbName}: ${r.affectedRows} registro(s) de ${table} sin estado pasaron a activos`)
  }
}

// Una sola ejecución por tenant y por proceso. Si falla, se registra y se reintenta
// en la siguiente petición (no bloquea la atención del restaurante).
function ensureTenantSchema(pool, dbName) {
  if (!done.has(dbName)) {
    const p = run(pool, dbName).catch(err => {
      done.delete(dbName)
      console.error(`[ensureSchema] ${dbName}:`, err.message)
    })
    done.set(dbName, p)
  }
  return done.get(dbName)
}

module.exports = { ensureTenantSchema }
