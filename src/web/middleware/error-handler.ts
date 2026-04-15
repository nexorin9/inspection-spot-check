/**
 * 错误处理中间件
 */

import { Request, Response, NextFunction } from 'express';

/**
 * 自定义错误类
 */
export class ApiError extends Error {
  constructor(
    public statusCode: number,
    message: string,
    public details?: unknown
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/**
 * 错误处理中间件
 */
export function errorHandler(
  err: Error | ApiError,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  console.error(`[${new Date().toISOString()}] Error:`, err);

  // 处理 ApiError
  if (err instanceof ApiError) {
    res.status(err.statusCode).json({
      success: false,
      error: err.message,
      details: err.details,
    });
    return;
  }

  // 处理 Zod 验证错误
  if (err.name === 'ZodError') {
    res.status(400).json({
      success: false,
      error: '请求参数验证失败',
      details: (err as unknown as { errors: unknown[] }).errors,
    });
    return;
  }

  // 处理 SyntaxError (JSON 解析错误)
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({
      success: false,
      error: '无效的 JSON 请求体',
    });
    return;
  }

  // 默认返回 500 错误
  res.status(500).json({
    success: false,
    error: process.env.NODE_ENV === 'production'
      ? '服务器内部错误'
      : err.message,
  });
}

/**
 * 404 处理中间件
 */
export function notFoundHandler(
  _req: Request,
  res: Response
): void {
  res.status(404).json({
    success: false,
    error: '接口不存在',
  });
}

/**
 * 异步处理器包装
 */
export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}
