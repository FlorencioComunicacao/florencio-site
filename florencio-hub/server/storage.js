// Armazenamento de arquivos.
// - Com o R2 ativado (binding FILES), usa o R2: arquivos de até 5 GB.
// - Sem o R2, usa o "modo de teste": guarda os arquivos em pedaços no próprio banco D1.
//   Serve para testar com imagens e vídeos curtos (até 100 MB por arquivo; o banco gratuito tem 500 MB).
// As duas opções têm a mesma interface usada pelo restante do servidor.

const CHUNK = 1000000; // ~1 MB por linha (o D1 aceita até 2 MB por linha)

export function storage(env) {
  return env.FILES ? env.FILES : new D1Storage(env.DB);
}
export const isTestStorage = (env) => !env.FILES;

class D1Storage {
  constructor(db) { this.db = db; }

  async createMultipartUpload(key, opts) {
    const uploadId = crypto.randomUUID();
    await this.db.prepare('INSERT OR REPLACE INTO file_objects (key, upload_id, size, content_type, parts, complete) VALUES (?, ?, 0, ?, ?, 0)')
      .bind(key, uploadId, opts?.httpMetadata?.contentType || 'application/octet-stream', '[]').run();
    return { key, uploadId };
  }

  resumeMultipartUpload(key, uploadId) {
    const db = this.db;
    return {
      async uploadPart(n, data) {
        const bytes = new Uint8Array(data);
        const stmts = [db.prepare('DELETE FROM file_chunks WHERE key = ? AND upload_id = ? AND part = ?').bind(key, uploadId, n)];
        for (let i = 0, seq = 0; i < bytes.length; i += CHUNK, seq++) {
          stmts.push(db.prepare('INSERT INTO file_chunks (key, upload_id, part, seq, data) VALUES (?, ?, ?, ?, ?)')
            .bind(key, uploadId, n, seq, bytes.subarray(i, Math.min(i + CHUNK, bytes.length))));
        }
        await db.batch(stmts);
        return { partNumber: n, etag: `${n}-${bytes.length}` };
      },
      async complete(parts) {
        const { results } = await db.prepare('SELECT part, SUM(length(data)) AS size FROM file_chunks WHERE key = ? AND upload_id = ? GROUP BY part ORDER BY part')
          .bind(key, uploadId).all();
        const wanted = parts.map((p) => p.partNumber);
        if (results.length !== wanted.length || results.some((r, i) => r.part !== wanted[i])) throw new Error('Partes incompletas');
        const sizes = results.map((r) => r.size);
        const size = sizes.reduce((a, b) => a + b, 0);
        await db.prepare('UPDATE file_objects SET size = ?, parts = ?, complete = 1 WHERE key = ? AND upload_id = ?')
          .bind(size, JSON.stringify(sizes), key, uploadId).run();
        return { key, size };
      },
      async abort() {
        await db.batch([
          db.prepare('DELETE FROM file_chunks WHERE key = ? AND upload_id = ?').bind(key, uploadId),
          db.prepare('DELETE FROM file_objects WHERE key = ? AND upload_id = ?').bind(key, uploadId),
        ]);
      },
    };
  }

  async put(key, data, opts) {
    const mpu = await this.createMultipartUpload(key, opts);
    const up = this.resumeMultipartUpload(key, mpu.uploadId);
    const part = await up.uploadPart(1, data);
    return up.complete([part]);
  }

  async get(key, opts) {
    const obj = await this.db.prepare('SELECT * FROM file_objects WHERE key = ? AND complete = 1').bind(key).first();
    if (!obj) return null;
    const sizes = JSON.parse(obj.parts);
    const start = opts?.range?.offset ?? 0;
    const end = opts?.range ? start + opts.range.length : obj.size; // exclusivo
    // Lista de pedaços (parte, sequência) que cobrem o intervalo pedido
    const pieces = [];
    let partStart = 0;
    sizes.forEach((psize, i) => {
      const partEnd = partStart + psize;
      if (partEnd > start && partStart < end) {
        const first = Math.floor(Math.max(0, start - partStart) / CHUNK);
        const last = Math.floor((Math.min(end, partEnd) - 1 - partStart) / CHUNK);
        for (let s = first; s <= last; s++) pieces.push({ part: i + 1, seq: s, at: partStart + s * CHUNK });
      }
      partStart = partEnd;
    });
    const db = this.db;
    let idx = 0;
    const body = new ReadableStream({
      async pull(controller) {
        if (idx >= pieces.length) return controller.close();
        const p = pieces[idx++];
        const row = await db.prepare('SELECT data FROM file_chunks WHERE key = ? AND upload_id = ? AND part = ? AND seq = ?')
          .bind(key, obj.upload_id, p.part, p.seq).first();
        if (!row) return controller.error(new Error('Pedaço do arquivo não encontrado'));
        let bytes = new Uint8Array(row.data);
        const from = Math.max(0, start - p.at);
        const to = Math.min(bytes.length, end - p.at);
        if (from > 0 || to < bytes.length) bytes = bytes.slice(from, to);
        controller.enqueue(bytes);
      },
    });
    // Tamanho fixo: o navegador recebe Content-Length (necessário para vídeo no iPhone).
    const fixed = new FixedLengthStream(end - start);
    body.pipeTo(fixed.writable).catch(() => {});
    return { body: fixed.readable, size: obj.size };
  }

  async delete(keys) {
    const list = Array.isArray(keys) ? keys : [keys];
    const stmts = [];
    for (const k of list) {
      stmts.push(this.db.prepare('DELETE FROM file_chunks WHERE key = ?').bind(k));
      stmts.push(this.db.prepare('DELETE FROM file_objects WHERE key = ?').bind(k));
    }
    if (stmts.length) await this.db.batch(stmts);
  }
}
