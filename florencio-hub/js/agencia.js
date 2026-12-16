// Agência dona desta cópia do Hub (nome, contato, cores e símbolo).
// O servidor coloca os dados em window.FH_AGENCIA no index.html; a tela Configurações da agência altera.
const DEFAULTS = { nome: 'Sua agência', curto: 'Agência', genero: 'a', hub: 'Agência Hub', slogan: '', whatsapp: '', email: '', site: '', cor: '#0F3D3E', destaque: '#9CCBC3', simbolo: 'inicial', logo: '', configurada: false };

export const agency = { ...DEFAULTS, ...(window.FH_AGENCIA || {}) };
export function setAgency(a) { Object.assign(agency, a); }

const o = () => agency.genero === 'o';
const nm = (full) => (full ? agency.nome : agency.curto);
// Concordância: "da Florêncio", "à Florêncio", "A Florêncio", "com a Florêncio", "pela Florêncio", "na Florêncio".
export const da = (full) => `${o() ? 'do' : 'da'} ${nm(full)}`;
export const aA = (full) => `${o() ? 'ao' : 'à'} ${nm(full)}`;
export const Art = (full) => `${o() ? 'O' : 'A'} ${nm(full)}`;
export const com = (full) => `com ${o() ? 'o' : 'a'} ${nm(full)}`;
export const pela = (full) => `${o() ? 'pelo' : 'pela'} ${nm(full)}`;
export const na = (full) => `${o() ? 'no' : 'na'} ${nm(full)}`;
export const waLink = (text) => (agency.whatsapp ? `https://wa.me/${agency.whatsapp}${text ? '?text=' + encodeURIComponent(text) : ''}` : '');
export const pageTitle = (t) => (t ? `${t} · ${agency.hub}` : agency.hub);
export const art = (full) => `${o() ? 'o' : 'a'} ${nm(full)}`;
