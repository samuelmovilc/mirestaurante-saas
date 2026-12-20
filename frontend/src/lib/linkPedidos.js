// Interruptor "permitir pedidos por link público". Se guarda oculto al final del eslogan
// (campo que ya persiste en el servidor), y también en la columna pedidos_publicos cuando el servidor la tiene.
const MARCA = '\u200b[[sin-link]]'

export function linkDeshabilitado(cfg) {
  return String(cfg?.slogan || '').includes(MARCA) || (cfg && cfg.pedidos_publicos !== undefined && cfg.pedidos_publicos !== null && Number(cfg.pedidos_publicos) === 0)
}
export function sloganLimpio(slogan) { return String(slogan || '').replace(MARCA, '') }
export function sloganGuardable(slogan, permitido) {
  const s = sloganLimpio(slogan).trim()
  return permitido ? s : s + MARCA
}
