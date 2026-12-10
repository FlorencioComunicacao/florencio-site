-- Exclusão de usuários: quem já deixou histórico (aprovações, comentários) não é apagado de vez.
-- O acesso e os dados de contato são removidos, e o nome fica só para o histórico.
ALTER TABLE users ADD COLUMN deleted_at TEXT;
