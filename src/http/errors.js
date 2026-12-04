export class HttpError extends Error {
  constructor(status, code, message, details = []) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = status;
    this.code = code;
    this.details = details;
  }
}

export function errorHandler(error, _request, response, next) {
  if (response.headersSent) return next(error);

  const status = Number.isInteger(error.statusCode) &&
    error.statusCode >= 400 && error.statusCode < 600
    ? error.statusCode
    : Number.isInteger(error.status) && error.status >= 400 && error.status < 600
      ? error.status
      : 500;
  const code = error.code || (error.type === 'entity.parse.failed' ? 'INVALID_JSON' : status === 400 ? 'BAD_REQUEST' : status === 404 ? 'NOT_FOUND' : 'INTERNAL_ERROR');
  const message = error.type === 'entity.parse.failed' ? 'Body JSON tidak valid.' : error.message;

  if (status >= 500) console.error('HTTP API error:', code, error.message);

  response.status(status).json({
    success: false,
    error: {
      code,
      message: status >= 500 ? 'Terjadi kesalahan internal.' : message,
      details: status >= 500 ? [] : (Array.isArray(error.details) ? error.details : [])
    }
  });
}

export function notFoundHandler(_request, _response, next) {
  next(new HttpError(404, 'NOT_FOUND', 'Endpoint tidak ditemukan.'));
}
