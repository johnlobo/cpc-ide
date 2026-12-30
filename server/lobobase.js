// LoboBase: comprueba la sesión (como sprechen/server/auth.py) y guarda de quién es cada proyecto.
import { createHash } from 'node:crypto';
import { HttpError } from './errors.js';

const CACHE_MS = 120_000;

export function createLoboBase(url) {
  const sessions = new Map();
  const owned = new Set();

  async function call(path, token, init = {}) {
    try {
      return await fetch(url + path, {
        ...init, signal: AbortSignal.timeout(10_000),
        headers: { authorization: token, 'content-type': 'application/json' },
      });
    } catch {
      throw new HttpError(503, 'LoboBase no responde');
    }
  }

  async function records(query, token, init) {
    const res = await call(`/api/collections/projects/records${query}`, token, init);
    if (res.status === 404) throw new HttpError(503, 'Falta la colección «projects» en LoboBase: aplica pb/colecciones.json');
    if (res.status >= 500 || res.status === 429) throw new HttpError(503, 'LoboBase no responde');
    return res;
  }

  return {
    /** Id del usuario de la sesión, o 401. */
    async user(token) {
      if (!token) throw new HttpError(401, 'Falta la sesión');
      const key = createHash('sha256').update(token).digest('hex');
      const now = Date.now();
      const hit = sessions.get(key);
      if (hit?.until > now) return hit.id;
      const res = await call('/api/collections/users/auth-refresh', token, { method: 'POST' });
      if (res.status >= 500 || res.status === 429) throw new HttpError(503, 'LoboBase no responde');
      if (!res.ok) throw new HttpError(401, 'Sesión no válida o caducada');
      const { id } = (await res.json()).record;
      for (const [old, { until }] of sessions) if (until <= now) sessions.delete(old);
      sessions.set(key, { id, until: now + CACHE_MS });
      return id;
    },

    async myFolders(token) {
      const res = await records('?perPage=500&fields=folder', token);
      if (!res.ok) throw new HttpError(503, 'LoboBase no ha devuelto los proyectos');
      return new Set((await res.json()).items.map((item) => item.folder));
    },

    /** Deja pasar al dueño. Un proyecto sin dueño (copiado a mano) queda a nombre de quien lo abre. */
    async claim(owner, token, folder, data = {}) {
      const key = `${owner}:${folder}`;
      if (owned.has(key)) return;
      const mine = await records(`?perPage=1&filter=${encodeURIComponent(`folder='${folder}'`)}`, token);
      if (!mine.ok) throw new HttpError(503, 'LoboBase no ha devuelto el proyecto');
      if (!(await mine.json()).items.length) {
        const created = await records('', token, { method: 'POST', body: JSON.stringify({ owner, folder, ...data }) });
        if (!created.ok) throw new HttpError(403, 'Este proyecto es de otra persona');
      }
      owned.add(key);
    },

    /** Olvida de quién era un proyecto borrado: el nombre queda libre. */
    async release(owner, token, folder) {
      const mine = await records(`?perPage=1&filter=${encodeURIComponent(`folder='${folder}'`)}`, token);
      const [item] = mine.ok ? (await mine.json()).items : [];
      const deleted = item && await records(`/${item.id}`, token, { method: 'DELETE' });
      if (!deleted?.ok) throw new HttpError(503, 'El proyecto se ha borrado, pero su nombre sigue reservado a tu cuenta');
      owned.delete(`${owner}:${folder}`);
    },
  };
}
