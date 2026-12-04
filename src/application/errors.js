// Error aplikasi yang tidak bergantung pada HTTP.
// Lapisan HTTP memetakan `code` ke status.
export class AppError extends Error {
  constructor(code, message, details = []) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.details = details;
  }
}
