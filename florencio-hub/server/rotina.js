// Rotina diária dos colaboradores IA: de manhã cedo cada profissional faz a sua parte e deixa pronto para a direção.
// O Espião abre o dia, o especialista do dia trabalha em cada cliente e o Social Media fecha com as ideias, lendo o que os colegas fizeram.
// Um trabalho por vez, a cada 10 minutos: cabe na cota gratuita da IA e, se um falhar, os outros continuam.
import { requireAdmin } from './auth.js';
import { body, fail, isDate, json, localParts, nowIso, addDays, uid, weekday } from './lib.js';
import { hasAI } from './ia.js';
import { AGENT } from './colaboradores-def.js';
import { expireStale, outDelivery, work } from './colaboradores.js';

const MAX_JOBS = 13;     // por dia: com começo às 5h, o último sai antes das 7h30
const MAX_CLIENTS = 6;   // por dia, para caber na cota gratuita
const MAX_TRIES = 3;
const ROBOT = { id: 'rotina', name: 'Rotina diária (automática)' };

// O que cada um faz quando a rotina chama. "nome" é o que aparece na tela.
export const JOBS = {
  espiao: { nome: 'O que mudou no mercado', pedido: 'Escreva o informe de mercado de hoje para a direção ler em 2 minutos. Escolha no RADAR as 3 novidades que mais mexem com agências e pequenas empresas. Para cada uma: o que aconteceu, por que importa, o que fazer nesta semana, e a fonte com data e link. Depois, 3 ideias originais de conteúdo que nascem dessas novidades, cada uma com a frase de abertura pronta. Só use o que está no RADAR. Não crie tarefas.' },
  social: { nome: 'Ideias de conteúdo do dia', pedido: 'Traga as ideias de conteúdo de hoje para este cliente. Em posts, crie exatamente 3 itens com temas diferentes entre si e de tudo que está em JÁ ENTREGUE e em CONTEÚDOS RECENTES: 1 reel, 1 carrossel e 1 stories, com todas as cenas escritas e legenda pronta, sem data. O texto da entrega tem no máximo 5 linhas: qual você faria primeiro, por quê, e o que é preciso para gravar. Não repita ali os roteiros e não monte rotina de horários. Não crie tarefas.' },
  analista: { nome: 'Relatório da semana', pedido: 'Escreva o relatório de resultados deste cliente com os números de INSTAGRAM. Traga: o resumo em 3 linhas, os 3 posts que foram melhor e os 2 que foram pior (com data, números e possível motivo), o que repetir, o que rever e 2 testes para esta semana. Datas no formato 12/11. Cada teste diz o tema, o formato e o que comparar. Só números que aparecem em INSTAGRAM. Não crie tarefas.' },
  estrategista: { nome: 'Oportunidades da semana', pedido: 'Olhe a ficha, a memória, os conteúdos recentes e os números e traga as 3 melhores oportunidades para este cliente crescer nesta semana, da mais importante para a menos. Para cada uma: o que fazer, por que agora, primeiro passo de até 1 hora (uma ação que já muda algo, não uma pesquisa) e como saber se funcionou. Feche com o que você pararia de fazer. Em tarefas, coloque só o primeiro passo de cada uma.' },
  copywriter: { nome: 'Ganchos e legendas', pedido: 'Escreva para este cliente 5 frases de abertura de vídeo, 2 legendas prontas (uma emocional e uma direta) e 1 sequência de 4 stories com o texto de cada tela. Tudo pronto para copiar, na voz do cliente, no texto da entrega. Deixe posts e tarefas vazios.' },
  criativo: { nome: 'Uma campanha nova', pedido: 'Proponha uma ideia de campanha ou de série de conteúdo para este cliente, em três caminhos (seguro, diferenciado e ousado). Para cada um: nome, conceito em uma frase, um exemplo de peça escrito de verdade e o risco. Diga qual você escolheria. Não crie tarefas.' },
  designer: { nome: 'Briefing visual da semana', pedido: 'Escolha um tema forte para este cliente e escreva o briefing de um carrossel de 6 telas, com o texto exato e curto de cada tela, a composição e as cores da marca. Sugira também 2 capas de reel. Não crie tarefas.' },
  videomaker: { nome: 'Plano de gravação', pedido: 'Monte um plano de gravação de 1 hora e meia para este cliente que renda 4 vídeos curtos. Traga a ordem das cenas em minutos, a fala de abertura de cada vídeo, os planos, a luz, as cenas de apoio e a lista do que o cliente precisa preparar. Não marque data e não crie tarefas.' },
  editor: { nome: 'Plano de edição', pedido: 'Escolha um vídeo que combine com os conteúdos recentes deste cliente e escreva o plano de edição de um reel de 40 segundos: tempo, o que aparece, fala, texto na tela, corte e som. Diga também o padrão de legenda e de ritmo que você sugere para a marca. Não crie tarefas.' },
  atendimento: { nome: 'Pendências e mensagem para o cliente', pedido: 'Faça o acompanhamento da semana deste cliente: o que foi feito, o que está pendente e com quem (só o que está em TAREFAS ABERTAS e CONTEÚDOS RECENTES), e escreva uma mensagem curta e simpática de WhatsApp para a direção copiar e enviar. Se não houver pendência, diga isso. Não crie tarefas.' },
  trafego: { nome: 'Ideia de anúncio', pedido: 'Proponha um teste de anúncio pequeno para este cliente: objetivo, público, qual conteúdo usar, texto do anúncio pronto em 2 versões, e a conta para uma verba de R$ 10 por dia durante 7 dias, com as premissas marcadas. Lembre que nada é ativado sem a direção. Não crie tarefas.' },
};
// A "resposta" vira o resumo que aparece fechado na tela: precisa trazer o achado, não um aviso de que terminou.
export const orderFor = (agent) => `${JOBS[agent].pedido}\nEm resposta, escreva 1 ou 2 frases com o principal achado ou a melhor ideia de hoje, já com o conteúdo dela (cite a frase de abertura, o número ou a ação). Exemplo de resposta boa: Comece pelo reel “Seu pão fica duro no dia seguinte?”: é a dúvida que mais aparece e dá para gravar em 20 minutos. Nunca comece com Preparei, Trouxe ou Sugeri, não fale de suposições e não cumprimente.`;
// Especialista do dia (0 = domingo). Com dois nomes, eles se revezam entre os clientes e entre as semanas.
export const WEEK = { 0: [], 1: ['analista'], 2: ['estrategista', 'designer'], 3: ['copywriter', 'criativo'], 4: ['videomaker', 'editor'], 5: ['atendimento', 'trafego'], 6: [] };
export const DAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

export const jobKey = (date, agent, clientId) => `${date}|${agent}|${clientId || 'geral'}`;
// O que a equipe faz numa data. Função pura: a mesma data sempre dá o mesmo plano.
export function planFor(date, clients, { paused = [], weekend = true } = {}) {
  const day = weekday(date);
  if (!weekend && (day === 0 || day === 6)) return [];
  const week = Math.floor(Date.parse(date + 'T12:00:00Z') / (7 * 86400000));
  const jobs = [{ agent: 'espiao', client: null }];
  const list = clients.slice(0, MAX_CLIENTS);
  list.forEach((c, i) => {
    let options = WEEK[day].filter((a) => !paused.includes(a));
    if (options.includes('analista') && !c.instagram) options = paused.includes('estrategista') ? [] : ['estrategista']; // sem números não há relatório
    if (options.length) jobs.push({ agent: options[(week + i) % options.length], client: c });
  });
  list.forEach((c) => jobs.push({ agent: 'social', client: c }));
  return jobs.filter((j) => !paused.includes(j.agent)).slice(0, MAX_JOBS).map((j) => ({ ...j, key: jobKey(date, j.agent, j.client?.id) }));
}

// Desligada até alguém ligar: quem faz o plano do dia é o Radar de Inteligência (server/intel-motor.js).
async function settings(DB) {
  const r = await DB.prepare('SELECT * FROM ai_routine WHERE id = 1').first();
  let ids = null;
  try { ids = JSON.parse(r?.clientes || 'null'); } catch { /* volta ao padrão */ }
  return { active: !!r?.active, hora: r?.hora ?? 5, fim_de_semana: r ? !!r.fim_de_semana : true, clientes: Array.isArray(ids) ? ids : null };
}
async function plan(DB, cfg, date) {
  const [clients, off, news] = (await DB.batch([
    DB.prepare('SELECT c.id, c.name, EXISTS (SELECT 1 FROM ig_accounts a WHERE a.client_id = c.id) AS instagram FROM clients c WHERE c.active = 1 ORDER BY c.name'),
    DB.prepare('SELECT slug FROM ai_agents WHERE active = 0 OR autonomia < 2'),
    DB.prepare('SELECT 1 FROM market_news WHERE digest_date >= ? LIMIT 1').bind(addDays(date, -1)),
  ])).map((r) => r.results);
  return planFor(date, cfg.clientes ? clients.filter((c) => cfg.clientes.includes(c.id)) : clients, { paused: off.map((r) => r.slug), weekend: cfg.fim_de_semana })
    .map((j) => (j.agent === 'espiao' && !news.length ? { ...j, espera: true } : j)); // sem notícia no radar não há o que contar
}
const runsOf = async (DB, date) => (await DB.prepare(`SELECT r.id, r.routine_key, r.agent, r.client_id, r.status, r.answer, r.question, r.error, r.ia, r.aviso, r.tries, r.finished_at, c.name AS client_name
  FROM ai_runs r LEFT JOIN clients c ON c.id = r.client_id WHERE r.routine_key >= ? AND r.routine_key < ? ORDER BY r.created_at`).bind(`${date}|`, `${date}}`).all()).results;

// Faz o próximo trabalho do dia que ainda falta. O índice único impede dois de fazerem o mesmo ao mesmo tempo.
async function runNext(env, { manual = false } = {}) {
  const DB = env.DB;
  if (!hasAI(env)) return { feito: false, faltam: 0 };
  await expireStale(DB);
  const { date } = localParts(env);
  const [jobs, runs] = [await plan(DB, await settings(DB), date), await runsOf(DB, date)];
  const limit = manual ? MAX_TRIES * 2 : MAX_TRIES;
  const open = jobs.map((j) => ({ ...j, run: runs.find((r) => r.routine_key === j.key) })).filter((j) => !j.espera && (!j.run || (j.run.status === 'erro' && j.run.tries < limit)));
  open.sort((a, b) => (a.run ? a.run.tries : 0) - (b.run ? b.run.tries : 0)); // o que falhou vai para o fim da fila
  const job = open[0];
  if (!job) return { feito: false, faltam: 0 };
  const now = nowIso();
  let id = job.run?.id;
  const took = id
    ? await DB.prepare("UPDATE ai_runs SET status = 'trabalhando', error = '', aviso = '', tries = tries + 1, finished_at = NULL, created_at = ? WHERE id = ? AND status = 'erro'").bind(now, id).run()
    : await DB.prepare("INSERT OR IGNORE INTO ai_runs (id, agent, client_id, user_id, mode, request, routine_key, created_at) VALUES (?, ?, ?, ?, 'trabalho', ?, ?, ?)")
      .bind(id = uid(), job.agent, job.client?.id || null, ROBOT.id, `Rotina do dia: ${JOBS[job.agent].nome}`, job.key, now).run();
  if (!took.meta?.changes) return { feito: false, faltam: open.length };
  // A conta paga só entra na rotina se a dona dela autorizou em Conectar IA.
  const owner = await DB.prepare('SELECT user_id FROM ai_access WHERE rotina = 1 LIMIT 1').first();
  const own = Object.assign(Object.create(env), { AI_USER: owner?.user_id || null });
  const r = await work(own, ROBOT, id, orderFor(job.agent));
  return { feito: r.status !== 'erro', erro: r.error || '', faltam: open.length - (r.status === 'erro' ? 0 : 1) };
}

// Chamado a cada 10 minutos pelo agendamento. Para à noite, para não gastar a cota do dia seguinte.
export async function dailyRoutine(env, now = new Date()) {
  const cfg = await settings(env.DB);
  const hour = Number(localParts(env, now).time.slice(0, 2));
  if (!cfg.active || hour < cfg.hora || hour >= 20) return null;
  return runNext(env);
}

// Quantos trabalhos ficaram prontos hoje (para o resumo do dia no celular).
export async function readyToday(env) {
  const { date } = localParts(env);
  return (await env.DB.prepare("SELECT COUNT(*) AS n FROM ai_runs WHERE routine_key >= ? AND routine_key < ? AND status = 'concluido'").bind(`${date}|`, `${date}}`).first())?.n || 0;
}

export async function routineRoutes({ path, method, request, env, user, url }) {
  if (path !== '/equipe-dia' && !path.startsWith('/equipe-dia/')) return null;
  requireAdmin(user);
  const DB = env.DB;
  const { date: today, time } = localParts(env);

  if (path === '/equipe-dia' && method === 'GET') {
    await expireStale(DB);
    const date = isDate(url.searchParams.get('data')) ? url.searchParams.get('data') : today;
    const cfg = await settings(DB);
    const [jobs, runs, near] = [date === today ? await plan(DB, cfg, date) : [], await runsOf(DB, date),
      await DB.prepare(`SELECT (SELECT MAX(substr(routine_key,1,10)) FROM ai_runs WHERE routine_key < ?1) AS prev, (SELECT MIN(substr(routine_key,1,10)) FROM ai_runs WHERE routine_key >= ?2) AS next`).bind(`${date}|`, `${addDays(date, 1)}|`).first()];
    const { results: del } = await DB.prepare(`SELECT d.*, c.name AS client_name FROM ai_deliveries d LEFT JOIN clients c ON c.id = d.client_id
      WHERE d.root_id IN (SELECT x.root_id FROM ai_deliveries x JOIN ai_runs r ON r.id = x.run_id WHERE r.routine_key >= ? AND r.routine_key < ?) ORDER BY d.version DESC`).bind(`${date}|`, `${date}}`).all();
    const item = (r, j) => {
      const mine = r ? del.filter((d) => d.root_id === del.find((x) => x.run_id === r.id)?.root_id) : [];
      const agent = r?.agent || j.agent;
      return { key: r?.routine_key || j.key, agent, nome: JOBS[agent].nome, client_id: r?.client_id || j?.client?.id || null, client_name: r?.client_name || j?.client?.name || '',
        status: r ? r.status : j.espera ? 'espera' : 'fila', resumo: r?.answer || '', pergunta: r?.question || '', error: r?.error || '', desistiu: r?.status === 'erro' && r.tries >= MAX_TRIES, ia: r?.ia || '', aviso: r?.aviso || '', at: r?.finished_at || null,
        delivery: mine[0] ? { ...outDelivery(mine[0]), older: mine.slice(1).map((o) => ({ version: o.version, body: o.body, feedback: o.feedback })) } : null };
    };
    const items = [...jobs.map((j) => item(runs.find((r) => r.routine_key === j.key), j)), ...runs.filter((r) => !jobs.some((j) => j.key === r.routine_key)).map((r) => item(r))];
    return json({ date, today, time, configured: hasAI(env), settings: cfg, items, prev: near?.prev || null, next: near?.next || (date < today ? today : null) });
  }
  if (path === '/equipe-dia/proximo' && method === 'POST') return json(await runNext(env, { manual: true }));
  if (path === '/equipe-dia/rotina' && method === 'GET') {
    return json({ ...await settings(DB), max: MAX_CLIENTS, semana: [1, 2, 3, 4, 5, 6, 0].map((d) => ({ dia: DAYS[d], quem: WEEK[d].map((a) => ({ nome: AGENT[a].nome, faz: JOBS[a].nome })) })),
      sempre: ['espiao', 'social'].map((a) => ({ nome: AGENT[a].nome, faz: JOBS[a].nome })) });
  }
  if (path === '/equipe-dia/rotina' && method === 'PUT') {
    const b = await body(request);
    const hora = Number(b.hora);
    if (!Number.isInteger(hora) || hora < 4 || hora > 12) fail(400, 'Escolha um horário entre 4h e 12h.');
    if (!Array.isArray(b.clientes)) fail(400, 'Escolha os clientes.');
    if (b.clientes.length > MAX_CLIENTS) fail(400, `A equipe atende até ${MAX_CLIENTS} clientes por dia. Desmarque alguns.`);
    const known = new Set((await DB.prepare('SELECT id FROM clients WHERE active = 1').all()).results.map((r) => r.id));
    await DB.prepare(`INSERT INTO ai_routine (id, active, hora, fim_de_semana, clientes, updated_by, updated_at) VALUES (1, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET active = excluded.active, hora = excluded.hora, fim_de_semana = excluded.fim_de_semana, clientes = excluded.clientes, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
      .bind(b.active === false ? 0 : 1, hora, b.fim_de_semana === false ? 0 : 1, JSON.stringify(b.clientes.filter((id) => known.has(id))), user.id, nowIso()).run();
    return json({ ok: true });
  }
  return null;
}
