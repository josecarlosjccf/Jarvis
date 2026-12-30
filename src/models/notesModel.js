import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const MAX_NOTES = 200;

/**
 * Notas rápidas persistidas em JARVIS_Server/notes.json.
 * Estrutura: [{ id, text, createdAt }]
 */
export class NotesModel {
  constructor(serverDir) {
    this.file = path.join(serverDir, 'notes.json');
    this.notes = this.#load();
  }

  #load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  }

  #save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.notes, null, 2), 'utf8');
      fs.renameSync(tmp, this.file);
    } catch (err) {
      console.error(`[Notas] Falha ao salvar: ${err.message}`);
    }
  }

  add(text) {
    const clean = String(text || '').trim().slice(0, 500);
    if (!clean) throw new Error('Nota vazia.');
    const note = { id: crypto.randomBytes(3).toString('hex'), text: clean, createdAt: Date.now() };
    this.notes.unshift(note);
    if (this.notes.length > MAX_NOTES) this.notes.length = MAX_NOTES;
    this.#save();
    return note;
  }

  list() {
    return this.notes.map((n) => ({ id: n.id, text: n.text, createdAt: n.createdAt }));
  }

  remove(idOrIndex) {
    const key = String(idOrIndex ?? '').trim();
    let idx = this.notes.findIndex((n) => n.id === key);
    if (idx === -1) {
      const num = parseInt(key, 10);
      if (Number.isFinite(num) && num >= 1 && num <= this.notes.length) idx = num - 1;
    }
    if (idx === -1) throw new Error('Nota não encontrada.');
    const [removed] = this.notes.splice(idx, 1);
    this.#save();
    return removed;
  }
}
