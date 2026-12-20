import { Outlet, NavLink, useNavigate } from 'react-router-dom'
import { linkDeshabilitado } from '../../lib/linkPedidos'
import { useAuth } from '../../context/AuthContext'
import { useEffect, useState } from 'react'
import { api } from '../../lib/api'
import { getTenant } from '../../lib/session'

const NAV = [
  { to: '/admin',          label: 'Pedidos',          end: true,  icon: <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" width="16" height="16"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"/></svg> },
  { to: '/admin/caja',     label: 'Caja',                         icon: <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" width="16" height="16"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z"/></svg> },
  { to: '/admin/productos',label: 'Productos',                    icon: <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" width="16" height="16"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"/></svg> },
  // { to: '/admin/cartera',  label: 'Cartera',                      icon: <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" width="16" height="16"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z"/></svg> },
  { to: '/admin/costeo',   label: 'Costeo de recetas', short: 'Costeo',  icon: <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" width="16" height="16"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 7h6m0 10v-3m-3 3h.01M9 17h.01M9 14h.01M12 14h.01M15 11h.01M12 11h.01M9 11h.01M7 21h10a2 2 0 002-2V5a2 2 0 00-2-2H7a2 2 0 00-2 2v14a2 2 0 002 2z"/></svg> },
  { to: '/admin/config',   label: 'Configuración',                icon: <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" width="16" height="16"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"/><circle cx="12" cy="12" r="3"/></svg> },
]

export default function AdminLayout() {
  // Formulario público de pedidos de ESTE restaurante, para abrirlo en otra pestaña
  const slug = getTenant() // el restaurante de ESTA pestaña
  const urlFormulario = slug ? `/?tenant=${encodeURIComponent(slug)}` : '/'
  const { usuario, logout } = useAuth()
  const navigate = useNavigate()
  const [logoUrl, setLogoUrl] = useState(null)
  const [nombre, setNombre]   = useState('MiRestaurante')
  const [popup, setPopup]     = useState(false)  // formulario de pedidos como pop-up (restaurantes sin link público)
  const [refrescar, setRefrescar] = useState(0)
  const [linkOff, setLinkOff]  = useState(false) // restaurante que toma pedidos solo desde el panel

  useEffect(() => {
    api.getConfig().then(r => {
      if (r.data?.logo_url) setLogoUrl(r.data.logo_url)
      if (r.data?.nombre_negocio) setNombre(r.data.nombre_negocio)
      setLinkOff(linkDeshabilitado(r.data))
    }).catch(() => {})
  }, [])

  useEffect(() => {
    function alMensaje(e) {
      if (e.origin !== window.location.origin || e.data?.tipo !== 'pedido-creado') return
      setTimeout(() => { setPopup(false); setRefrescar(n => n + 1) }, 900)
    }
    window.addEventListener('message', alMensaje)
    return () => window.removeEventListener('message', alMensaje)
  }, [])

  function handleLogout() {
    logout()
    navigate('/login')
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
      <header className="topbar">
        <div className="topbar-brand">
          <div className="topbar-logo">
            {logoUrl ? <img src={logoUrl} alt="logo" /> : '🍗'}
          </div>
          <div className="topbar-brand-text">
            <h1 title={nombre}>{nombre}</h1>
            <p>Panel admin</p>
          </div>
        </div>

        <nav className="topbar-nav">
          {NAV.map(item => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
            >
              {item.icon}
              <span className="nav-full">{item.label}</span>
              <span className="nav-short">{item.short || item.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="topbar-user">
          <button className="btn btn-ghost btn-sm topbar-refresh" onClick={() => window.location.reload()} style={{ marginRight: 16 }}>
            <span>↻<span className="hide-sm"> Actualizar Data</span></span>
          </button>
          
          <a href={urlFormulario} {...(linkOff ? { onClick: (e) => { e.preventDefault(); setPopup(true) } } : { target: '_blank', rel: 'noopener noreferrer' })} className="btn btn-primary btn-sm" style={{ textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 6 }}>
            <span>+ <span className="hide-sm">Tomar&nbsp;</span>Pedido</span>
          </a>
          {usuario && (
            <>
              <div className="hide-sm" style={{ width: 1, height: 20, background: 'var(--border)', margin: '0 8px' }} />
              <div className="topbar-user-name hide-sm">Administrador</div>
              <button className="btn btn-ghost btn-sm" onClick={handleLogout}>
                Salir
              </button>
            </>
          )}
        </div>
      </header>

      <main className="main-content">
        <div key={refrescar}><Outlet /></div>
      </main>
      {popup && (
        <div onClick={() => setPopup(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div onClick={e => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', background: 'var(--bg2, #fff)', width: 'min(560px, 100vw)', height: 'min(94vh, 100dvh)', borderRadius: 14, overflow: 'hidden', boxShadow: '0 10px 40px rgba(0,0,0,.35)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', borderBottom: '1px solid var(--border)' }}>
              <strong>Tomar pedido</strong>
              <button onClick={() => setPopup(false)} aria-label="Cerrar" className="btn btn-ghost btn-sm">✕ Cerrar</button>
            </div>
            <iframe title="Tomar pedido" src={`${urlFormulario}${urlFormulario.includes('?') ? '&' : '?'}embed=1`} style={{ flex: 1, width: '100%', border: 0 }} />
          </div>
        </div>
      )}
    </div>
  )
}

