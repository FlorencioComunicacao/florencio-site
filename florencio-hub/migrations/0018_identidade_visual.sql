-- Identidade visual de cada cliente (cores, fontes, logo) e as artes montadas no Hub para cada post.
ALTER TABLE clients ADD COLUMN brand_kit TEXT DEFAULT '';
ALTER TABLE contents ADD COLUMN art_json TEXT DEFAULT '';
