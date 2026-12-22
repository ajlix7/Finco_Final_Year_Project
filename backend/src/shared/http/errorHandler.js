import { AppError } from '../errors/AppError.js';

export function notFoundHandler(req, res) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } });
}

// Express error handler: it needs all four arguments.
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  if (err instanceof AppError) {
    return res
      .status(err.status)
      .json({ error: { code: err.code, message: err.message, details: err.details } });
  }

  // Bad JSON in the request body.
  if (err.type === 'entity.parse.failed') {
    return res
      .status(400)
      .json({ error: { code: 'BAD_REQUEST', message: 'Request body is not valid JSON' } });
  }

  // Unexpected error: log it, but never send internal details to the client.
  req.log?.error({ err }, 'Unhandled error');
  return res
    .status(500)
    .json({ error: { code: 'INTERNAL_ERROR', message: 'Something went wrong' } });
}
