// Leitura dos CSVs de planejamento e classificação das atividades (sem acesso ao banco).
import { fail, str } from './lib.js';

const MAX_ROWS = 1000;
const MAX_CHARS = 1200000;

// Tipos de atividade. Com "format", a atividade entra no fluxo editorial; sem, entra como tarefa.
export const KINDS = {
  reels: { label: 'Reels', format: 'reel' },
  stories: { label: 'Stories', format: 'stories' },
  carrossel: { label: 'Carrossel', format: 'carrossel' },
  post: { label: 'Post estático', format: 'post' },
  captacao: { label: 'Captação' },
  edicao: { label: 'Edição' },
  aprovacao: { label: 'Aprovação' },
  reuniao: { label: 'Reunião' },
  prospeccao: { label: 'Prospecção comercial' },
  atendimento: { label: 'Atendimento' },
  interna: { label: 'Tarefa interna' },
  cliente: { label: 'Tarefa do cliente' },
};

const COLUMNS = {
  data: 'date', inicio: 'start', fim: 'end', cliente: 'client', responsavel: 'resp',
  'titulo no hub': 'original', 'titulo proposto': 'title', descricao: 'desc',
};

export const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9²³]+/g, ' ').trim();
const PREFIX = /^(reels?|stories|story|carrossel|carross[eé]is|post(?: est[aá]tico)?|edi[cç][aã]o|capta[cç][aã]o|decis[aã]o|v[ií]deo|aprova[cç][aã]o|reuni[aã]o)\s*[•:|·–—-]\s*/i;
// Título sem o prefixo do formato: "Reel • Vi um terreno" e "Vi um terreno" são a mesma peça.
export const core = (s) => norm(String(s || '').replace(PREFIX, ''));

// Igual ou com no máximo 1 letra de diferença (ex.: "Guilherme" e "Guilerme").
export function near(a, b) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < Math.min(a.length, b.length) - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  return Math.max(a.length, b.length) - i - j <= 1;
}

// ---------- CSV ----------
// Aceita BOM, separador ; (ou tabulação e vírgula), aspas e descrições com várias linhas.
export function parseCsv(text) {
  const t = String(text).replace(/^﻿/, '');
  const nl = t.indexOf('\n');
  const head = nl < 0 ? t : t.slice(0, nl);
  const sep = [';', '\t', ','].map((s) => [s, head.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [], cell = '', quoted = false, line = 1, start = 1;
  const endRow = () => {
    row.push(cell);
    if (row.some((c) => c.trim())) rows.push({ line: start, cells: row });
    row = []; cell = '';
  };
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '\n') line++;
    if (quoted) {
      if (c === '"') {
        if (t[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else if (c !== '\r') cell += c;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; } else if (c === '\n') { endRow(); start = line; } else if (c !== '\r') cell += c;
  }
  if (quoted) fail(400, 'O arquivo tem aspas que não foram fechadas. Abra e salve de novo como CSV.');
  if (cell || row.length) endRow();
  return rows;
}

export function readDate(s) {
  const v = String(s).trim();
  let d, m, y;
  const br = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  const iso = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (br) [, d, m, y] = br;
  else if (iso) [, y, m, d] = iso;
  else return null;
  const out = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const t = new Date(out + 'T12:00:00Z');
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === out ? out : null; // recusa 31/02
}

export function readTime(s) {
  const m = String(s).trim().match(/^(\d{1,2})[:hH](\d{2})?(?::\d{2})?$/);
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2] || 0);
  return h < 24 && mi < 60 ? `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}` : null;
}

export function readFiles(files) {
  if (!Array.isArray(files) || !files.length) fail(400, 'Escolha pelo menos um arquivo CSV.');
  if (files.length > 10) fail(400, 'Envie até 10 arquivos por vez.');
  if (files.reduce((n, f) => n + String(f?.text || '').length, 0) > MAX_CHARS) fail(413, 'Os arquivos são grandes demais. Divida o planejamento em partes.');
  const rows = [];
  const info = [];
  for (const f of files) {
    const name = str(f?.name, 160) || 'arquivo.csv';
    const text = String(f?.text || '');
    const lines = parseCsv(text);
    if (!lines.length) fail(400, `O arquivo ${name} está vazio.`);
    const cols = lines[0].cells.map((c) => COLUMNS[norm(c)] || null);
    const missing = Object.entries(COLUMNS).filter(([, k]) => !cols.includes(k) && !['end', 'original'].includes(k)).map(([label]) => label);
    if (missing.length) fail(400, `O arquivo ${name} não tem as colunas: ${missing.join(', ')}. Baixe o modelo para conferir o formato.`);
    for (const r of lines.slice(1)) {
      const o = { file: name, line: r.line, date: '', start: '', end: '', client: '', resp: '', original: '', title: '', desc: '' };
      cols.forEach((k, i) => { if (k) o[k] = (r.cells[i] || '').trim(); });
      o.iso = readDate(o.date);
      o.t0 = o.start ? readTime(o.start) : '';
      o.t1 = o.end ? readTime(o.end) : '';
      rows.push(o);
    }
    info.push({ name, rows: lines.length - 1, text });
  }
  if (!rows.length) fail(400, 'Os arquivos não têm nenhuma atividade.');
  if (rows.length > MAX_ROWS) fail(413, `O planejamento tem ${rows.length} atividades. O limite é ${MAX_ROWS} por importação.`);
  return { rows, info };
}

// ---------- Tipo da atividade, pelo título ----------
export function classify(title, side) {
  const n = norm(title);
  const p = String(title).match(PREFIX);
  if (p) {
    const k = norm(p[1]);
    if (/^(reel|video)/.test(k)) return 'reels';
    if (/^stor/.test(k)) return 'stories';
    if (/^carross/.test(k)) return 'carrossel';
    if (/^post/.test(k)) return 'post';
    if (/^edi/.test(k)) return 'edicao';
    if (/^capt/.test(k)) return 'captacao';
    if (/^aprov/.test(k)) return 'aprovacao';
    return 'reuniao'; // reunião, decisão
  }
  if (/^stories\b/.test(n)) return 'stories';
  if (/^reels?\b/.test(n)) return 'reels';
  if (/^carrossel\b/.test(n)) return 'carrossel';
  if (/^(captar|captacao|gravar|gravacao|filmar|filmagem|fotografar)\b/.test(n)) return 'captacao';
  if (/^(editar|edicao)\b/.test(n)) return 'edicao';
  if (/^(aprovar|aprovacao)\b/.test(n)) return 'aprovacao';
  if (/prospec|retomar contatos|contatos e retornos|\bleads?\b|corretor|indicac|parceir/.test(n)) return 'prospeccao';
  if (/\breuni(ao|oes)\b|^(apresentacao|alinhamento|balanco|prioridades)\b/.test(n)) return 'reuniao';
  if (/propost|atendimento|\bavaliacao\b|interessad|oportunidad|diagnostico/.test(n)) return 'atendimento';
  return side === 'cliente' ? 'cliente' : 'interna';
}
