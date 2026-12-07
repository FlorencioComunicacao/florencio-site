// Estado compartilhado entre as telas.
import { api } from './api.js';
import { BASE } from './ui.js';

export const state = { user: null, client: null, boot: null };

export async function loadBoot(force = false) {
  if (!state.boot || force) state.boot = await api('/bootstrap');
  return state.boot;
}

export const isAdmin = () => state.user?.role === 'admin';
export const isTeam = () => ['admin', 'equipe'].includes(state.user?.role);

let navigateFn = () => {};
export function setNavigate(fn) { navigateFn = fn; }
export function go(path, opts) { navigateFn(path.startsWith(BASE) ? path : `${BASE}/${path.replace(/^\//, '')}`, opts); }

// Filtros lembrados entre telas (cliente/responsável), por aparelho.
export function remember(key, value) {
  try {
    if (value === undefined) return JSON.parse(localStorage.getItem('fh:' + key) || 'null');
    localStorage.setItem('fh:' + key, JSON.stringify(value));
  } catch { /* modo privado */ }
  return value;
}

export const clientName = (id) => state.boot?.clients.find((c) => c.id === id)?.name || '';
export const profilesOf = (clientId) => (state.boot?.profiles || []).filter((p) => p.client_id === clientId && p.active);
