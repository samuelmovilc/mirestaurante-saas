import { filtrarProductos } from '../lib/buscar'
import MisPedidos from '../components/MisPedidos'
import { useState, useEffect, useMemo } from 'react'
import { api, fmt } from '../lib/api'
import { useToast } from '../hooks/useToast'
import { getTenant, getToken } from '../lib/session'
import { linkDeshabilitado, sloganLimpio } from '../lib/linkPedidos'

export default function PedidoPage() {
  const { toast, ToastContainer } = useToast()

  const [config, setConfig]         = useState({})
  const [categorias, setCategorias] = useState([])
  const [mesas, setMesas]           = useState([])
  const [vendedores, setVendedores] = useState([])
  const [productos, setProductos]   = useState([])
  const [loading, setLoading]       = useState(true)

  const DEFAULT_CLIENTE = 'Cliente pos - 2222'
  const [cliente, setCliente]       = useState(DEFAULT_CLIENTE)
  const [vendedorId, setVendedorId] = useState('')
  const [tipo, setTipo]             = useState('mesa')
  const [mesaId, setMesaId]         = useState('')
  const [telefono, setTelefono]     = useState('')
  const [direccion, setDireccion]   = useState('')
  const [obs, setObs]               = useState('')
  const [catActiva, setCatActiva]   = useState('todos')
  const [busqueda, setBusqueda]     = useState('')
  const [carrito, setCarrito]       = useState([])
  const [enviando, setEnviando]     = useState(false)
  const [vista, setVista]           = useState('nuevo') // 'nuevo' | 'mis'

  useEffect(() => {
    Promise.all([
      api.getConfig(),
      api.getCategorias(),
      api.getMesas(),
      api.getVendedores(),
      api.getProductos({ activo: 1, visible_formulario: 1 }),
    ]).then(([cfg, cats, mes, vends, prods]) => {
      setConfig(cfg.data || {})
      setCategorias(cats.data || [])
      setMesas(mes.data || [])
      if ((mes.data || []).length > 0) {
        setMesaId(mes.data[0].id)
      }
      setVendedores((vends.data || []).filter(v => v.activo))
      setProductos(prods.data || [])
    }).catch(console.error)
      .finally(() => setLoading(false))
  }, [])

  // Regla: sin caja abierta no se toman pedidos.
  const [cajaAbierta, setCajaAbierta] = useState(null) // null = aún no se sabe
  // Mesas con un pedido activo: no admiten otro hasta que se liquide o cancele.
  const [ocupadas, setOcupadas] = useState({}) // { mesa_id: numero_pedido }
  const revisarMesas = () => api.mesasOcupadas().then(r => {
    const m = {}; (r.data || []).forEach(x => { m[x.mesa_id] = x.numero_pedido }); setOcupadas(m)
  }).catch(() => {})
  useEffect(() => { revisarMesas(); const id = setInterval(revisarMesas, 15000); return () => clearInterval(id) }, [])
  // Si la mesa elegida se ocupa, se pasa a la primera libre.
  useEffect(() => {
    if (tipo === 'mesa' && mesaId && ocupadas[mesaId]) {
      const libre = mesas.find(m => !ocupadas[m.id]); setMesaId(libre ? libre.id : '')
    }
  }, [ocupadas, mesas])
  const revisarCaja = () => api.estadoCaja().then(r => setCajaAbierta(!!r.data?.abierta)).catch(() => {})
  useEffect(() => { revisarCaja(); const id = setInterval(revisarCaja, 20000); return () => clearInterval(id) }, [])

  const recargarProductos = () => api.getProductos({ activo: 1, visible_formulario: 1 }).then(r => setProductos(r.data || [])).catch(() => {})

  // Al buscar se mira TODO el menú (no solo la categoría activa); sin texto, se filtra por categoría.
  const productosFiltrados = useMemo(() => {
    if (busqueda.trim()) return filtrarProductos(productos, busqueda)
    return catActiva !== 'todos' ? productos.filter(p => p.categoria_id == catActiva) : productos
  }, [productos, catActiva, busqueda])

  const total = carrito.reduce((s, it) => s + it.precio_venta * it.cantidad, 0)

  // Productos con inventario: no se puede pedir más de lo que hay.
  const enCarrito = id => carrito.find(x => x.id === id)?.cantidad || 0
  const agotado = p => !!p.controla_stock && p.stock <= 0
  function agregar(prod) {
    if (agotado(prod)) return toast(`"${prod.nombre}" está agotado`, 'error')
    if (prod.controla_stock && enCarrito(prod.id) >= prod.stock) return toast(`Solo quedan ${prod.stock} de "${prod.nombre}"`, 'error')
    setCarrito(prev => {
      const ex = prev.find(x => x.id === prod.id)
      if (ex) return prev.map(x => x.id === prod.id ? { ...x, cantidad: x.cantidad + 1 } : x)
      return [...prev, { ...prod, cantidad: 1 }]
    })
    toast(`✓ ${prod.nombre}`)
  }

  function cambiarQty(id, delta) {
    const prod = productos.find(x => x.id === id)
    if (delta > 0 && prod?.controla_stock && enCarrito(id) >= prod.stock) return toast(`Solo quedan ${prod.stock} de "${prod.nombre}"`, 'error')
    setCarrito(prev => {
      const updated = prev.map(x => x.id === id ? { ...x, cantidad: x.cantidad + delta } : x)
      return updated.filter(x => x.cantidad > 0)
    })
  }

  function quitar(id) { setCarrito(prev => prev.filter(x => x.id !== id)) }

  async function enviarPedido() {
    if (cajaAbierta === false) return toast('La caja está cerrada. Pide al administrador que la abra para tomar pedidos.', 'error')
    if (!cliente.trim()) return toast('Ingresa el nombre del cliente', 'error')
    if (!carrito.length) return toast('Agrega al menos un producto', 'error')
    if (tipo === 'mesa' && !mesaId) return toast('Selecciona una mesa', 'error')
    if (tipo === 'mesa' && ocupadas[mesaId]) return toast('Esa mesa ya tiene un pedido activo. Elige otra mesa.', 'error')
    setEnviando(true)
    try {
      const res = await api.createPedido({
        nombre_cliente: cliente.trim(),
        tipo_pedido: tipo,
        mesa_id: tipo === 'mesa' ? Number(mesaId) : null,
        vendedor_id: vendedorId ? Number(vendedorId) : null,
        telefono: tipo === 'domicilio' ? telefono : null,
        direccion: tipo === 'domicilio' ? direccion : null,
        observaciones: obs || null,
        items: carrito.map(it => ({
          producto_id: it.id,
          nombre_producto: it.nombre,
          cantidad: it.cantidad,
          precio_unitario: it.precio_venta,
          precio_costo: it.precio_costo || 0,
        })),
      })
      toast(`Pedido #${res.data.numero_pedido} enviado — Total: ${fmt(res.data.total)}`, 'success', 4000)
      if (embebido) { try { window.parent.postMessage({ tipo: 'pedido-creado', numero: res.data.numero_pedido }, window.location.origin) } catch {} }
      setCarrito([])
      setCliente(DEFAULT_CLIENTE)
      revisarMesas()
      setMesaId((mesas.find(m => m.id != mesaId && !ocupadas[m.id]) || {}).id || '')
      setVendedorId('')
      setTelefono('')
      setDireccion('')
      setObs('')
      recargarProductos()
    } catch (err) {
      toast(err.message || 'Error al enviar pedido', 'error')
      recargarProductos() // el stock pudo cambiar mientras se armaba el pedido
      revisarCaja(); revisarMesas()
    } finally {
      setEnviando(false)
    }
  }

  if (loading) return <div className="loading-page"><div className="spinner" /></div>

  const embebido = new URLSearchParams(window.location.search).get('embed') === '1' // dentro del pop-up del panel admin
  const encabezado = embebido ? null : (
      <header className="pedido-header">
        <div className="pedido-logo">
          <div className="pedido-logo-img">
            {config.logo_url ? <img src={config.logo_url} alt="logo" /> : '🍗'}
          </div>
          <div>
            <h1>{config.nombre_negocio || 'MiRestaurante'}</h1>
            <p style={{ fontSize: 10, color: 'var(--text3)' }}>{sloganLimpio(config.slogan) || 'Toma de pedidos'}</p>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <a className="btn btn-ghost btn-sm" href={`/admin${getTenant() ? `?tenant=${encodeURIComponent(getTenant())}` : ''}`}
            style={{ fontSize: 12, padding: '5px 10px', textDecoration: 'none', whiteSpace: 'nowrap' }}>{getToken() ? '← Volver al panel' : '⚙️ Panel admin'}</a>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, color: 'var(--text2)' }}>
            <div className="online-dot" />
            ONLINE
          </div>
        </div>
      </header>
  )

  const vendedorNombre = (vendedores.find(v => v.id == vendedorId) || {}).nombre || ''
  const pestañas = (
    <div role="tablist" style={{ display: 'flex', gap: 6, marginBottom: 16, background: 'var(--bg3)', padding: 4, borderRadius: 12 }}>
      {[['nuevo', '➕ Nuevo pedido'], ['mis', '✏️ Mis pedidos']].map(([k, t]) => (
        <button key={k} type="button" role="tab" aria-selected={vista === k} onClick={() => setVista(k)}
          style={{ flex: 1, padding: '10px 8px', border: 'none', borderRadius: 9, fontWeight: 700, fontSize: 14, cursor: 'pointer',
                   background: vista === k ? 'var(--bg2, #fff)' : 'transparent', color: vista === k ? 'var(--primary)' : 'var(--text3)', boxShadow: vista === k ? '0 1px 4px rgba(0,0,0,.12)' : 'none' }}>{t}</button>
      ))}
    </div>
  )

  // Link público deshabilitado por el restaurante: sin sesión iniciada solo se muestra un aviso.
  if (linkDeshabilitado(config) && !getToken()) return (
    <div className="pedido-page">
      {encabezado}
      <div className="pedido-main" style={{ textAlign: 'center', paddingTop: 48 }}>
        <div style={{ fontSize: 44, marginBottom: 12 }}>🚫</div>
        <h2 style={{ fontSize: 20, fontWeight: 800, marginBottom: 8 }}>Toma de pedidos por link deshabilitada</h2>
        <p style={{ color: 'var(--text3)', marginBottom: 20 }}>Este restaurante toma los pedidos directamente desde el panel administrativo. Ingresa al panel admin para continuar.</p>
        <a className="btn btn-primary" href={`/admin${getTenant() ? `?tenant=${encodeURIComponent(getTenant())}` : ''}`} style={{ textDecoration: 'none' }}>⚙️ Ir al panel admin</a>
      </div>
    </div>
  )

  if (vista === 'mis') return (
    <div className="pedido-page">
      <ToastContainer />
      {encabezado}
      <div className="pedido-main">
        {pestañas}
        <div className="form-group" style={{ marginBottom: 14 }}>
          <label>Responsable</label>
          <select className="select" value={vendedorId} onChange={e => setVendedorId(e.target.value)}>
            <option value="">Todos los pedidos</option>
            {vendedores.map(v => <option key={v.id} value={v.id}>{v.nombre}</option>)}
          </select>
        </div>
        <MisPedidos key={vendedorNombre} vendedorNombre={vendedorNombre} productos={productos} toast={toast} />
      </div>
    </div>
  )

  return (
    <div className="pedido-page">
      <ToastContainer />

      {encabezado}

      <div className="pedido-main">
        <div className="pedido-intro">
        {pestañas}
        <h2 style={{ fontSize: 20, fontWeight: 800, marginBottom: 4 }}>Tomar pedido</h2>
        <p style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 18 }}>Registra los datos y selecciona los productos.</p>
        <p style={{ fontSize: 12, marginTop: -10, marginBottom: 16 }}>Restaurante: <b>{config.nombre_negocio || getTenant()}</b> <span style={{ color: 'var(--text3)' }}>({getTenant()})</span></p>

        {cajaAbierta === false && (
          <div role="alert" style={{ background: 'var(--rd-dim, #fee2e2)', border: '1px solid var(--rd, #ef4444)', color: 'var(--rd, #b91c1c)', borderRadius: 10, padding: '10px 14px', marginBottom: 14, fontSize: 13, fontWeight: 600 }}>
            🔒 La caja está cerrada. No se pueden tomar pedidos hasta que el administrador abra la caja.
          </div>
        )}
        </div>

        {/* DATOS */}
        <div className="card pedido-datos" style={{ marginBottom: 16 }}>
          <div className="card-header"><h3>Datos del pedido</h3></div>
          <div className="card-body">
            <div className="form-group">
              <label className="label">Nombre del cliente</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input className="input" placeholder="Ej. Carlos Pérez" value={cliente} onChange={e => setCliente(e.target.value)} />
                <button 
                  className="btn btn-ghost btn-icon" 
                  title="Limpiar"
                  onClick={() => setCliente('')}
                  style={{ background: 'var(--bg3)', border: '1px solid var(--border)', flexShrink: 0 }}
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="form-group">
              <label className="label">Mesero / Vendedor</label>
              <select className="select" value={vendedorId} onChange={e => setVendedorId(e.target.value)}>
                <option value="">Seleccionar responsable (Opcional)</option>
                {vendedores.map(v => <option key={v.id} value={v.id}>{v.nombre} ({v.rol})</option>)}
              </select>
            </div>

            <div className="form-group">
              <label className="label">Tipo de pedido</label>
              <div className="tipo-group">
                {[
                  { key: 'mesa', icon: '🪑', label: 'Mesa' },
                  { key: 'domicilio', icon: '🛵', label: 'Domicilio' },
                  { key: 'venta_interna', icon: '🏠', label: 'Interna' },
                ].map(t => (
                  <button key={t.key} className={`tipo-btn ${tipo === t.key ? 'active' : ''}`} onClick={() => setTipo(t.key)}>
                    <span className="tipo-icon">{t.icon}</span>
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {tipo === 'mesa' && (
              <div className="form-group">
                <label className="label">Mesa</label>
                <select className="select" value={mesaId} onChange={e => setMesaId(e.target.value)}>
                  <option value="">Seleccionar mesa</option>
                  {mesas.map(m => <option key={m.id} value={m.id} disabled={!!ocupadas[m.id]}>{m.nombre}{ocupadas[m.id] ? ` — ocupada (pedido #${ocupadas[m.id]})` : ''}</option>)}
                </select>
              </div>
            )}

            {tipo === 'domicilio' && (
              <>
                <div className="form-group">
                  <label className="label">Teléfono</label>
                  <input className="input" type="tel" placeholder="300 000 0000" value={telefono} onChange={e => setTelefono(e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="label">Dirección / Referencia</label>
                  <input className="input" placeholder="Solo para domicilio" value={direccion} onChange={e => setDireccion(e.target.value)} />
                </div>
              </>
            )}
          </div>
        </div>

        {/* MENÚ */}
        <div className="card pedido-menu" style={{ marginBottom: 16 }}>
          <div className="card-header"><h3>Menú</h3></div>
          <div className="card-body">
            <div className="form-group">
              <div style={{ position: 'relative', marginBottom: 12 }}>
                <input className="input" type="search" placeholder="🔍  Buscar producto..." value={busqueda} onChange={e => setBusqueda(e.target.value)} style={{ paddingRight: 36 }} autoComplete="off" />
                {busqueda && <button type="button" aria-label="Borrar búsqueda" onClick={() => setBusqueda('')} style={{ position: 'absolute', right: 6, top: '50%', transform: 'translateY(-50%)', border: 'none', background: 'none', fontSize: 18, cursor: 'pointer', color: 'var(--text3)', padding: '4px 8px' }}>×</button>}
              </div>
            </div>

            <div className="cats-scroll">
              <button className={`cat-btn ${catActiva === 'todos' ? 'active' : ''}`} onClick={() => { setBusqueda(''); setCatActiva('todos') }}>Todos</button>
              {categorias.map(c => (
                <button key={c.id} className={`cat-btn ${catActiva == c.id ? 'active' : ''}`} onClick={() => { setBusqueda(''); setCatActiva(c.id) }}>
                  {c.icono} {c.nombre}
                </button>
              ))}
            </div>

            {productosFiltrados.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '24px 0', color: 'var(--text3)', fontSize: 13 }}>{busqueda.trim() ? `Sin resultados para "${busqueda.trim()}"` : 'Sin productos'}</div>
            ) : (
              <div className="productos-grid">
                {productosFiltrados.map(p => (
                  <div key={p.id} className="prod-card" onClick={() => agregar(p)} style={agotado(p) ? { opacity: 0.55 } : undefined}>
                    <div className="prod-card-img">
                      {p.imagen_url ? <img src={p.imagen_url} alt={p.nombre} /> : <span>{p.categoria_icono || '🍽️'}</span>}
                    </div>
                    <div className="prod-card-body">
                      <div className="prod-card-name">{p.nombre}</div>
                      {p.descripcion && <div className="prod-card-desc">{p.descripcion}</div>}
                      {!!p.controla_stock && p.stock > 0 && p.stock <= p.stock_minimo && <div style={{ fontSize: 11, color: 'var(--rd)', fontWeight: 600 }}>Quedan {p.stock}</div>}
                      <div className="prod-card-footer">
                        <div className="prod-card-price">{fmt(p.precio_venta)}</div>
                        {agotado(p)
                          ? <span className="badge badge-red">Agotado</span>
                          : <button className="btn-add-prod" onClick={e => { e.stopPropagation(); agregar(p) }}>+</button>}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* CARRITO */}
        <div className="card pedido-carrito" style={{ marginBottom: 16 }}>
          <div className="card-header">
            <div>
              <h3>Pedido actual</h3>
              <p>{carrito.reduce((s, x) => s + x.cantidad, 0)} productos</p>
            </div>
            {carrito.length > 0 && (
              <button className="btn btn-danger btn-sm" onClick={() => { if (confirm('¿Vaciar el pedido?')) setCarrito([]) }}>Vaciar</button>
            )}
          </div>
          <div className="card-body">
            {carrito.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '20px 0', color: 'var(--text3)', fontSize: 13 }}>Agrega productos del menú</div>
            ) : (
              <div className="carrito-lista">{carrito.map(it => (
                <div key={it.id} className="carrito-item">
                  <div className="carrito-ctrl">
                    <button onClick={() => cambiarQty(it.id, -1)}>−</button>
                    <span className="qty">{it.cantidad}</span>
                    <button onClick={() => cambiarQty(it.id, 1)}>+</button>
                  </div>
                  <span className="carrito-name">{it.nombre}</span>
                  <span className="carrito-price">{fmt(it.precio_venta * it.cantidad)}</span>
                  <button className="carrito-remove" onClick={() => quitar(it.id)}>×</button>
                </div>
              ))}</div>
            )}

            <div className="form-group" style={{ marginTop: 14 }}>
              <label className="label">Observaciones</label>
              <textarea className="textarea" placeholder="Ej. Sin cebolla, salsa aparte..." value={obs} onChange={e => setObs(e.target.value)} style={{ minHeight: 56 }} />
            </div>

            {carrito.length > 0 && (
              <div className="total-bar">
                <div>
                  <div className="total-bar-label">TOTAL</div>
                  <div className="total-bar-count">{carrito.reduce((s, x) => s + x.cantidad, 0)} productos</div>
                </div>
                <div className="total-bar-amount">{fmt(total)}</div>
              </div>
            )}

            <button className="enviar-inline" onClick={enviarPedido} disabled={enviando || !carrito.length || cajaAbierta === false}>
              {enviando ? 'Enviando...' : cajaAbierta === false ? '🔒 CAJA CERRADA' : `✓ ENVIAR PEDIDO ${carrito.length ? `(${fmt(total)})` : ''}`}
            </button>
          </div>
        </div>

        <div style={{ height: 8 }} />
      </div>

      {/* BOTÓN ENVIAR */}
      <div className="btn-enviar-pedido">
        <button onClick={enviarPedido} disabled={enviando || !carrito.length || cajaAbierta === false}>
          {enviando
            ? <><div className="spinner" style={{ width: 18, height: 18, borderWidth: 2 }} /> Enviando...</>
            : cajaAbierta === false ? '🔒 CAJA CERRADA' : `✓ ENVIAR PEDIDO AL POS  ${carrito.length ? `(${fmt(total)})` : ''}`
          }
        </button>
      </div>
    </div>
  )
}
