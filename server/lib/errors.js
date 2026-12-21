/**
 * 统一的业务错误：带 HTTP 状态码与稳定的错误码，便于前端分支处理。
 */
export class AppError extends Error {
  constructor(status, message, code = 'app_error', details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function toErrorResponse(err) {
  if (err instanceof AppError) {
    return { status: err.status, body: { error: { code: err.code, message: err.message } } };
  }
  return {
    status: 500,
    body: { error: { code: 'internal_error', message: err?.message || '服务内部错误' } },
  };
}
