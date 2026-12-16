// Monta uma cópia do Hub, pronta para publicar, para outra agência (modelo A: uma cópia por agência).
//
// Uso (na pasta do projeto):
//   node florencio-hub/scripts/nova-agencia.mjs --destino "C:/Agencias/lumen" --id lumen \
//        --nome "Studio Lumen Marketing" --curto Lumen --genero o --whatsapp 5511988887777 --cor "#5B2A86"
//
// Só --destino e --id são obrigatórios. O resto a agência pode mudar depois em Mais › Configurações da agência.
// O script NÃO cria nada na Cloudflare: ele só monta a pasta. Os comandos para publicar estão no
// LEIA-ME.md gerado dentro dela.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const HUB = resolve(dirname(fileURLToPath(import.meta.url)), '..'); // pasta florencio-hub
const PASTA = 'hub'; // endereço da cópia: https://dominio-da-agencia/hub/

// ---------- argumentos ----------
const args = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (!argv[i].startsWith('--')) continue;
  const k = argv[i].slice(2);
  const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'sim';
  args[k] = v;
}
const erro = (m) => { console.error('\n✖ ' + m + '\n'); process.exit(1); };

if (!args.destino || !args.id) {
  erro('Informe --destino (pasta nova) e --id (letras minúsculas, números e hífen, ex.: lumen).\n'
    + '  Ex.: node florencio-hub/scripts/nova-agencia.mjs --destino "C:/Agencias/lumen" --id lumen --nome "Studio Lumen" --curto Lumen');
}
const id = String(args.id).toLowerCase();
if (!/^[a-z0-9][a-z0-9-]{1,30}$/.test(id)) erro('O --id deve ter de 2 a 31 caracteres: letras minúsculas, números e hífen.');
const destino = resolve(args.destino);
if (existsSync(destino) && readdirSync(destino).length) erro(`A pasta ${destino} já existe e não está vazia. Escolha outra.`);
if (destino.startsWith(resolve(HUB, '..') + sep) || destino === resolve(HUB, '..')) erro('Escolha uma pasta fora do projeto da Florêncio.');

const cor = /^#[0-9a-f]{6}$/i.test(args.cor || '') ? args.cor : '#0F3D3E';
const destaque = /^#[0-9a-f]{6}$/i.test(args.destaque || '') ? args.destaque : '#9CCBC3';
const agencia = {
  nome: args.nome || 'Sua agência',
  curto: args.curto || (args.nome ? String(args.nome).split(/\s+/)[0] : 'Agência'),
  genero: args.genero === 'o' ? 'o' : 'a',
  hub: '',
  slogan: '',
  whatsapp: String(args.whatsapp || '').replace(/\D/g, ''),
  email: args.email || '',
  site: /^https:\/\//.test(args.site || '') ? args.site : '',
  cor, destaque, simbolo: 'inicial', logo: '',
};
if (agencia.whatsapp && !/^\d{10,15}$/.test(agencia.whatsapp)) erro('WhatsApp com DDI e DDD, só números (ex.: 5511988887777).');

// ---------- copiar o Hub ----------
// Fica de fora: testes, arquivos locais e tudo que tem dado da Florêncio.
const FORA = new Set(['tests', 'node_modules', '.wrangler', '.dev.vars', 'demo']);
const FORA_ARQ = new Set(['scripts/florencio-agencia.sql', 'scripts/nova-agencia.mjs']);
const TEXTO = /\.(js|mjs|html|css|json|webmanifest|sql|md|txt)$/i;
const app = join(destino, PASTA);
mkdirSync(app, { recursive: true });

let copiados = 0;
const copiar = (de) => {
  for (const nome of readdirSync(de)) {
    const origem = join(de, nome);
    const rel = relative(HUB, origem).split(sep).join('/');
    if (FORA.has(nome) || FORA_ARQ.has(rel)) continue;
    const alvo = join(app, rel);
    if (statSync(origem).isDirectory()) { mkdirSync(alvo, { recursive: true }); copiar(origem); continue; }
    if (TEXTO.test(nome)) {
      // O endereço /florencio-hub vira /hub em todo o código.
      let t = readFileSync(origem, 'utf8').replace(/florencio-hub/g, PASTA);
      // Textos fixos da página inicial e do manifesto (o servidor também troca, mas o arquivo já sai certo).
      if (rel === 'index.html' || rel === 'manifest.webmanifest') {
        const curto = agencia.curto.replace(/[<>&"]/g, '');
        t = t.replace(/Florêncio Hub/g, `${curto} Hub`).replace(/>Florêncio</g, `>${curto}<`)
          .replace(/Símbolo oficial da Florêncio \(mesmo desenho usado no site\)/, 'Desenho da flor (usado só quando a agência escolhe esse símbolo)');
      }
      writeFileSync(alvo, t);
    } else {
      cpSync(origem, alvo);
    }
    copiados++;
  }
};
copiar(HUB);

// ---------- ícones provisórios na cor da agência ----------
// A flor é marca da Florêncio: a cópia sai com um quadrado na cor da agência e a inicial em branco.
const png = (n, hex, letra) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const px = Buffer.alloc((n * 3 + 1) * n);
  const glifo = LETRAS[letra] || null;
  const escala = Math.floor(n / 12), ox = Math.floor((n - 5 * escala) / 2), oy = Math.floor((n - 7 * escala) / 2);
  for (let y = 0; y < n; y++) {
    px[y * (n * 3 + 1)] = 0;
    for (let x = 0; x < n; x++) {
      const gx = Math.floor((x - ox) / escala), gy = Math.floor((y - oy) / escala);
      const branco = glifo && gx >= 0 && gx < 5 && gy >= 0 && gy < 7 && x >= ox && y >= oy && glifo[gy][gx] === '1';
      const o = y * (n * 3 + 1) + 1 + x * 3;
      px[o] = branco ? 255 : r; px[o + 1] = branco ? 255 : g; px[o + 2] = branco ? 255 : b;
    }
  }
  const tabela = new Int32Array(256).map((_, k) => { let c = k; for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
  const crc = (buf) => { let c = -1; for (const x of buf) c = tabela[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  const bloco = (tipo, dados) => {
    const t = Buffer.concat([Buffer.from(tipo), dados]);
    const len = Buffer.alloc(4); len.writeUInt32BE(dados.length);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(t));
    return Buffer.concat([len, t, c]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(n, 0); ihdr.writeUInt32BE(n, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), bloco('IHDR', ihdr), bloco('IDAT', deflateSync(px)), bloco('IEND', Buffer.alloc(0))]);
};
// Letras 5x7 para a inicial do ícone.
const LETRAS = Object.fromEntries(Object.entries({
  A: '01110100011000111111100011000110001', B: '11110100011000111110100011000111110', C: '01111100001000010000100001000001111',
  D: '11110100011000110001100011000111110', E: '11111100001000011110100001000011111', F: '11111100001000011110100001000010000',
  G: '01111100001000010111100011000101111', H: '10001100011000111111100011000110001', I: '01110001000010000100001000010001110',
  J: '00111000100001000010000101001001100', K: '10001100101010011000101001001010001', L: '10000100001000010000100001000011111',
  M: '10001110111010110101100011000110001', N: '10001110011010110011100011000110001', O: '01110100011000110001100011000101110',
  P: '11110100011000111110100001000010000', Q: '01110100011000110001101011001001101', R: '11110100011000111110101001001010001',
  S: '01111100001000001110000010000111110', T: '11111001000010000100001000010000100', U: '10001100011000110001100011000101110',
  V: '10001100011000110001100010101000100', W: '10001100011000110101101011010101010', X: '10001100010101000100010101000110001',
  Y: '10001100010101000100001000010000100', Z: '11111000010001000100010001000011111',
}).map(([k, s]) => [k, Array.from({ length: 7 }, (_, i) => s.slice(i * 5, i * 5 + 5))]));
const inicial = agencia.curto.normalize('NFD').replace(/[^A-Za-z]/g, '').charAt(0).toUpperCase();
mkdirSync(join(app, 'img'), { recursive: true });
writeFileSync(join(app, 'img', 'icon-180.png'), png(180, cor, inicial));
writeFileSync(join(app, 'img', 'icon-512.png'), png(512, cor, inicial));
mkdirSync(join(destino, 'img'), { recursive: true });
writeFileSync(join(destino, 'img', 'favicon.png'), png(64, cor, inicial));

// ---------- página inicial do domínio: leva direto ao Hub ----------
writeFileSync(join(destino, 'index.html'), `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="robots" content="noindex">
<meta http-equiv="refresh" content="0; url=/${PASTA}/"><title>${agencia.nome.replace(/[<>&"]/g, '')}</title></head>
<body><a href="/${PASTA}/">Abrir o Hub</a></body></html>
`);
writeFileSync(join(destino, 'robots.txt'), 'User-agent: *\nDisallow: /\n');

// ---------- configuração da Cloudflare ----------
const banco = `hub-${id}`;
writeFileSync(join(destino, 'wrangler.jsonc'), `// Hub ${agencia.nome}: configuração de publicação na Cloudflare.
{
  "name": "hub-${id}",
  "compatibility_date": "2026-08-04",
  "main": "${PASTA}/server/worker.js",
  "assets": {
    "directory": ".",
    "binding": "ASSETS",
    "run_worker_first": ["/${PASTA}", "/${PASTA}/*", "/apresentacoes", "/apresentacoes/*"]
  },
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "${banco}",
      "database_id": "COLE-AQUI-O-ID-DO-BANCO",
      "migrations_dir": "${PASTA}/migrations"
    }
  ],
  // Arquivos (vídeos e imagens): tire as barras de comentário depois de criar o bucket (veja o LEIA-ME).
  // "r2_buckets": [ { "binding": "FILES", "bucket_name": "${banco}-arquivos" } ],
  "vars": {
    "MAX_UPLOAD_MB": "5120",
    "UPLOAD_PART_MB": "10",
    "TIMEZONE": "America/Sao_Paulo",
    "PASSWORD_ITERATIONS": "20000",
    // Instagram: IDs do app da Meta desta agência (deixe vazio até ter o app aprovado).
    "IG_APP_ID": "",
    "IG_CONFIG_ID": ""
  },
  "ai": { "binding": "AI" },
  "triggers": { "crons": ["17 * * * *", "*/10 * * * *"] },
  "version_metadata": { "binding": "CF_VERSION" },
  "observability": { "enabled": true }
}
`);

writeFileSync(join(destino, 'package.json'), JSON.stringify({
  name: `hub-${id}`,
  private: true,
  scripts: {
    dev: `wrangler d1 migrations apply ${banco} --local && wrangler dev --port 8787`,
    'db:migrate:remote': `wrangler d1 migrations apply ${banco} --remote`,
    deploy: `wrangler d1 migrations apply ${banco} --remote && wrangler deploy`,
  },
  devDependencies: { wrangler: '^4.171.1' },
}, null, 2) + '\n');

writeFileSync(join(destino, '.assetsignore'), [
  '.git', '.gitignore', '.assetsignore', '.wrangler', '.dev.vars', '.dev.vars.*', 'node_modules',
  'package.json', 'package-lock.json', 'wrangler.jsonc', 'LEIA-ME.md', 'agencia.sql',
  `${PASTA}/server`, `${PASTA}/migrations`, `${PASTA}/scripts`, `${PASTA}/README.md`, '',
].join('\n'));
writeFileSync(join(destino, '.gitignore'), '.dev.vars\nnode_modules/\n.wrangler/\n');

// Dados iniciais da agência (só grava se ainda não houver; depois tudo muda pela tela de Configurações).
const sqlTexto = (s) => "'" + String(s).replace(/'/g, "''") + "'";
writeFileSync(join(destino, 'agencia.sql'),
  `INSERT OR IGNORE INTO agency_settings (id, data, updated_at, updated_by) VALUES (1, ${sqlTexto(JSON.stringify(agencia))}, datetime('now'), 'instalacao');\n`);

// ---------- roteiro ----------
writeFileSync(join(destino, 'LEIA-ME.md'), `# Hub ${agencia.nome}: como publicar

Cópia montada em ${new Date().toLocaleDateString('pt-BR')}. Endereço do Hub depois de publicado: **https://SEU-DOMINIO/${PASTA}/**

Rode os comandos no PowerShell, dentro desta pasta, com a conta da Cloudflare **da agência**.

## 1. Preparar

\`\`\`powershell
npm install
npx wrangler login
\`\`\`

## 2. Criar o banco

\`\`\`powershell
npx wrangler d1 create ${banco}
\`\`\`

Copie o \`database_id\` que aparecer e cole em \`wrangler.jsonc\`, no lugar de \`COLE-AQUI-O-ID-DO-BANCO\`.

\`\`\`powershell
npx wrangler d1 migrations apply ${banco} --remote
\`\`\`

\`\`\`powershell
npx wrangler d1 execute ${banco} --remote --file agencia.sql
\`\`\`

## 3. Arquivos (vídeos e imagens)

Ative o **R2** no painel da Cloudflare. Ele pede um cartão, mesmo no plano gratuito. Depois:

\`\`\`powershell
npx wrangler r2 bucket create ${banco}-arquivos
\`\`\`

Tire as barras \`//\` da linha \`"r2_buckets"\` em \`wrangler.jsonc\`. Sem o R2, o Hub funciona em modo de teste, com arquivos de até 100 MB guardados no banco.

## 4. Segredos

Código para criar a primeira administradora. Use um código longo e aleatório e guarde em lugar seguro:

\`\`\`powershell
npx wrangler secret put SETUP_TOKEN
\`\`\`

E-mail de "esqueci minha senha" e aviso de proposta aprovada (conta no Resend com o domínio da agência verificado):

\`\`\`powershell
npx wrangler secret put RESEND_API_KEY
\`\`\`

\`\`\`powershell
npx wrangler secret put MAIL_FROM
\`\`\`

## 5. Publicar

\`\`\`powershell
npx wrangler deploy
\`\`\`

No painel da Cloudflare, em **Workers › hub-${id} › Settings › Domains & Routes**, ligue o domínio da agência (ex.: hub.agencia.com.br).

## 6. Primeiro acesso

1. Abra **https://SEU-DOMINIO/${PASTA}/configurar** e crie a administradora com o código do passo 4.
2. Entre e abra **Mais › Configurações da agência**: nome, contato, cores e logo.
3. Troque os ícones provisórios do app no celular por ícones com a marca da agência, nos mesmos tamanhos:
   - \`${PASTA}/img/icon-180.png\` (180 × 180)
   - \`${PASTA}/img/icon-512.png\` (512 × 512)
   - \`img/favicon.png\`

   Depois publique de novo (passo 5).

## 7. Instagram (opcional)

Para conectar e publicar no Instagram, a agência precisa do próprio app na Meta (developers.facebook.com), com a empresa verificada e as permissões do Instagram aprovadas (ler dados da conta e publicar conteúdo). Com o app pronto:

- coloque o ID do app em \`IG_APP_ID\` e o ID da configuração do login em \`IG_CONFIG_ID\`, no \`wrangler.jsonc\`;
- cadastre o segredo:

\`\`\`powershell
npx wrangler secret put IG_APP_SECRET
\`\`\`

Endereço de retorno a cadastrar no app da Meta: \`https://SEU-DOMINIO/${PASTA}/api/instagram/callback\`

## Atualizações

Quando sair uma versão nova do Hub, monte a cópia de novo e copie por cima só a pasta \`${PASTA}\`, sem mexer no \`wrangler.jsonc\`. Antes de publicar, faça um backup do banco:

\`\`\`powershell
npx wrangler d1 export ${banco} --remote --output backup.sql
\`\`\`

\`\`\`powershell
npm run deploy
\`\`\`

O \`npm run deploy\` aplica as mudanças do banco e publica.
`);

console.log(`\n✔ Cópia do Hub montada em ${destino}`);
console.log(`  ${copiados} arquivos · endereço /${PASTA}/ · Worker hub-${id} · banco ${banco}`);
console.log(`  Agência: ${agencia.nome} (${agencia.curto})`);
console.log('  Próximo passo: abra o LEIA-ME.md dessa pasta.\n');
