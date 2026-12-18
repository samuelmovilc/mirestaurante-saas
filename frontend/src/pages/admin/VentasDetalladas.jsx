import React, { useState, useMemo, useEffect } from 'react'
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
  const [turnoSel, setTurnoSel] = useState('')
  const [turnos, setTurnos] = useState([])
  useEffect(() => {
    (async () => {
      try {
        const [h, a] = await Promise.all([api.getHistoricoCajas().catch(() => ({ data: [] })), api.getTurnoAbierto().catch(() => ({ data: null }))])
        const lista = [...(h.data || [])]
        if (a.data && !lista.some(t => t.id === a.data.id)) lista.unshift(a.data)
        setTurnos(lista.sort((x, y) => y.id - x.id))
      } catch {}
    })()
  }, [])
  function elegirTurno(id) {
    setTurnoSel(id)
    const t = turnos.find(x => String(x.id) === String(id))
    if (t) { setDesde(fechaLocal(new Date(t.fecha_apertura))); setHasta(fechaLocal(new Date(t.fecha_cierre || Date.now()))) }
  }
  const [lineas, setLineas] = useState(null)
  const [progreso, setProgreso] = useState(null)
  const [nPedidos, setNPedidos] = useState(0)

  async function consultar() {
    if (!desde || !hasta || desde > hasta) return toast('Revisa el rango de fechas', 'error')
    const dias = Math.round((new Date(hasta) - new Date(desde)) / 86400000) + 1
    if (dias > 62) return toast('El rango máximo es de 62 días', 'error')
    try {
      setProgreso('Buscando ventas…'); setLineas(null)
      const pr = await api.getProductos().catch(() => ({ data: [] }))
      const cat = Object.fromEntries((pr.data || []).map(p => [p.id, p.categoria_nombre || '']))
      const turno = turnos.find(x => String(x.id) === String(turnoSel))
      const ini = turno ? new Date(turno.fecha_apertura).getTime() : -Infinity
      const fin = turno ? (turno.fecha_cierre ? new Date(turno.fecha_cierre).getTime() : Infinity) : Infinity
      // Una venta pertenece a un turno si se hizo entre su apertura y su cierre
      const rv = await api.getVentas({ fecha_inicio: sumarDias(desde, -1), fecha_fin: sumarDias(hasta, 1) })
      const ventas = (rv.data || []).filter(v => {
        const t = new Date(v.created_at)
        const f = fechaLocal(t)
        return v.estado !== 'anulada' && f >= desde && f <= hasta && t.getTime() >= ini && t.getTime() <= fin
      })
      setNPedidos(ventas.length)
      const out = []
      let hecho = 0
      const cola = [...ventas]
      const worker = async () => {
        while (cola.length) {
          const v = cola.shift()
          const f = new Date(v.created_at)
          let det = [], cliente = v.cliente_nombre || ''
          if (v.pedido_id) { try { const pr = (await api.getPedido(v.pedido_id)).data || {}; det = pr.detalle || []; cliente = cliente || pr.nombre_cliente || pr.cliente_nombre || '' } catch {} }
          if (!det.length) det = [{ nombre_producto: '(sin detalle)', cantidad: 1, subtotal: v.total, precio_unitario: v.total }]
          for (const it of det) {
            out.push({
              fecha: fechaLocal(f), hora: f.toLocaleTimeString('es-CO'), factura: v.folio || v.id, cliente, vid: v.id, turno: turnoDe(f),
              producto: it.nombre_producto, categoria: cat[it.producto_id] || 'Sin categoría',
              cantidad: Number(it.cantidad) || 0, precio: Number(it.precio_unitario) || 0,
              subtotal: Number(it.subtotal) || (Number(it.cantidad) || 0) * (Number(it.precio_unitario) || 0),
            })
          }
          setProgreso(`Leyendo ventas ${++hecho}/${ventas.length}…`)
        }
      }
      function turnoDe(d) {
        const t = turnos.find(x => d.getTime() >= new Date(x.fecha_apertura).getTime() && d.getTime() <= (x.fecha_cierre ? new Date(x.fecha_cierre).getTime() : Infinity))
        return t ? t.id : ''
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
    // Agrupado por servicio (factura): todas las líneas de una factura juntas, con una fila en blanco entre facturas
    const grupos = new Map()
    for (const l of filtradas) { const g = grupos.get(l.vid) || []; g.push(l); grupos.set(l.vid, g) }
    const filas = []
    for (const g of grupos.values()) {
      for (const l of g) filas.push([l.fecha, l.factura, l.cliente, l.producto, l.cantidad, l.subtotal])
      filas.push([])
    }
    const rd = XLSX.utils.aoa_to_sheet([['Fecha', 'N° Factura', 'Cliente', 'Producto', 'Cantidad', 'Total'], ...filas])
    rd['!cols'] = [{ wch: 12 }, { wch: 14 }, { wch: 24 }, { wch: 38 }, { wch: 10 }, { wch: 14 }]
    XLSX.utils.book_append_sheet(wb, rd, 'Detalle')
    wb.SheetNames.unshift(wb.SheetNames.pop())
    XLSX.writeFile(wb, `Ventas_detalladas${turnoSel ? '_turno_' + turnoSel : ''}_${desde}_a_${hasta}${categoria ? '_' + categoria.replace(/\W+/g, '_') : ''}.xlsx`)
  }

  return (
    <div className="card" style={{ padding: 24 }}>
      <ToastContainer />
      <h3 style={{ marginTop: 0 }}>Ventas detalladas</h3>
      <p style={{ color: 'var(--text3)', marginTop: 0 }}>Cuántas unidades se vendió de cada producto en el rango que elijas (solo pedidos liquidados). Por defecto: ayer.</p>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 16 }}>
        <div className="form-group" style={{ margin: 0 }}><label className="label">Desde</label><input className="input" type="date" value={desde} onChange={e => setDesde(e.target.value)} /></div>
        <div className="form-group" style={{ margin: 0 }}><label className="label">Hasta</label><input className="input" type="date" value={hasta} onChange={e => setHasta(e.target.value)} /></div>
        <div className="form-group" style={{ margin: 0 }}><label className="label">Turno</label>
          <select className="select" value={turnoSel} onChange={e => elegirTurno(e.target.value)}>
            <option value="">Todos los turnos</option>
            {turnos.map(t => <option key={t.id} value={t.id}>Turno #{t.id} — {new Date(t.fecha_apertura).toLocaleDateString('es-CO')}{t.fecha_cierre ? '' : ' (abierto)'}</option>)}
          </select></div>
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
          <p style={{ color: 'var(--text3)', fontSize: 13 }}>{nPedidos} ventas · {totU} unidades · {fmt(totV)}</p>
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
