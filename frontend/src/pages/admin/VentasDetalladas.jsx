import React, { useState, useMemo } from 'react'
import * as XLSX from 'xlsx'
import { api, fmt, fechaLocal, sumarDias } from '../../lib/api'
import { useToast } from '../../hooks/useToast'

// Ventas detalladas: producto por producto, por rango de fechas (solo pedidos liquidados).
// Funciona 100% con los endpoints existentes.
export default function VentasDetalladas() {
  const { toast, ToastContainer } = useToast()
  const ayer = sumarDias(fechaLocal(new Date()), -1)
  const [desde, setDesde] = useState(ayer)
  const [hasta, setHasta] = useState(ayer)
  const [categoria, setCategoria] = useState('')
  const [lineas, setLineas] = useState(null)
  const [progreso, setProgreso] = useState(null)
  const [nPedidos, setNPedidos] = useState(0)

  async function consultar() {
    if (!desde || !hasta || desde > hasta) return toast('Revisa el rango de fechas', 'error')
    const dias = Math.round((new Date(hasta) - new Date(desde)) / 86400000) + 1
    if (dias > 62) return toast('El rango máximo es de 62 días', 'error')
    try {
      setProgreso('Buscando pedidos…'); setLineas(null)
      const pr = await api.getProductos().catch(() => ({ data: [] }))
      const cat = Object.fromEntries((pr.data || []).map(p => [p.id, p.categoria_nombre || '']))
      const porId = new Map()
      // Se consulta un día extra al final porque el servidor puede guardar la hora en UTC
      for (let d = desde; d <= sumarDias(hasta, 1); d = sumarDias(d, 1)) {
        const r = await api.getPedidos({ fecha: d })
        for (const p of r.data || []) porId.set(p.id, p)
      }
      const peds = [...porId.values()].filter(p => {
        const f = fechaLocal(new Date(p.created_at))
        return p.estado === 'entregado' && f >= desde && f <= hasta
      })
      setNPedidos(peds.length)
      const out = []
      let hecho = 0
      const cola = [...peds]
      const worker = async () => {
        while (cola.length) {
          const p = cola.shift()
          const r = await api.getPedido(p.id)
          const f = new Date(p.created_at)
          for (const it of r.data?.detalle || []) {
            out.push({
              fecha: fechaLocal(f), hora: f.toLocaleTimeString('es-CO'), pedido: p.numero_pedido || p.numero,
              cliente: p.nombre_cliente || p.cliente_nombre || '', mesa: p.mesa_nombre || '', tipo: p.tipo_pedido || p.tipo || '',
              vendedor: p.vendedor_nombre || '', producto: it.nombre_producto, categoria: cat[it.producto_id] || 'Sin categoría',
              cantidad: Number(it.cantidad) || 0, precio: Number(it.precio_unitario) || 0,
              subtotal: Number(it.subtotal) || (Number(it.cantidad) || 0) * (Number(it.precio_unitario) || 0),
            })
          }
          setProgreso(`Leyendo pedidos ${++hecho}/${peds.length}…`)
        }
      }
      await Promise.all([worker(), worker(), worker(), worker(), worker(), worker()])
      out.sort((a, b) => (a.fecha + a.hora).localeCompare(b.fecha + b.hora))
      setLineas(out)
    } catch (e) { toast(e.message, 'error') }
    setProgreso(null)
  }

  const categorias = useMemo(() => [...new Set((lineas || []).map(l => l.categoria))].sort(), [lineas])
  const filtradas = useMemo(() => (lineas || []).filter(l => !categoria || l.categoria === categoria), [lineas, categoria])
  const resumen = useMemo(() => {
    const m = new Map()
    for (const l of filtradas) {
      const k = l.producto
      const r = m.get(k) || { producto: k, categoria: l.categoria, unidades: 0, total: 0 }
      r.unidades += l.cantidad; r.total += l.subtotal; m.set(k, r)
    }
    return [...m.values()].sort((a, b) => b.unidades - a.unidades)
  }, [filtradas])
  const totU = resumen.reduce((s, r) => s + r.unidades, 0)
  const totV = resumen.reduce((s, r) => s + r.total, 0)

  function exportar() {
    if (!filtradas.length) return toast('No hay ventas para exportar', 'error')
    const wb = XLSX.utils.book_new()
    const rp = XLSX.utils.aoa_to_sheet([['Producto', 'Categoría', 'Unidades vendidas', 'Total vendido'],
      ...resumen.map(r => [r.producto, r.categoria, r.unidades, r.total]), ['TOTAL', '', totU, totV]])
    rp['!cols'] = [{ wch: 38 }, { wch: 22 }, { wch: 18 }, { wch: 16 }]
    XLSX.utils.book_append_sheet(wb, rp, 'Por producto')
    const cm = new Map()
    for (const l of filtradas) { const r = cm.get(l.categoria) || [0, 0]; r[0] += l.cantidad; r[1] += l.subtotal; cm.set(l.categoria, r) }
    const rc = XLSX.utils.aoa_to_sheet([['Categoría', 'Unidades vendidas', 'Total vendido'],
      ...[...cm.entries()].sort((a, b) => b[1][0] - a[1][0]).map(([k, v]) => [k, v[0], v[1]])])
    rc['!cols'] = [{ wch: 28 }, { wch: 18 }, { wch: 16 }]
    XLSX.utils.book_append_sheet(wb, rc, 'Por categoría')
    const rd = XLSX.utils.aoa_to_sheet([['Fecha', 'Hora', 'Pedido', 'Cliente', 'Mesa', 'Tipo', 'Vendedor', 'Producto', 'Categoría', 'Cantidad', 'Precio unitario', 'Subtotal'],
      ...filtradas.map(l => [l.fecha, l.hora, l.pedido, l.cliente, l.mesa, l.tipo, l.vendedor, l.producto, l.categoria, l.cantidad, l.precio, l.subtotal])])
    rd['!cols'] = [{ wch: 12 }, { wch: 12 }, { wch: 8 }, { wch: 22 }, { wch: 12 }, { wch: 12 }, { wch: 16 }, { wch: 34 }, { wch: 20 }, { wch: 9 }, { wch: 14 }, { wch: 12 }]
    XLSX.utils.book_append_sheet(wb, rd, 'Detalle')
    XLSX.writeFile(wb, `Ventas_detalladas_${desde}_a_${hasta}${categoria ? '_' + categoria.replace(/\W+/g, '_') : ''}.xlsx`)
  }

  return (
    <div className="card" style={{ padding: 24 }}>
      <ToastContainer />
      <h3 style={{ marginTop: 0 }}>Ventas detalladas</h3>
      <p style={{ color: 'var(--text3)', marginTop: 0 }}>Cuántas unidades se vendió de cada producto en el rango que elijas (solo pedidos liquidados). Por defecto: ayer.</p>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 16 }}>
        <div className="form-group" style={{ margin: 0 }}><label className="label">Desde</label><input className="input" type="date" value={desde} onChange={e => setDesde(e.target.value)} /></div>
        <div className="form-group" style={{ margin: 0 }}><label className="label">Hasta</label><input className="input" type="date" value={hasta} onChange={e => setHasta(e.target.value)} /></div>
        <button className="btn btn-primary" disabled={!!progreso} onClick={consultar}>{progreso || 'Consultar'}</button>
        {lineas && <>
          <div className="form-group" style={{ margin: 0 }}><label className="label">Categoría</label>
            <select className="select" value={categoria} onChange={e => setCategoria(e.target.value)}>
              <option value="">Todas</option>{categorias.map(c => <option key={c} value={c}>{c}</option>)}
            </select></div>
          <button className="btn btn-ghost" onClick={exportar}>📥 Exportar ventas detalladas (Excel)</button>
        </>}
      </div>
      {lineas && (
        <>
          <p style={{ color: 'var(--text3)', fontSize: 13 }}>{nPedidos} pedidos liquidados · {totU} unidades · {fmt(totV)}</p>
          {!resumen.length ? <p>No hay ventas en ese rango.</p> : (
            <div style={{ overflowX: 'auto' }}>
              <table>
                <thead><tr><th>Producto</th><th>Categoría</th><th style={{ textAlign: 'right' }}>Unidades</th><th style={{ textAlign: 'right' }}>Total</th></tr></thead>
                <tbody>{resumen.map(r => (
                  <tr key={r.producto}><td>{r.producto}</td><td style={{ color: 'var(--text3)' }}>{r.categoria}</td>
                    <td style={{ textAlign: 'right', fontWeight: 600 }}>{r.unidades}</td><td style={{ textAlign: 'right' }}>{fmt(r.total)}</td></tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  )
}
