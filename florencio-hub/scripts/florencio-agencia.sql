-- Dados da Florêncio Comunicação para a cópia dela do Hub (rodar uma vez, depois da migração 0019).
-- Só cria a linha se ainda não existir: nunca sobrescreve o que foi salvo pela tela de Configurações.
INSERT OR IGNORE INTO agency_settings (id, data, updated_at, updated_by) VALUES (1,
  '{"nome":"Florêncio Comunicação","curto":"Florêncio","genero":"a","hub":"Florêncio Hub","slogan":"A comunicação que vende. A comunicação que transforma.","whatsapp":"5517981613939","email":"","site":"https://florenciocomunicacao.com.br","cor":"#0F3D3E","destaque":"#9CCBC3","simbolo":"flor","logo":""}',
  '2026-12-16T00:00:00.000Z', NULL);
