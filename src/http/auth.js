import { Router } from 'express';
import { AppError } from '../application/errors.js';
import { normalizeOutletCode, runWithOutlet } from '../storage/outletContext.js';
import { HttpError } from './errors.js';

export const SESSION_COOKIE = 'lz_sid';

export function parseCookies(header = '') {
  const cookies = {};
  for (const part of String(header).split(';')) {
    const index = part.indexOf('=');
    if (index <= 0) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!name || Object.hasOwn(cookies, name)) continue;
    try { cookies[name] = decodeURIComponent(value); } catch { cookies[name] = value; }
  }
  return cookies;
}

function cookieOptions(request, maxAgeMs) {
  return `Path=/; HttpOnly; SameSite=Strict${request.secure ? '; Secure' : ''}${maxAgeMs === undefined ? '' : `; Max-Age=${Math.floor(maxAgeMs / 1000)}`}`;
}

// Pembatas percobaan login gagal: per kunci, jendela waktu bergulir sederhana.
export function createLoginLimiter({ maxFailures = 5, windowMs = 15 * 60 * 1000, now = () => Date.now() } = {}) {
  const entries = new Map();
  const live = (key) => {
    const entry = entries.get(key);
    if (entry && now() > entry.resetAt) { entries.delete(key); return null; }
    return entry ?? null;
  };
  return {
    retryAfterSeconds(key) {
      const entry = live(key);
      return entry && entry.count >= maxFailures ? Math.ceil((entry.resetAt - now()) / 1000) : 0;
    },
    fail(key) {
      const entry = live(key) ?? { count: 0, resetAt: now() + windowMs };
      entry.count += 1;
      entries.set(key, entry);
    },
    reset(key) { entries.delete(key); }
  };
}

function requireText(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new HttpError(400, 'VALIDATION_ERROR', `${label} wajib diisi.`, [{ field: label, message: 'wajib diisi' }]);
  }
  return value;
}

export function createAuth({ createApiClient, sessions, limiter = createLoginLimiter() }) {
  const router = Router();

  function sessionFrom(request) {
    return sessions.get(parseCookies(request.get('cookie'))[SESSION_COOKIE]);
  }

  router.post('/login', async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const username = requireText(body.username, 'Username').trim();
    const password = requireText(body.password, 'Password');
    // Kode outlet normalnya diambil dari respons login POS; field ini hanya untuk
    // memilih (akun punya beberapa outlet) atau mengisi manual bila POS tidak menyebutkannya.
    let chosen = null;
    if (body.outletCode !== undefined && body.outletCode !== null && String(body.outletCode).trim() !== '') {
      try { chosen = normalizeOutletCode(body.outletCode); }
      catch (error) { throw new HttpError(400, 'VALIDATION_ERROR', error.message, [{ field: 'outletCode', message: error.message }]); }
    }
    if (username.length > 100 || password.length > 200) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Username atau password terlalu panjang.');
    }

    const ipKey = `ip:${req.ip}`;
    const userKey = `user:${username.toLowerCase()}`;
    const wait = Math.max(limiter.retryAfterSeconds(ipKey), limiter.retryAfterSeconds(userKey));
    if (wait > 0) {
      res.set('Retry-After', String(wait));
      throw new HttpError(429, 'TOO_MANY_ATTEMPTS', `Terlalu banyak percobaan login gagal. Coba lagi dalam ${Math.ceil(wait / 60)} menit.`);
    }

    // Kredensial divalidasi langsung ke API POS; aplikasi tidak menyimpan password di disk.
    const apiClient = createApiClient({ username, password, outletCode: chosen });
    try {
      if (typeof apiClient.login === 'function') await apiClient.login();
    } catch (error) {
      if (error instanceof AppError && error.code === 'UPSTREAM_AUTH_FAILED') {
        limiter.fail(ipKey);
        limiter.fail(userKey);
        throw new HttpError(401, 'INVALID_CREDENTIALS', 'Login ditolak server POS. Periksa username dan password.');
      }
      if (error instanceof AppError && error.code === 'UPSTREAM_TIMEOUT') {
        throw new HttpError(503, 'UPSTREAM_TIMEOUT', 'Layanan POS melewati batas waktu. Coba lagi.');
      }
      throw new HttpError(503, 'UPSTREAM_UNAVAILABLE', 'Layanan POS tidak dapat dihubungi. Coba lagi.');
    }
    limiter.reset(ipKey);
    limiter.reset(userKey);

    const allowed = Array.isArray(apiClient.outletCodes) ? apiClient.outletCodes : [];
    let outletCode = chosen;
    if (!outletCode) {
      if (allowed.length === 1) outletCode = allowed[0];
      else if (allowed.length > 1) {
        throw new HttpError(409, 'OUTLET_CHOICE_REQUIRED', 'Akun ini terdaftar di beberapa outlet. Pilih outlet.', allowed.map((code) => ({ outletCode: code })));
      } else {
        throw new HttpError(422, 'OUTLET_NOT_FOUND', 'Respons login POS tidak menyebutkan kode outlet. Isi kode outlet secara manual.');
      }
    } else if (allowed.length > 0 && !allowed.includes(outletCode)) {
      throw new HttpError(403, 'OUTLET_NOT_ALLOWED', 'Akun ini tidak terdaftar di outlet tersebut.');
    }
    apiClient.outletCode = outletCode;

    // Id sesi selalu baru pada tiap login; sesi lama browser yang sama dicabut.
    const previous = parseCookies(req.get('cookie'))[SESSION_COOKIE];
    if (previous) sessions.destroy(previous);
    const outletName = apiClient.outletName || null;
    const id = sessions.create({ username, outletCode, outletName, apiClient });
    res.append('Set-Cookie', `${SESSION_COOKIE}=${id}; ${cookieOptions(req, sessions.maxMs)}`);
    res.json({ success: true, data: { authenticated: true, username, outletCode, ...(outletName ? { outletName } : {}) } });
  });

  router.post('/logout', (req, res) => {
    const id = parseCookies(req.get('cookie'))[SESSION_COOKIE];
    if (id) sessions.destroy(id);
    res.append('Set-Cookie', `${SESSION_COOKIE}=; ${cookieOptions(req, 0)}`);
    res.json({ success: true, data: { authenticated: false } });
  });

  router.get('/session', (req, res) => {
    const session = sessionFrom(req);
    res.json({
      success: true,
      data: session
        ? { authenticated: true, username: session.username, outletCode: session.outletCode, ...(session.outletName ? { outletName: session.outletName } : {}) }
        : { authenticated: false }
    });
  });

  // Semua route data wajib sesi; seluruh akses file berjalan dalam konteks outlet sesi tsb.
  function requireSession(req, _res, next) {
    const session = sessionFrom(req);
    if (!session) return next(new HttpError(401, 'UNAUTHORIZED', 'Sesi berakhir atau belum login. Silakan login kembali.'));
    req.session = session;
    req.apiClient = session.apiClient;
    return runWithOutlet(session.outletCode, next);
  }

  return { router, requireSession };
}
