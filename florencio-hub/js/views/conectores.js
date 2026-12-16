// Conectar assistente de IA (Muse da Meta e outros que aceitam conectores MCP).
import { api } from '../api.js';
import { h, clear, icon, field, select, formData, busy, modal, toast, copyText, confirmDialog, fmtStamp } from '../ui.js';
import { agency } from '../agencia.js';

const SCOPE = { leitura: 'Só consultar', tarefas: 'Consultar, mexer em tarefas e editar vídeos' };

export default async function conectores(main) {
  const load = async () => {
    const { tokens, endpoint } = await api('/tokens');
    clear(main,
      h('div.page-head', h('div', h('div.eyebrow', 'Integrações'), h('h1.page-title', 'Conectar assistente de IA'),
        h('p.sub', 'Ligue o Hub ao Muse, da Meta (ou outro assistente que aceite conectores MCP) para perguntar coisas como “o que tenho hoje?”, “como está a agenda da Horizonte?” ou “crie uma tarefa para sexta”.')),
      h('div.tools', h('button.btn.btn-primary', { type: 'button', onclick: () => createModal(load) }, icon('plus', 18), 'Nova chave'))),
      h('div.two-col',
        h('div.stack',
          h('div.card', h('h3', 'Suas chaves', h('span.small.muted', tokens.length)),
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
          h('h3', { style: { marginTop: '1.2rem' } }, 'Como conectar no Claude (edição de vídeo)'),
          h('ol.steps',
            h('li', 'Crie uma ', h('b', 'Nova chave'), ' com a permissão “Consultar, mexer em tarefas e editar vídeos” e copie o endereço com a chave.'),
            h('li', 'Em claude.ai, abra ', h('b', 'Configurações › Conectores'), ' e clique em ', h('b', 'Adicionar conector personalizado'), `. Dê o nome “${agency.hub}” e cole o endereço.`),
            h('li', `No Claude do computador da agência, peça: “Edite os vídeos pendentes do ${agency.hub}”.`)),
          h('p.small.muted', { style: { marginTop: '.6rem' } }, 'O que o assistente pode fazer: listar clientes, resumo de hoje, agenda do período, listar e ver conteúdos, relatório do cliente e, com a permissão de tarefas, criar e concluir tarefas e registrar os pedidos de edição de vídeo. Ele não aprova, não publica e não apaga nada.'))));
  };
  await load();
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
