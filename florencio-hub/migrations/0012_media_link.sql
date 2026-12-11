-- Link externo do vídeo (iCloud, Google Drive, Dropbox…), para vídeos grandes que não precisam ser enviados ao Hub.
ALTER TABLE contents ADD COLUMN media_link TEXT DEFAULT '';
