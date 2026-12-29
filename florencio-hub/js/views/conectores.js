// Conectar IA: a conta paga do Claude ou do ChatGPT dentro do Hub (só da dona) e o Hub dentro de assistentes (conector MCP).
import { api } from '../api.js';
import { h, clear, icon, field, select, formData, busy, modal, toast, copyText, confirmDialog, fmtStamp } from '../ui.js';
import { agency } from '../agencia.js';
import { isAdmin } from '../state.js';

const SCOPE = { leitura: 'Só consultar', tarefas: 'Consultar, mexer em tarefas, editar vídeos e enviar entregas para aprovação' };

export default async function conectores(main) {
  const load = async () => {
    const [{ tokens, endpoint }, conta] = await Promise.all([api('/tokens'), isAdmin() ? api('/ia-conta') : null]);
    clear(main,
      h('div.page-head', h('div', h('div.eyebrow', 'Integrações'), h('h1.page-title', 'Conectar IA'),
        h('p.sub', conta?.mine ? 'Use a sua conta do Claude ou do ChatGPT dentro do Hub, ou o Hub dentro do seu assistente.' : 'Ligue o Hub ao seu assistente para perguntar coisas como “o que tenho hoje?” ou “crie uma tarefa para sexta”.')),
      h('div.tools', h('button.btn.btn-primary', { type: 'button', onclick: () => createModal(load) }, icon('plus', 18), 'Nova chave'))),
      conta?.mine ? accountCard(conta, load) : null,
      h('h2.ia-sub', 'O Hub dentro do seu assistente'),
      h('div.two-col',
        h('div.stack',
          h('div.card.ia-keys', h('h3', 'Suas chaves', h('span.small.muted', tokens.length)),
            tokens.length ? h('div.rowlist', tokens.map((t) => h('div',
              h('span.r-main', h('b', t.name), h('small', `${SCOPE[t.scope] || t.scope} · criada ${fmtStamp(t.created_at)} · ${t.last_used_at ? 'último uso ' + fmtStamp(t.last_used_at) : 'ainda não usada'}`)),
              h('button.btn.btn-ghost.btn-sm.btn-del', { type: 'button', onclick: (e) => busy(e.currentTarget, async () => {
                if (!(await confirmDialog('Revogar esta chave?', `O assistente ligado com “${t.name}” perde o acesso ao Hub na hora.`, 'Revogar', true))) return;
                try { await api(`/tokens/${t.id}`, { method: 'DELETE' }); toast('Chave revogada.'); load(); } catch (x) { toast(x.message, 'erro'); }
              }) }, 'Revogar'))))
              : h('p.small.muted', 'Nenhuma chave ainda. Crie uma para conectar o Muse.')),
          h('div.card', h('h3', 'Segurança'),
            h('ul.tips',
              h('li', 'O assistente vê só o que você vê no Hub, com as suas permissões.'),
              h('li', 'A chave aparece uma única vez. Guarde-a só no app do assistente.'),
              h('li', 'Use “Só consultar” se não quiser que o assistente crie ou conclua tarefas.'),
              h('li', 'Desconfiou de algo? Revogue a chave: o acesso para na hora.')))),
        h('div.card', h('h3', 'Como conectar no Muse'),
          h('ol.steps',
            h('li', 'Clique em ', h('b', 'Nova chave'), ' e copie o endereço com a chave.'),
            h('li', 'No Muse, abra ', h('b', 'Conectores'), ' e escolha adicionar um ', h('b', 'conector personalizado'), ' (servidor MCP).'),
            h('li', 'Cole o endereço. Se o Muse pedir o endereço e a chave separados, use:', h('div.linkbox', { style: { marginTop: '.4rem' } }, h('input', { type: 'text', readOnly: true, value: endpoint }), h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => copyText(endpoint) }, icon('copy', 16), 'Copiar')), 'e a chave como “Bearer token” (cabeçalho Authorization).'),
            h('li', `Teste perguntando: “Quais clientes tenho no ${agency.hub}?”`)),
          h('h3', { style: { marginTop: '1.2rem' } }, 'Como conectar no Claude'),
          h('ol.steps',
            h('li', 'Crie uma ', h('b', 'Nova chave'), ' com a permissão “Consultar, mexer em tarefas, editar vídeos e enviar entregas” e copie o endereço com a chave.'),
            h('li', 'Em claude.ai, abra ', h('b', 'Configurações › Conectores'), ' e clique em ', h('b', 'Adicionar conector personalizado'), `. Dê o nome “${agency.hub}” e cole o endereço.`),
            h('li', 'Peça, por exemplo: “Leia o conhecimento da Horizonte, crie 3 roteiros de reel e envie para o Hub”. A entrega chega em Colaboradores, esperando a sua aprovação.'),
            h('li', `Para vídeos, no Claude do computador da agência: “Edite os vídeos pendentes do ${agency.hub}”.`)),
          h('p.small.muted', 'No ChatGPT, os conectores próprios dependem do plano: a OpenAI informa que são para os planos Business, Enterprise e Edu.'),
          h('p.small.muted', { style: { marginTop: '.6rem' } }, 'O que o assistente pode fazer: listar clientes, resumo de hoje, agenda do período, listar e ver conteúdos, relatório do cliente e, com a permissão de tarefas, criar e concluir tarefas, registrar edições de vídeo e enviar entregas para você aprovar. Ele não aprova, não publica e não apaga nada.'))));
  };
  await load();
}

// ---------- Conta paga dentro do Hub ----------
function accountCard(d, reload) {
  const names = { gratis: 'IA gratuita', ...Object.fromEntries(d.providers.map((p) => [p.id, p.nome])) };
  const active = d.providers.find((p) => p.id === d.provider);
  const provider = select('provider', [{ value: 'gratis', label: 'IA gratuita do Hub' }, ...d.providers.map((p) => ({ value: p.id, label: `${p.nome} (conta paga)` }))], d.provider);
  const modelBox = h('div'), keyBox = h('div');
  const draw = () => {
    const p = d.providers.find((x) => x.id === provider.value);
    clear(modelBox, p ? field('Modelo', select('model', p.modelos, p.id === d.provider ? d.model : p.modelos[0].value), 'O primeiro da lista é o recomendado.') : null);
    clear(keyBox, p ? h(`p.ia-key${p.pronta ? '.ok' : ''}`, icon(p.pronta ? 'check' : 'alert', 18), h('span', p.pronta ? `A chave do ${p.nome} está cadastrada no servidor.` : h('span', `Falta cadastrar a chave do ${p.nome} no servidor (segredo `, h('b', p.chave), '). Até lá, o Hub usa a IA gratuita. Nunca cole a chave em mensagens.'))) : null);
  };
  provider.addEventListener('change', draw); draw();
  const test = h('button.btn.btn-light', { type: 'button' }, 'Testar ligação');
  test.onclick = () => busy(test, async () => {
    try { const r = await api('/ia-conta/testar', { method: 'POST', body: {} }); toast(r.aviso || `Funcionando com ${r.ia}.`, r.aviso ? 'erro' : 'ok'); if (r.aviso) reload(); } catch (x) { toast(x.message, 'erro'); }
  });
  const form = h('form.card.ia-conta', h('h3', 'Sua conta dentro do Hub'),
    h('p.small.muted', 'Vale só para os seus pedidos, em Colaboradores, IA, Gestor de projetos, relatórios e artes. O restante da equipe e o radar continuam na IA gratuita.'),
    h('div.grid-2', field('Qual IA usar', provider), modelBox), keyBox,
    field('Limite por mês, em dólares', h('input', { type: 'number', name: 'limit_usd', min: 0, max: 1000, step: 1, value: d.limit_usd, required: true }), 'Quando o gasto estimado chega aqui, o Hub volta para a IA gratuita até o mês virar.'),
    h('label.check', h('input', { type: 'checkbox', name: 'rotina', checked: d.rotina }), 'Usar também na rotina diária da equipe (gasta todo dia, dentro do limite)'),
    h('p.small', 'Agora: ', h('b', active && !active.pronta ? 'IA gratuita (falta a chave)' : names[d.provider]), ` · Gasto estimado no mês: US$ ${d.usd.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`),
    d.last_error ? h('p.ia-key', icon('alert', 18), h('span', `Última falha (${fmtStamp(d.last_error_at)}): ${d.last_error}`)) : null,
    h('p.small.muted', 'A assinatura do ChatGPT não inclui este uso: a OpenAI cobra à parte. No Claude, os planos Max, Ultra e Team incluem créditos mensais que podem ser usados aqui; o Pro não.'),
    h('div.actions', test, h('button.btn.btn-primary', { type: 'submit' }, 'Salvar')));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    busy(form.querySelector('[type=submit]'), async () => {
      try { await api('/ia-conta', { method: 'PUT', body: formData(form) }); toast('Salvo.'); await reload(); } catch (x) { toast(x.message, 'erro'); }
    });
  });
  return form;
}

function createModal(onDone) {
  modal('Nova chave de conexão', (close) => {
    const err = h('div.form-error', { hidden: true });
    const form = h('form', err,
      field('Nome', h('input', { type: 'text', name: 'name', value: 'Muse (Meta)', maxLength: 80, required: true }), 'Para você lembrar onde usou.'),
      field('Permissão', select('scope', Object.entries(SCOPE).map(([value, label]) => ({ value, label })), 'leitura')),
      h('div.actions', h('button.btn.btn-ghost', { type: 'button', onclick: close }, 'Cancelar'), h('button.btn.btn-primary', { type: 'submit' }, 'Criar chave')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      busy(form.querySelector('[type=submit]'), async () => {
        try {
          const r = await api('/tokens', { method: 'POST', body: formData(form) });
          close(); onDone();
          showKey(r);
        } catch (x) { err.hidden = false; err.textContent = x.message; }
      });
    });
    return form;
  });
}

function showKey(r) {
  const row = (label, value) => field(label, h('div.linkbox', h('input', { type: 'text', readOnly: true, value }), h('button.btn.btn-light.btn-sm', { type: 'button', onclick: () => copyText(value) }, icon('copy', 16), 'Copiar')));
  modal('Chave criada', (close) => h('div',
    h('div.notice.notice-warn', icon('alert'), h('span', h('b', 'Copie agora. '), 'Por segurança, a chave não aparece de novo.')),
    row('Endereço com a chave (para colar no Muse)', r.url_with_key),
    row('Ou: endereço do servidor', r.endpoint),
    row('E a chave (Bearer token)', r.token),
    h('div.actions', h('button.btn.btn-primary', { type: 'button', onclick: close }, 'Pronto, copiei'))));
}
