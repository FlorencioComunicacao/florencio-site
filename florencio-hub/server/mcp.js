// Conector MCP do Florêncio Hub: deixa assistentes de IA (ex.: Muse da Meta) consultarem a agenda,
// os conteúdos e os relatórios, e (se a chave permitir) criarem e concluírem tarefas.
// Endereço: /florencio-hub/mcp  (chave no cabeçalho "Authorization: Bearer ...")
//       ou  /florencio-hub/mcp/<chave>  (para apps que só aceitam um endereço).
// Cada chave age com as permissões da pessoa que a criou; pode ser revogada a qualquer momento.
import { BASE, HttpError, json, body, uid, nowIso, randomToken, sha256, fail, notFound } from './lib.js';
import { isTeam, requireTeam } from './auth.js';
import { dataRoutes } from './data.js';
import { agendaRoutes } from './agenda.js';
import { editRoutes } from './edicao.js';
import { getAgency } from './agencia.js';
import { clientKnowledge, receiveDelivery } from './colaboradores.js';
import { AGENTS } from './colaboradores-def.js';

const PROTOCOL = '2025-06-18';
const SCOPES = { leitura: 'Só consultar', tarefas: 'Consultar, mexer em tarefas, editar vídeos e enviar entregas para aprovação' };
const TOKEN_PREFIX = 'fh_';

// ---------- Rotas de gestão das chaves (na API normal, com login) ----------
export async function tokenRoutes({ request, env, path, method, user, url }) {
  const DB = env.DB;
  if (path === '/tokens' && method === 'GET') {
    requireTeam(user);
    const { results } = await DB.prepare('SELECT id, name, scope, created_at, last_used_at FROM api_tokens WHERE user_id = ? AND revoked_at IS NULL ORDER BY created_at DESC').bind(user.id).all();
    return json({ tokens: results, endpoint: `${url.origin}${BASE}/mcp` });
  }
  if (path === '/tokens' && method === 'POST') {
    requireTeam(user);
    const b = await body(request);
    const name = String(b.name || '').trim().slice(0, 80) || 'Muse (Meta)';
    const scope = SCOPES[b.scope] ? b.scope : 'leitura';
    const n = await DB.prepare('SELECT COUNT(*) AS n FROM api_tokens WHERE user_id = ? AND revoked_at IS NULL').bind(user.id).first();
    if (n.n >= 10) fail(400, 'Limite de 10 chaves ativas. Revogue alguma antes.');
    const token = TOKEN_PREFIX + randomToken(32);
    const id = uid();
    await DB.prepare('INSERT INTO api_tokens (id, user_id, name, token_hash, scope, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(id, user.id, name, await sha256(token), scope, nowIso()).run();
    return json({ id, token, endpoint: `${url.origin}${BASE}/mcp`, url_with_key: `${url.origin}${BASE}/mcp/${token}` });
  }
  let m;
  if ((m = path.match(/^\/tokens\/([\w-]+)$/)) && method === 'DELETE') {
    requireTeam(user);
    const r = await DB.prepare('UPDATE api_tokens SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL').bind(nowIso(), m[1], user.id).run();
    if (!r.meta.changes) notFound();
    return json({ ok: true });
  }
  return null;
}

async function userFromToken(env, token) {
  if (!token || !token.startsWith(TOKEN_PREFIX) || token.length > 120) return null;
  const row = await env.DB.prepare(
    `SELECT t.id AS token_id, t.scope, t.last_used_at AS token_used, u.* FROM api_tokens t JOIN users u ON u.id = t.user_id
     WHERE t.token_hash = ? AND t.revoked_at IS NULL AND u.active = 1 AND u.deleted_at IS NULL`
  ).bind(await sha256(token)).first();
  if (!row || !isTeam(row)) return null;
  const user = { id: row.id, name: row.name, email: row.email, role: row.role, client_id: row.client_id, scope: row.scope, token_id: row.token_id };
  if (user.role === 'equipe') {
    const { results } = await env.DB.prepare('SELECT client_id FROM client_team WHERE user_id = ?').bind(user.id).all();
    user.clientIds = results.map((r) => r.client_id);
  }
  // Marca o uso no máximo uma vez por hora (evita escrita a cada chamada).
  if (!row.token_used || Date.now() - Date.parse(row.token_used) > 3600e3) {
    await env.DB.prepare('UPDATE api_tokens SET last_used_at = ? WHERE id = ?').bind(nowIso(), row.token_id).run();
  }
  return user;
}

// Chama as rotas internas da API com as permissões do usuário da chave.
export async function callApi(env, url, user, method, path, query, payload) {
  query = query || {};
  const q = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== ''));
  const u = new URL(`${url.origin}${BASE}/api${path}${q.toString() ? '?' + q : ''}`);
  const request = new Request(u, { method, headers: { 'content-type': 'application/json' }, body: payload ? JSON.stringify(payload) : undefined });
  const ctx = { request, env, url: u, path, method, user, exec: null };
  for (const routes of [agendaRoutes, editRoutes, dataRoutes]) {
    const res = await routes(ctx);
    if (res) {
      const data = await res.json();
      if (res.status >= 400) throw new HttpError(res.status, data.error || 'Erro.');
      return data;
    }
  }
  throw new HttpError(404, 'Rota não encontrada.');
}

const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const todayBr = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 86400e3).toISOString().slice(0, 10);

async function resolveClient(env, url, user, value) {
  if (!value) return '';
  const { clients } = await callApi(env, url, user, 'GET', '/clients');
  const v = String(value).trim().toLowerCase();
  const hit = clients.find((c) => c.id === value) || clients.find((c) => c.name.toLowerCase() === v)
    || clients.filter((c) => c.name.toLowerCase().includes(v)).sort((a, b) => b.active - a.active)[0];
  if (!hit) fail(404, `Cliente "${value}" não encontrado. Use a ferramenta listar_clientes.`);
  return hit.id;
}

function range(args, days = 7) {
  const from = isDate(args.de) ? args.de : todayBr();
  let to = isDate(args.ate) ? args.ate : addDays(from, days - 1);
  if (to < from) fail(400, 'A data final vem antes da inicial.');
  if ((Date.parse(to) - Date.parse(from)) / 86400e3 > 62) to = addDays(from, 62);
  return { from, to };
}

const STATUS = { ideia: 'Ideia', producao: 'Em produção', revisao: 'Revisão interna', aguardando: 'Aguardando aprovação', ajustes: 'Ajustes solicitados', aprovado: 'Aprovado', programado: 'Programado', publicado: 'Publicado' };
const edit = (e) => ({ id: e.id, titulo: e.title, situacao: e.status_label, cliente: e.client_name || null, conteudo: e.content_title || null, origem_no_icloud: e.source, instrucoes: e.instructions, velocidade: e.speed + 'x', legendas: e.subtitles, arquivo_final: e.result_file || null, relatorio: e.report || null, pedido_por: e.created_by_name, pedido_em: e.created_at });
const post = (c) => ({ id: c.id, titulo: c.title, cliente: c.client_name, formato: c.format, etapa: STATUS[c.status] || c.status, publicacao: c.publish_at || null, responsavel: c.assignee_name || null, pilar: c.pillar || null, funil: c.funnel || null, link: null });
const task = (t) => ({ id: t.id, titulo: t.title, cliente: t.client_name || null, data: t.date, horario: t.time || null, quem_faz: t.shared ? 'agência e cliente' : t.side === 'cliente' ? 'cliente' : 'Florêncio', responsavel: t.assignee_name || null, situacao: t.status, rotina: !!t.routine, concluida_por: t.done_by_name || null });

// ---------- Ferramentas ----------
const TOOLS = [
  {
    name: 'listar_clientes',
    description: 'Lista os clientes da agência que você pode ver, com o número de conteúdos em andamento.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
    run: async (ctx) => {
      const { clients } = await callApi(ctx.env, ctx.url, ctx.user, 'GET', '/clients');
      return clients.map((c) => ({ id: c.id, nome: c.name, ativo: !!c.active, em_andamento: c.open_count }));
    },
  },
  {
    name: 'resumo_de_hoje',
    description: 'O que precisa de atenção hoje: atrasados, o que vence hoje, ajustes pedidos, aguardando aprovação e próximos 7 dias. Pode filtrar por cliente e responsável.',
    inputSchema: { type: 'object', properties: { cliente: { type: 'string', description: 'Nome ou id do cliente (opcional)' }, responsavel: { type: 'string', description: '"eu" para só o que é seu (opcional)' } } },
    annotations: { readOnlyHint: true },
    run: async (ctx, a) => {
      const cliente = await resolveClient(ctx.env, ctx.url, ctx.user, a.cliente);
      const r = await callApi(ctx.env, ctx.url, ctx.user, 'GET', '/today', { cliente, responsavel: a.responsavel === 'eu' ? ctx.user.id : '' });
      const out = {};
      for (const [k, list] of Object.entries(r.buckets || r)) {
        if (!Array.isArray(list)) continue;
        out[k] = list.map((i) => ({ tipo: i.type, titulo: i.title, cliente: i.client_name, motivo: i.reason, data: i.date || null, responsavel: i.assignee_name || null }));
      }
      return out;
    },
  },
  {
    name: 'ver_agenda',
    description: 'Agenda do período: posts com data de publicação e tarefas (da agência e do cliente), dia a dia. Padrão: hoje + 7 dias. Datas no formato AAAA-MM-DD.',
    inputSchema: { type: 'object', properties: { de: { type: 'string' }, ate: { type: 'string' }, cliente: { type: 'string', description: 'Nome ou id do cliente (opcional)' }, responsavel: { type: 'string', description: '"eu" para só o que é seu (opcional)' } } },
    annotations: { readOnlyHint: true },
    run: async (ctx, a) => {
      const { from, to } = range(a);
      const cliente = await resolveClient(ctx.env, ctx.url, ctx.user, a.cliente);
      const responsavel = a.responsavel === 'eu' ? ctx.user.id : '';
      const [c, t] = await Promise.all([
        callApi(ctx.env, ctx.url, ctx.user, 'GET', '/contents', { cliente, responsavel, de: from, ate: to }),
        callApi(ctx.env, ctx.url, ctx.user, 'GET', '/tasks', { cliente, responsavel, de: from, ate: to }),
      ]);
      const days = {};
      for (const p of c.contents) { const d = (p.publish_at || '').slice(0, 10); if (d >= from && d <= to) (days[d] ||= { posts: [], tarefas: [] }).posts.push(post(p)); }
      for (const x of t.tasks) (days[x.date] ||= { posts: [], tarefas: [] }).tarefas.push(task(x));
      return { periodo: { de: from, ate: to }, dias: Object.fromEntries(Object.entries(days).sort(([x], [y]) => x.localeCompare(y))) };
    },
  },
  {
    name: 'listar_conteudos',
    description: 'Lista posts/conteúdos, com filtros opcionais de cliente e etapa (ideia, producao, revisao, aguardando, ajustes, aprovado, programado, publicado).',
    inputSchema: { type: 'object', properties: { cliente: { type: 'string' }, etapa: { type: 'string', enum: Object.keys(STATUS) } } },
    annotations: { readOnlyHint: true },
    run: async (ctx, a) => {
      const cliente = await resolveClient(ctx.env, ctx.url, ctx.user, a.cliente);
      const { contents } = await callApi(ctx.env, ctx.url, ctx.user, 'GET', '/contents', { cliente, status: STATUS[a.etapa] ? a.etapa : '' });
      return contents.slice(-100).map(post);
    },
  },
  {
    name: 'ver_conteudo',
    description: 'Detalhes de um conteúdo: briefing, legenda, prazos, versões enviadas ao cliente e comentários.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    annotations: { readOnlyHint: true },
    run: async (ctx, a) => {
      const d = await callApi(ctx.env, ctx.url, ctx.user, 'GET', `/contents/${encodeURIComponent(a.id)}`);
      const c = d.content;
      return {
        ...post({ ...c, client_name: d.client?.name || c.client_name }), briefing: c.briefing, legenda: c.caption,
        prazo_producao: c.deadlines?.production || c.due_production, prazo_aprovacao: c.deadlines?.approval || c.due_approval, link_publicado: c.published_url || null,
        versoes: (d.versions || []).map((v) => ({ numero: v.number, situacao: v.status, enviada: v.created_at, decidida: v.decided_at })),
        comentarios: (d.comments || []).slice(-30).map((x) => ({ de: x.user_name, tipo: x.kind, texto: x.body, em: x.created_at })),
      };
    },
  },
  {
    name: 'relatorio_cliente',
    description: 'Números de um cliente no período: tarefas feitas e atrasadas (do cliente e da agência), posts por etapa, pilares e funil. Padrão: últimos 30 dias até hoje.',
    inputSchema: { type: 'object', properties: { cliente: { type: 'string' }, de: { type: 'string' }, ate: { type: 'string' } }, required: ['cliente'] },
    annotations: { readOnlyHint: true },
    run: async (ctx, a) => {
      const cliente = await resolveClient(ctx.env, ctx.url, ctx.user, a.cliente);
      const today = todayBr();
      const { from, to } = range({ de: isDate(a.de) ? a.de : addDays(today, -29), ate: isDate(a.ate) ? a.ate : today }, 30);
      const [c, t] = await Promise.all([
        callApi(ctx.env, ctx.url, ctx.user, 'GET', '/contents', { cliente, de: from, ate: to }),
        callApi(ctx.env, ctx.url, ctx.user, 'GET', '/tasks', { cliente, de: from, ate: to }),
      ]);
      const posts = c.contents.filter((p) => (p.publish_at || '').slice(0, 10) >= from && (p.publish_at || '').slice(0, 10) <= to);
      const grp = (list) => ({ total: list.length, feitas: list.filter((x) => x.status === 'feita').length, atrasadas: list.filter((x) => x.status === 'aberta' && x.date < today).map((x) => `${x.date} ${x.title}`) });
      const count = (key) => posts.reduce((o, p) => { const k = p[key] || 'sem marcação'; o[k] = (o[k] || 0) + 1; return o; }, {});
      return {
        periodo: { de: from, ate: to },
        tarefas_cliente: grp(t.tasks.filter((x) => x.side === 'cliente')),
        tarefas_florencio: grp(t.tasks.filter((x) => x.side !== 'cliente')),
        posts: { total: posts.length, por_etapa: posts.reduce((o, p) => { const k = STATUS[p.status] || p.status; o[k] = (o[k] || 0) + 1; return o; }, {}), pilares: count('pillar'), funil: count('funnel') },
      };
    },
  },
  {
    name: 'criar_tarefa',
    description: 'Cria uma tarefa na agenda. "quem_faz" = "florencio" (equipe) ou "cliente" (aparece na agenda do cliente para ele marcar). Precisa de uma chave com permissão de tarefas.',
    inputSchema: {
      type: 'object',
      properties: {
        titulo: { type: 'string' }, data: { type: 'string', description: 'AAAA-MM-DD' }, horario: { type: 'string', description: 'HH:MM (opcional)' },
        cliente: { type: 'string', description: 'Nome ou id do cliente (obrigatório se quem_faz = cliente)' },
        quem_faz: { type: 'string', enum: ['florencio', 'cliente'] }, mostrar_ao_cliente: { type: 'boolean' }, observacao: { type: 'string' },
      },
      required: ['titulo', 'data'],
    },
    write: true,
    annotations: { readOnlyHint: false, destructiveHint: false },
    run: async (ctx, a) => {
      const client_id = await resolveClient(ctx.env, ctx.url, ctx.user, a.cliente);
      const r = await callApi(ctx.env, ctx.url, ctx.user, 'POST', '/tasks', null, {
        title: a.titulo, due_date: a.data, due_time: a.horario || '', client_id: client_id || null,
        side: a.quem_faz === 'cliente' ? 'cliente' : 'equipe', visible_client: !!a.mostrar_ao_cliente, notes: a.observacao || '',
        assignee_id: a.quem_faz === 'cliente' ? null : ctx.user.id,
      });
      return { ok: true, id: r.id, mensagem: 'Tarefa criada no Hub.' };
    },
  },
  {
    name: 'concluir_tarefa',
    description: 'Marca uma tarefa como feita (ou reabre com reabrir=true). Use o id que vem em ver_agenda. Precisa de uma chave com permissão de tarefas.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, reabrir: { type: 'boolean' } }, required: ['id'] },
    write: true,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    run: async (ctx, a) => {
      await callApi(ctx.env, ctx.url, ctx.user, 'PATCH', `/tasks/${encodeURIComponent(a.id)}`, null, { status: a.reabrir ? 'aberta' : 'feita' });
      return { ok: true };
    },
  },
  {
    name: 'listar_edicoes',
    description: 'Pedidos de edição de vídeo feitos no Hub. Padrão: os que estão na fila ou sendo editados. Cada pedido diz onde está o vídeo bruto no iCloud Drive (campo origem) e as instruções.',
    inputSchema: { type: 'object', properties: { situacao: { type: 'string', enum: ['abertos', 'pendente', 'editando', 'pronto', 'erro'], description: 'Padrão: abertos (na fila + editando)' } } },
    annotations: { readOnlyHint: true },
    run: async (ctx, a) => {
      const { edits } = await callApi(ctx.env, ctx.url, ctx.user, 'GET', '/edits', { status: a.situacao || 'abertos' });
      return edits.map(edit);
    },
  },
  {
    name: 'iniciar_edicao',
    description: 'Marca um pedido de edição como "Editando" no Hub (a equipe vê que o Claude começou). Chame antes de editar o vídeo.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    write: true,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    run: async (ctx, a) => edit(await callApi(ctx.env, ctx.url, ctx.user, 'PATCH', `/edits/${encodeURIComponent(a.id)}`, null, { status: 'editando' })),
  },
  {
    name: 'concluir_edicao',
    description: 'Registra no Hub o resultado de uma edição: onde o vídeo final foi salvo no iCloud Drive e um relatório curto do que foi feito (e do que não pôde ser feito). Use ok=false se a edição não pôde ser concluída, explicando o motivo no relatório. Só chame depois que o arquivo final existir de verdade.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, ok: { type: 'boolean' }, arquivo_final: { type: 'string', description: 'Caminho do vídeo final dentro do iCloud Drive' }, relatorio: { type: 'string' } }, required: ['id', 'ok', 'relatorio'] },
    write: true,
    annotations: { readOnlyHint: false, destructiveHint: false },
    run: async (ctx, a) => edit(await callApi(ctx.env, ctx.url, ctx.user, 'PATCH', `/edits/${encodeURIComponent(a.id)}`, null, {
      status: a.ok === false ? 'erro' : 'pronto', result_file: a.arquivo_final || '', report: a.relatorio || '',
    })),
  },
  {
    name: 'conhecimento_do_cliente',
    description: 'O que a agência sabe de um cliente: contrato, linguagem, referências, identidade visual, preferências guardadas e palavras proibidas. Consulte SEMPRE antes de escrever qualquer material para ele.',
    inputSchema: { type: 'object', properties: { cliente: { type: 'string', description: 'Nome ou id do cliente' } }, required: ['cliente'] },
    admin: true,
    annotations: { readOnlyHint: true },
    run: async (ctx, a) => {
      if (!a.cliente) fail(400, 'Diga qual é o cliente.');
      return clientKnowledge(ctx.env, await resolveClient(ctx.env, ctx.url, ctx.user, a.cliente));
    },
  },
  {
    name: 'enviar_entrega',
    description: 'Envia um material pronto (estratégia, roteiro, legendas, planejamento) para a tela Colaboradores do Hub, onde a direção aprova. Posts e tarefas ficam só como proposta: nada é criado nem publicado por aqui.',
    inputSchema: {
      type: 'object',
      properties: {
        profissional: { type: 'string', enum: AGENTS.map((x) => x.slug), description: 'De quem é o trabalho' },
        cliente: { type: 'string', description: 'Nome ou id do cliente' }, titulo: { type: 'string' }, texto: { type: 'string', description: 'O material completo, em texto simples' },
        posts: { type: 'array', items: { type: 'object', properties: { titulo: { type: 'string' }, formato: { type: 'string', enum: ['reel', 'carrossel', 'post', 'stories', 'video', 'outro'] }, data: { type: 'string', description: 'AAAA-MM-DD' }, hora: { type: 'string', description: 'HH:MM' }, roteiro: { type: 'string' }, legenda: { type: 'string' } }, required: ['titulo'] } },
        tarefas: { type: 'array', items: { type: 'object', properties: { titulo: { type: 'string' }, data: { type: 'string', description: 'AAAA-MM-DD' }, hora: { type: 'string' }, notas: { type: 'string' } }, required: ['titulo'] } },
      },
      required: ['profissional', 'cliente', 'titulo'],
    },
    write: true, admin: true,
    annotations: { readOnlyHint: false, destructiveHint: false },
    run: async (ctx, a) => {
      if (!a.cliente) fail(400, 'Diga qual é o cliente.');
      const clientId = await resolveClient(ctx.env, ctx.url, ctx.user, a.cliente);
      const r = await receiveDelivery(ctx.env, ctx.user, { agent: a.profissional, clientId, title: a.titulo, text: a.texto, posts: a.posts, tasks: a.tarefas });
      return { ok: true, mensagem: 'Entrega enviada. Ela está esperando aprovação no Hub.', palavras_proibidas_encontradas: r.alerts, link: `${ctx.url.origin}${BASE}/colaboradores/${a.profissional}?aba=entregas&cliente=${clientId}` };
    },
  },
];
// Ferramentas da direção não aparecem (nem funcionam) para a equipe; as de escrita pedem a chave com permissão.
const allowed = (t, user) => (!t.write || user.scope === 'tarefas') && (!t.admin || user.role === 'admin');

const INSTRUCTIONS = '{{HUB}}: sistema da agência {{AGENCIA}} (social media). Use listar_clientes para achar o cliente; ver_agenda para o que acontece em cada dia (posts e tarefas); resumo_de_hoje para prioridades; relatorio_cliente para números; listar_edicoes, iniciar_edicao e concluir_edicao para os pedidos de edição de vídeo (os vídeos ficam no iCloud Drive, nunca no Hub). Para criar materiais, leia antes conhecimento_do_cliente e, se pedirem, mande o resultado com enviar_entrega: a direção aprova no Hub. Datas em AAAA-MM-DD, fuso de São Paulo. Responda em português.';

async function rpc(msg, ctx) {
  const { id, method, params = {} } = msg || {};
  const reply = (result) => ({ jsonrpc: '2.0', id, result });
  const error = (code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
  if (!msg || msg.jsonrpc !== '2.0' || typeof method !== 'string') return error(-32600, 'Requisição inválida.');
  if (id === undefined || id === null) return null; // notificação: sem resposta
  if (method === 'initialize') {
    const ag = await getAgency(ctx.env);
    return reply({ protocolVersion: params.protocolVersion || PROTOCOL, capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'hub', title: ag.hub, version: '1.0.0' }, instructions: INSTRUCTIONS.replace('{{HUB}}', ag.hub).replace('{{AGENCIA}}', ag.nome) });
  }
  if (method === 'ping') return reply({});
  if (method === 'tools/list') {
    const list = TOOLS.filter((t) => allowed(t, ctx.user));
    return reply({ tools: list.map(({ name, description, inputSchema, annotations }) => ({ name, description, inputSchema, annotations })) });
  }
  if (method === 'tools/call') {
    const tool = TOOLS.find((t) => t.name === params.name);
    if (!tool || (tool.admin && ctx.user.role !== 'admin')) return error(-32602, `Ferramenta desconhecida: ${params.name}`);
    if (tool.write && ctx.user.scope !== 'tarefas') return reply({ isError: true, content: [{ type: 'text', text: 'Esta chave só permite consultar. Crie uma chave com permissão de tarefas no Hub.' }] });
    try {
      const data = await tool.run(ctx, params.arguments || {});
      return reply({ content: [{ type: 'text', text: JSON.stringify(data, null, 1) }], structuredContent: Array.isArray(data) ? { itens: data } : data });
    } catch (e) {
      const text = e instanceof HttpError ? e.message : 'Erro inesperado no Hub.';
      if (!(e instanceof HttpError)) console.error('MCP', params.name, e && e.stack);
      return reply({ isError: true, content: [{ type: 'text', text }] });
    }
  }
  return error(-32601, `Método não suportado: ${method}`);
}

// ---------- Ponto de entrada /florencio-hub/mcp ----------
export async function handleMcp(request, env, url) {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version, mcp-session-id', 'access-control-allow-methods': 'POST, OPTIONS' };
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (request.method !== 'POST') return new Response('Use POST (MCP Streamable HTTP).', { status: 405, headers: { allow: 'POST', ...cors } });
  const pathKey = url.pathname.slice(`${BASE}/mcp/`.length);
  const auth = request.headers.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : pathKey;
  const user = await userFromToken(env, token);
  if (!user) return json({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Chave inválida ou revogada. Gere uma nova no Hub (Minha conta › Conectar assistente de IA).' } }, 401, { ...cors, 'www-authenticate': 'Bearer' });
  let msg;
  try { msg = await request.json(); } catch { return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON inválido.' } }, 400, cors); }
  const ctx = { env, url, user };
  if (Array.isArray(msg)) {
    const out = (await Promise.all(msg.slice(0, 20).map((x) => rpc(x, ctx)))).filter(Boolean);
    return out.length ? json(out, 200, cors) : new Response(null, { status: 202, headers: cors });
  }
  const out = await rpc(msg, ctx);
  return out ? json(out, 200, cors) : new Response(null, { status: 202, headers: cors });
}
