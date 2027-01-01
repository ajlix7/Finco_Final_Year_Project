export class AppError extends Error {
  /**
   * @param {number} status
   * @param {string} code  e.g. 'NOT_FOUND'
   * @param {string} message
   * @param {unknown} [details]
   */
  constructor(status, code, message, details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
