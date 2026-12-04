import crypto from 'node:crypto';

const HOUR = 60 * 60 * 1000;

// Sesi disimpan di memori server: restart server = semua pengguna harus login ulang.
// Password tidak pernah dikirim kembali ke browser; hanya id sesi acak di cookie HttpOnly.
export function createSessionStore({
  idleMs = Number(process.env.SESSION_IDLE_HOURS || 8) * HOUR,
  maxMs = Number(process.env.SESSION_MAX_HOURS || 24) * HOUR,
  now = () => Date.now()
} = {}) {
  const sessions = new Map();

  function expired(session) {
    const time = now();
    return time - session.lastSeenAt > idleMs || time - session.createdAt > maxMs;
  }

  function sweep() {
    for (const [id, session] of sessions) {
      if (expired(session)) sessions.delete(id);
    }
  }

  const timer = setInterval(sweep, 10 * 60 * 1000);
  timer.unref?.();

  return {
    maxMs,
    create(data) {
      const id = crypto.randomBytes(32).toString('base64url');
      const time = now();
      sessions.set(id, { ...data, id, createdAt: time, lastSeenAt: time });
      return id;
    },
    get(id) {
      if (!id) return null;
      const session = sessions.get(id);
      if (!session) return null;
      if (expired(session)) {
        sessions.delete(id);
        return null;
      }
      session.lastSeenAt = now();
      return session;
    },
    destroy(id) {
      return sessions.delete(id);
    },
    get size() {
      sweep();
      return sessions.size;
    },
    close() {
      clearInterval(timer);
      sessions.clear();
    }
  };
}
