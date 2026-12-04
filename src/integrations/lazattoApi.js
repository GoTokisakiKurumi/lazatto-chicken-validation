import { parseChannelBreakdown } from './posChannels.js';
import { AppError } from '../application/errors.js';
import { extractOutletCodes, extractOutletName } from './outletFromLogin.js';

function findToken(payload) {
  return payload?.accessToken ?? payload?.data?.accessToken ?? payload?.access_token ?? payload?.data?.access_token ?? null;
}

const LOGIN_ENDPOINT = '/api/v1/auth/login';

function codeForHttpStatus(status) {
  if (status === 401 || status === 403) return 'UPSTREAM_AUTH_FAILED';
  if (status === 404) return 'SALES_NOT_FOUND';
  return 'UPSTREAM_UNAVAILABLE';
}

export class LazattoApi {
  // `env` hanya untuk konfigurasi server (base URL, timeout).
  // Kredensial dan outlet datang dari form login web (`credentials`), bukan dari .env.
  constructor(env = process.env, credentials = {}) {
    this.baseUrl = (env.LAZATTO_BASE_URL || 'https://api.abb-algoo.id').replace(/\/$/, '');
    this.username = credentials.username;
    this.password = credentials.password;
    this.outletCode = credentials.outletCode ?? null;
    this.timeout = Number(env.API_TIMEOUT_MS || 20000);
    this.token = null;
    this.outletCodes = [];
    this.outletName = null;
    this.loginPromise = null;
  }

  get configured() {
    return Boolean(this.username && this.password);
  }

  async request(endpoint, options = {}, retry = true) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeout);

    try {
      const response = await fetch(`${this.baseUrl}${endpoint}`, {
        ...options,
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
          ...(options.headers || {})
        }
      });

      // Token kedaluwarsa: cek 401 sebelum mem-parse body (halaman error bisa berupa HTML).
      if (response.status === 401 && retry && endpoint !== LOGIN_ENDPOINT) {
        this.token = null;
        await this.login();
        return this.request(endpoint, options, false);
      }

      const text = await response.text();
      let body;
      try {
        body = text ? JSON.parse(text) : {};
      } catch {
        throw new AppError(codeForHttpStatus(response.ok ? 200 : response.status),
          `Respons API bukan JSON (HTTP ${response.status}).`);
      }

      if (!response.ok) {
        throw new AppError(codeForHttpStatus(response.status),
          `API Lazatto HTTP ${response.status}: ${body?.message || body?.error || 'Permintaan gagal'}`);
      }

      if (body?.success === false) {
        throw new AppError(endpoint === LOGIN_ENDPOINT ? 'UPSTREAM_AUTH_FAILED' : 'UPSTREAM_UNAVAILABLE',
          `API Lazatto: ${body.message || 'Permintaan gagal'}`);
      }

      return body;
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new AppError('UPSTREAM_TIMEOUT', `API timeout setelah ${this.timeout} ms.`);
      }
      if (error instanceof AppError) throw error;
      throw new AppError('UPSTREAM_UNAVAILABLE', `API Lazatto tidak dapat dihubungi: ${error.message}`);
    } finally {
      clearTimeout(timer);
    }
  }

  // Beberapa request bersamaan berbagi satu proses login.
  login() {
    if (!this.loginPromise) {
      this.loginPromise = this.performLogin().finally(() => { this.loginPromise = null; });
    }
    return this.loginPromise;
  }

  async performLogin() {
    if (!this.configured) {
      throw new AppError('API_NOT_CONFIGURED', 'Username/password API belum tersedia. Silakan login terlebih dahulu.');
    }

    const payload = await this.request(
      LOGIN_ENDPOINT,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: this.username, password: this.password })
      },
      false
    );

    const token = findToken(payload);
    if (!token || typeof token !== 'string') {
      throw new AppError('UPSTREAM_AUTH_FAILED', 'Login berhasil merespons tetapi accessToken tidak ditemukan.');
    }

    this.token = token;
    // Outlet yang terdaftar untuk akun ini, bila disebut di respons login.
    this.outletCodes = extractOutletCodes(payload);
    this.outletName = extractOutletName(payload);
    return true;
  }

  async fetchSummary(date, shift) {
    if (!this.outletCode) {
      throw new AppError('API_NOT_CONFIGURED', 'Kode outlet belum ditentukan.');
    }
    if (!this.token) await this.login();

    const payload = await this.request(
      `/api/v1/sales-pos/summary-sales/${encodeURIComponent(this.outletCode)}/${encodeURIComponent(date)}`
    );

    // Struktur respons API: payload.data.sales_shift
    const root = payload?.data ?? payload;
    const shifts = root?.sales_shift;
    if (!Array.isArray(shifts)) {
      throw new AppError('UPSTREAM_UNAVAILABLE', 'Respons summary tidak memiliki sales_shift berbentuk array.');
    }

    const selected = shifts.find((item) => String(item.shift) === String(shift));
    if (!selected) {
      throw new AppError('SALES_NOT_FOUND', `Data Shift ${shift} tidak ditemukan pada respons POS.`);
    }

    // Detail menu API berbentuk object, bukan array.
    const rawDetails = selected.detail;
    if (!rawDetails || typeof rawDetails !== 'object' || Array.isArray(rawDetails)) {
      throw new AppError('UPSTREAM_UNAVAILABLE', `Rincian menu Shift ${shift} tidak valid.`);
    }

    const menus = Object.values(rawDetails).map((item) => ({
      menuCode: String(item.menu_code ?? '').trim(),
      menuName: String(item.menu_name ?? 'Nama menu tidak tersedia').trim(),
      qty: Number(item.total_qty)
    }));

    if (menus.some((item) => !item.menuCode || !Number.isFinite(item.qty) || item.qty < 0)) {
      throw new AppError('UPSTREAM_UNAVAILABLE', 'Ada rincian menu POS dengan kode atau qty tidak valid.');
    }

    // Rincian kosong hanya diterima bila POS menyatakan eksplisit 0 transaksi.
    // Rincian kosong tanpa pernyataan itu tetap kegagalan, bukan penjualan nol.
    if (menus.length === 0 && !(selected.sales_count !== undefined && selected.sales_count !== null && Number(selected.sales_count) === 0)) {
      throw new AppError('UPSTREAM_UNAVAILABLE', `Rincian menu Shift ${shift} kosong.`);
    }

    return {
      date,
      shift: String(shift),
      outletCode: this.outletCode,
      fetchedAt: new Date().toISOString(),
      totalSales: Number(selected.sales_total ?? 0),
      salesCount: Number(selected.sales_count ?? 0),
      menus,
      channels: parseChannelBreakdown(selected.detail_variant, rawDetails),
      raw: payload
    };
  }
}
