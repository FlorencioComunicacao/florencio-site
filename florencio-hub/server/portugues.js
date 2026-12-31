// Tudo o que a IA escreve no Hub sai em português. Aqui ficam a regra (usada nas instruções) e a conferência.
export const PT_RULE = 'Escreva 100% em português do Brasil, inclusive títulos de notícias. Não deixe palavras em inglês quando existe a palavra em português: use "momento certo" (não timing), "dados" ou "aprendizados" (não insights), "profissionais de marketing" (não marketers), "desempenho" (não performance), "contatos" ou "interessados" (não leads). Só ficam como são os nomes próprios (marcas, produtos, recursos) e os termos do dia a dia do Instagram, como Reels e Stories.';

// Palavras de ligação que só existem numa das línguas. "a", "as", "no" e "do" existem nas duas e ficam de fora.
const EN = new Set('the of and to for with how your is are from what why will by its it their our you we this that these those has have can new says gets into about when where who which more than an at or be was were not but'.split(' '));
const PT = new Set('de da das dos e o os para com em que na nas nos um uma por pelo pela como é ao aos à às sua seu suas seus mais não ou se são foi vai entre sobre sem já até quando você'.split(' '));
export function isEnglish(text) {
  const t = String(text || '').toLowerCase().replace(/https?:\/\/\S+/g, ' ');
  let en = 0, pt = 0;
  for (const w of t.match(/[\p{L}\d]+/gu) || []) {
    if (EN.has(w)) en++;
    else if (PT.has(w) || /[ãõçáàâéêíóôú]/.test(w)) pt++;
  }
  return en > pt;
}
// Título que voltou igual ao original: só vale se for nome próprio ("ChatGPT Pulse"), com todas as palavras em maiúscula.
const flat = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\d]+/gu, ' ').trim();
export function untranslated(title, original) {
  if (isEnglish(title)) return true;
  return flat(title) === flat(original) && String(title).trim().split(/\s+/).some((w) => /^\p{Ll}/u.test(w));
}
