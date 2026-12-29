-- Rotina da semana de quem dirige a agência: o Radar preenche cada horário com o que há para fazer no dia.
ALTER TABLE intel_config ADD COLUMN ritmo TEXT NOT NULL DEFAULT '';        -- JSON: {inicio, fim, dias, gravar, blocos:[{hora, nome, dias}]}; vazio = ainda não montou
ALTER TABLE intel_checklist ADD COLUMN bloco TEXT NOT NULL DEFAULT '';     -- nome do horário da rotina a que o passo pertence
ALTER TABLE intel_checklist ADD COLUMN task_id TEXT NOT NULL DEFAULT '';    -- tarefa da Agenda que este passo representa: concluir um conclui a outra
