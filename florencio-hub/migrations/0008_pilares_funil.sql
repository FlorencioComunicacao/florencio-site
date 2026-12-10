-- Estratégia de conteúdo: pilar (assunto) e etapa do funil de cada post.
ALTER TABLE contents ADD COLUMN pillar TEXT NOT NULL DEFAULT '';
ALTER TABLE contents ADD COLUMN funnel TEXT NOT NULL DEFAULT '';
