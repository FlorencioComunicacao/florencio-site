// Rotina da semana: monta uma sugestão a partir de poucas respostas. Conta pura, sem tela, para poder ser testada.
const min = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const clock = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const quarter = (m) => Math.round(m / 15) * 15;

// dias: em que dias trabalha (0 = domingo). gravar: em que dias grava ou edita. Devolve os horários em ordem.
export function montarRitmo({ inicio, fim, dias, gravar = [] }) {
  const a = min(inicio), b = min(fim), size = b - a;
  if (!(size >= 120) || !dias.length) return [];
  const lunch = a <= 690 && b >= 840; // almoço só para quem está trabalhando ao meio-dia
  const work = size - (lunch ? 60 : 0);
  // Posição no tempo de trabalho; depois do almoço, pula uma hora.
  const at = (part) => { const m = quarter(a + work * part); return clock(lunch && m >= 720 ? m + 60 : m); };
  const rec = gravar.filter((d) => dias.includes(d)), create = dias.filter((d) => !rec.includes(d));
  const out = [
    { hora: at(0), nome: 'Ver o dia e responder os clientes', dias },
    ...(create.length ? [{ hora: at(0.1), nome: 'Criar: roteiros, legendas e artes', dias: create }] : []),
    ...(rec.length ? [{ hora: at(0.1), nome: 'Gravar e editar', dias: rec }] : []),
    ...(lunch ? [{ hora: '12:00', nome: 'Almoço', dias }] : []),
    { hora: at(0.5), nome: 'Enviar para aprovação e fazer ajustes', dias },
    { hora: at(0.7), nome: 'Cuidar da agência: posts próprios, propostas e financeiro', dias },
    { hora: clock(quarter(b - 30)), nome: 'Fechar o dia e deixar amanhã pronto', dias },
  ].map((x) => ({ ...x, dias: [...x.dias].sort() }));
  // Volta do almoço: se o próximo bloco demora, a tarde começa terminando o que ficou da manhã.
  if (lunch) { const next = out.filter((x) => x.hora > '12:00').map((x) => x.hora).sort()[0]; if (next > '13:15') out.push({ hora: '13:00', nome: 'Terminar o que começou de manhã', dias: [...dias].sort() }); }
  // Dia curto: dois blocos no mesmo horário viram um só, menos criar e gravar, que são em dias diferentes.
  return out.filter((x, i) => !out.slice(0, i).some((y) => y.hora === x.hora && y.dias.some((d) => x.dias.includes(d)))).sort((x, y) => x.hora.localeCompare(y.hora));
}
