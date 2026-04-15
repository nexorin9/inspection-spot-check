/**
 * Web 服务主入口 - Express + REST API
 * 提供飞检异常信号巡查的 Web API 接口
 */

import express, { Express } from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import * as path from 'path';
import { resultsRouter } from './routes/results';
import { rulesRouter } from './routes/rules';
import { inspectRouter } from './routes/inspect';
import { errorHandler } from './middleware/error-handler';

// 加载环境变量
dotenv.config();

const app: Express = express();
const PORT = process.env.PORT || 3000;

// CORS 配置
app.use(cors({
  origin: process.env.CORS_ORIGIN || '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

// 请求体解析
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// 请求日志中间件
app.use((req, _res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
  next();
});

// API 路由
app.use('/api/results', resultsRouter);
app.use('/api/rules', rulesRouter);
app.use('/api/inspect', inspectRouter);

// 健康检查端点
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// API 根路径
app.get('/api', (_req, res) => {
  res.json({
    name: '飞检异常信号主动巡查台账 API',
    version: '1.0.0',
    endpoints: {
      'GET /api/results': '获取最新巡查结果',
      'GET /api/rules': '获取规则库列表',
      'POST /api/inspect': '触发新一轮检测',
      'GET /health': '健康检查',
    },
  });
});

// 静态文件服务（Web UI）- 必须放在 API 路由之后
app.use(express.static(path.join(__dirname, '../../public')));

// SPA fallback - 所有未匹配的路由返回 index.html（放在最后）
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, '../../public/index.html'));
});

// 错误处理中间件（必须放在最后）
app.use(errorHandler);

// 启动服务器
app.listen(PORT, () => {
  console.log('='.repeat(50));
  console.log('飞检异常信号主动巡查台账 - Web 服务已启动');
  console.log('='.repeat(50));
  console.log(`服务器地址: http://localhost:${PORT}`);
  console.log(`API 文档: http://localhost:${PORT}/api`);
  console.log('');
  console.log('可用接口:');
  console.log(`  GET  /api/results  - 获取最新巡查结果`);
  console.log(`  GET  /api/rules    - 获取规则库列表`);
  console.log(`  POST /api/inspect  - 触发新一轮检测`);
  console.log(`  GET  /health       - 健康检查`);
  console.log('');
});

export { app };
