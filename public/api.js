export class ApiError extends Error {
  constructor(status, code, message, details = []) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let unauthorizedHandler = null;

// Dipanggil saat server menjawab 401 (sesi habis) agar UI kembali ke layar login.
export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}

export async function apiRequest(path, options = {}) {
  try {
    return await sendRequest(path, options);
  } catch (error) {
    if (error instanceof ApiError && error.code === 'UNAUTHORIZED') unauthorizedHandler?.(error);
    throw error;
  }
}

async function sendRequest(path, { method = 'GET', body, timeoutMs = 20000, fetchImpl = globalThis.fetch } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(path, {
      method,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
      },
      credentials: 'same-origin',
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    let payload;
    try { payload = await response.json(); }
    catch { throw new ApiError(response.status, 'INVALID_RESPONSE', 'Respons server tidak dapat dibaca.'); }
    if (!response.ok || payload?.success === false) {
      throw new ApiError(
        response.status,
        payload?.error?.code || 'REQUEST_FAILED',
        payload?.error?.message || 'Permintaan ke server gagal.',
        payload?.error?.details || []
      );
    }
    return payload;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error?.name === 'AbortError') throw new ApiError(0, 'REQUEST_TIMEOUT', 'Server terlalu lama merespons. Coba lagi.');
    throw new ApiError(0, 'BACKEND_UNAVAILABLE', 'Backend tidak dapat dihubungi. Pastikan server Lazatto sedang berjalan.');
  } finally {
    clearTimeout(timer);
  }
}

export async function getSession(options) {
  return apiRequest('/api/auth/session', options);
}

export async function login(credentials, options) {
  return apiRequest('/api/auth/login', { ...options, method: 'POST', body: credentials });
}

export async function logout(options) {
  return apiRequest('/api/auth/logout', { ...options, method: 'POST', body: {} });
}

export async function getHealth(options) {
  return apiRequest('/api/health', options);
}

export async function getInitial(date, shift, { refresh = false, ...options } = {}) {
  const query = new URLSearchParams({ date, shift });
  if (refresh) query.set('refresh', 'true');
  return apiRequest(`/api/closings/initial?${query}`, options);
}

export async function getOnlineOrders(date, shift, { refresh = false, ...options } = {}) {
  const query = new URLSearchParams({ date, shift });
  if (refresh) query.set('refresh', 'true');
  return apiRequest(`/api/online-orders?${query}`, options);
}

export async function saveMenuIdentification(mapping, options) {
  return apiRequest('/api/menu-identifications', { ...options, method: 'POST', body: mapping });
}

export async function listMenuIdentifications(options) {
  return apiRequest('/api/menu-identifications', options);
}

export async function updateMenuIdentification(menuCode, mapping, options) {
  return apiRequest(`/api/menu-identifications/${encodeURIComponent(menuCode)}`, { ...options, method: 'PUT', body: mapping });
}

export async function calculateClosing(input, options) {
  return apiRequest('/api/closings/calculate', { ...options, method: 'POST', body: input });
}

export async function saveClosing(input, options) {
  return apiRequest('/api/closings', { ...options, method: 'POST', body: input });
}

export async function deleteHistory(id, options) {
  return apiRequest(`/api/history/${encodeURIComponent(id)}`, { ...options, method: 'DELETE' });
}

export async function getHistory({ limit = 30, date, shift } = {}, options) {
  const query = new URLSearchParams({ limit: String(limit) });
  if (date) query.set('date', date);
  if (shift) query.set('shift', shift);
  return apiRequest(`/api/history?${query}`, options);
}
