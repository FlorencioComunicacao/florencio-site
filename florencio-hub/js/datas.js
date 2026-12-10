// Datas comemorativas e de varejo no Brasil (para planejar conteúdo com antecedência).
// Datas fixas + móveis calculadas (Carnaval, Páscoa, Dia das Mães, Dia dos Pais, Black Friday...).

const FIXED = [
  ['01-01', 'Ano Novo'], ['01-20', 'Dia de São Sebastião'], ['03-08', 'Dia Internacional da Mulher'], ['03-15', 'Dia do Consumidor'],
  ['04-01', 'Dia da Mentira'], ['04-21', 'Tiradentes'], ['05-01', 'Dia do Trabalho'], ['06-05', 'Dia do Meio Ambiente'],
  ['06-12', 'Dia dos Namorados'], ['06-24', 'São João'], ['07-20', 'Dia do Amigo'], ['07-26', 'Dia dos Avós'],
  ['08-27', 'Dia do Corretor de Imóveis'], ['09-07', 'Independência do Brasil'], ['09-15', 'Dia do Cliente'],
  ['10-12', 'Dia das Crianças'], ['10-15', 'Dia do Professor'], ['10-31', 'Halloween'], ['11-02', 'Finados'],
  ['11-15', 'Proclamação da República'], ['11-20', 'Dia da Consciência Negra'], ['12-11', 'Dia do Engenheiro'],
  ['12-24', 'Véspera de Natal'], ['12-25', 'Natal'], ['12-31', 'Réveillon'],
];

const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const shift = (date, days) => new Date(Date.parse(date + 'T12:00:00Z') + days * 86400e3).toISOString().slice(0, 10);

function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), hh = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - hh - k) % 7, m = Math.floor((a + 11 * hh + 22 * l) / 451);
  const month = Math.floor((hh + l - 7 * m + 114) / 31), day = ((hh + l - 7 * m + 114) % 31) + 1;
  return iso(y, month, day);
}
// n-ésimo dia da semana (0 = domingo) do mês
function nth(y, m, weekday, n) {
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  return iso(y, m, 1 + ((weekday - first + 7) % 7) + (n - 1) * 7);
}

const cache = {};
function forYear(y) {
  if (cache[y]) return cache[y];
  const e = easter(y);
  const bf = nth(y, 11, 5, 4);
  const list = [
    ...FIXED.map(([md, name]) => [`${y}-${md}`, name]),
    [shift(e, -47), 'Carnaval'], [shift(e, -2), 'Sexta-feira Santa'], [e, 'Páscoa'], [shift(e, 60), 'Corpus Christi'],
    [nth(y, 5, 0, 2), 'Dia das Mães'], [nth(y, 8, 0, 2), 'Dia dos Pais'],
    [bf, 'Black Friday'], [shift(bf, 3), 'Cyber Monday'],
  ];
  cache[y] = list.map(([date, name]) => ({ date, name }));
  return cache[y];
}

export function datesBetween(from, to) {
  const out = [];
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) {
    for (const d of forYear(y)) if (d.date >= from && d.date <= to) out.push(d);
  }
  return out;
}
