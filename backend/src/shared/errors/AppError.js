// An expected error that is safe to show to the user,
// for example a failed validation or a missing record.
export class AppError extends Error {
  /**
   * @param {number} status HTTP status code
   * @param {string} code short machine-readable code, e.g. 'NOT_FOUND'
   * @param {string} message plain-language message for the user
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
