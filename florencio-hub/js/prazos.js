// Prazos automáticos: a partir da data de publicação, calcula até quando produzir e até quando o cliente aprova.
// Conta só dias úteis (pula fins de semana e feriados nacionais fixos). Usado pelo servidor e pelas telas.
const RULES = { reel: [5, 2], video: [5, 2], stories: [2, 1], outro: [4, 2], carrossel: [4, 2], post: [4, 2] }; // [produção, aprovação] em dias úteis antes
const HOLIDAYS = new Set(['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25']);

export function businessDaysBefore(date, n) {
  const d = new Date(date + 'T12:00:00Z');
  while (n > 0) {
    d.setUTCDate(d.getUTCDate() - 1);
    const iso = d.toISOString().slice(0, 10);
    if (d.getUTCDay() % 6 && !HOLIDAYS.has(iso.slice(5))) n--;
  }
  return d.toISOString().slice(0, 10);
}

// Devolve os prazos que valem para o conteúdo: o que a equipe definiu ou, se estiver em branco, o automático.
export function deadlines({ publish_at, format, due_production, due_approval }) {
  const day = /^\d{4}-\d{2}-\d{2}/.test(publish_at || '') ? publish_at.slice(0, 10) : '';
  const [p, a] = RULES[format] || RULES.outro;
  return {
    production: due_production || (day ? businessDaysBefore(day, p) : null),
    approval: due_approval || (day ? businessDaysBefore(day, a) : null),
    auto: { production: !due_production && !!day, approval: !due_approval && !!day },
  };
}
