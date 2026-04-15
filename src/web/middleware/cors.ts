/**
 * CORS 配置中间件
 */

import { Request, Response, NextFunction } from 'express';

/**
 * CORS 配置选项
 */
export interface CorsOptions {
  origin?: string | string[] | ((origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => void);
  methods?: string | string[];
  allowedHeaders?: string | string[];
  exposedHeaders?: string | string[];
  credentials?: boolean;
  maxAge?: number;
}

/**
 * 默认 CORS 配置
 */
const defaultCorsOptions: CorsOptions = {
  origin: process.env.CORS_ORIGIN || '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  exposedHeaders: ['X-Total-Count'],
  credentials: true,
  maxAge: 86400, // 24 小时
};

/**
 * CORS 中间件工厂函数
 */
export function createCorsMiddleware(options: CorsOptions = {}) {
  const config = { ...defaultCorsOptions, ...options };

  return (req: Request, res: Response, next: NextFunction): void => {
    const origin = req.headers.origin;

    // 设置 CORS 头
    if (config.origin === '*') {
      res.setHeader('Access-Control-Allow-Origin', '*');
    } else if (typeof config.origin === 'string') {
      res.setHeader('Access-Control-Allow-Origin', config.origin);
    } else if (origin && Array.isArray(config.origin)) {
      if (config.origin.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
      }
    }

    if (config.methods) {
      res.setHeader(
        'Access-Control-Allow-Methods',
        Array.isArray(config.methods) ? config.methods.join(', ') : config.methods
      );
    }

    if (config.allowedHeaders) {
      res.setHeader(
        'Access-Control-Allow-Headers',
        Array.isArray(config.allowedHeaders) ? config.allowedHeaders.join(', ') : config.allowedHeaders
      );
    }

    if (config.exposedHeaders) {
      res.setHeader(
        'Access-Control-Expose-Headers',
        Array.isArray(config.exposedHeaders) ? config.exposedHeaders.join(', ') : config.exposedHeaders
      );
    }

    if (config.credentials) {
      res.setHeader('Access-Control-Allow-Credentials', 'true');
    }

    // 处理预检请求
    if (req.method === 'OPTIONS') {
      if (config.maxAge) {
        res.setHeader('Access-Control-Max-Age', config.maxAge.toString());
      }
      res.status(204).end();
      return;
    }

    next();
  };
}

/**
 * 预检请求处理中间件
 */
export function handlePreflightRequest(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
}
