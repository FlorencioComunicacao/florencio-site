import { readFileSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
// Ajuda passo a passo: toda tela (equipe, cliente e entrada) tem guia, e todo passo tem título e texto.
const dir = fileURLToPath(new URL('..', import.meta.url));
const { GUIAS, COMUM } = await import(pathToFileURL(dir + '/js/ajuda-textos.js').href);
const app = readFileSync(dir + '/js/app.js', 'utf8');
const routes = app.slice(app.indexOf('const ROUTES'), app.indexOf('const PUBLIC'));
const team = [...routes.matchAll(/team: '([^']+)'/g)].map((m) => m[1]);
const client = [...routes.matchAll(/client: '([^']+)'/g)].map((m) => m[1]);
const pub = ['entrar', 'recuperar-senha', 'redefinir-senha', 'convite', 'configurar'];
const miss = [...team.filter((t) => !GUIAS[t]), ...client.filter((t) => !GUIAS['c:' + t]).map((t) => 'c:' + t), ...pub.filter((t) => !GUIAS[t])];
let bad = 0, n = 0;
for (const [k, g] of Object.entries(GUIAS)) for (const t of [...g.temas, ...(g.comum || []).map((c) => COMUM[c])]) {
  if (!t) { bad++; console.log('comum inexistente em', k); continue; }
  for (const p of t.passos) { n++; if (!Array.isArray(p) || p.length < 2 || !p[0] || !p[1]) { bad++; console.log('passo ruim', k, t.titulo); } }
}
console.log('telas da equipe:', team.length, '| do cliente:', client.length, '| de entrada:', pub.length);
console.log('sem guia:', miss.length ? miss.join(', ') : 'nenhuma');
// O cliente nunca recebe texto da equipe: cada tela do cliente tem chave própria "c:".
const app2 = readFileSync(dir + '/js/ajuda.js', 'utf8');
if (!/GUIAS\[client \? `c:\$\{target\}` : target\];/.test(app2)) { bad++; console.log('ajuda.js pode mostrar texto da equipe ao cliente'); }
console.log('guias:', Object.keys(GUIAS).length, '| passos:', n);
const fails = miss.length + bad;
console.log(`\nResultado: ${fails ? fails + ' problema(s)' : 'tudo ok'}.`);
process.exit(fails ? 1 : 0);
