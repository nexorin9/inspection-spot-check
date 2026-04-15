/**
 * serve 子命令 - 启动 Web 服务
 */

import { Command } from 'commander';
import express, { Express } from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import * as path from 'path';
import { resultsRouter } from '../../web/routes/results';
import { rulesRouter } from '../../web/routes/rules';
import { inspectRouter } from '../../web/routes/inspect';
import { errorHandler } from '../../web/middleware/error-handler';
import { createServer } from 'http';

// 加载环境变量
dotenv.config();

export const serveCommand = new Command('serve')
  .description('启动 Web 服务（默认端口 3000），打开浏览器访问本地报告页面')
  .option('-p, --port <port>', '服务端口', process.env.PORT || '3000')
  .option('--no-open', '启动时不自动打开浏览器')
  .action(async (options) => {
    const PORT = parseInt(options.port, 10);

    // 验证端口
    if (isNaN(PORT) || PORT < 1 || PORT > 65535) {
      console.error(`[错误] 无效的端口号: ${options.port}，请使用 1-65535 之间的数字`);
      process.exit(1);
    }

    // 创建 Express 应用
    const app: Express = express();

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
    const publicPath = path.join(__dirname, '../../../public');
    app.use(express.static(publicPath));

    // SPA fallback - 所有未匹配的路由返回 index.html（放在最后）
    app.get('*', (_req, res) => {
      res.sendFile(path.join(publicPath, 'index.html'));
    });

    // 错误处理中间件（必须放在最后）
    app.use(errorHandler);

    // 创建 HTTP 服务器
    const server = createServer(app);

    // 启动服务器
    server.listen(PORT, async () => {
      const url = `http://localhost:${PORT}`;

      console.log('');
      console.log('='.repeat(50));
      console.log('  飞检异常信号主动巡查台账 - Web 服务已启动');
      console.log('='.repeat(50));
      console.log('');
      console.log(`  服务器地址: ${url}`);
      console.log(`  API 文档:   ${url}/api`);
      console.log('');
      console.log('  可用接口:');
      console.log(`    GET  /api/results  - 获取最新巡查结果`);
      console.log(`    GET  /api/rules    - 获取规则库列表`);
      console.log(`    POST /api/inspect   - 触发新一轮检测`);
      console.log(`    GET  /health       - 健康检查`);
      console.log('');
      console.log('  按 Ctrl+C 可停止服务');
      console.log('='.repeat(50));
      console.log('');

      // 自动打开浏览器
      if (options.open !== false) {
        try {
          const openModule = await import('open');
          await openModule.default(url);
          console.log(`[提示] 已自动打开浏览器: ${url}`);
        } catch (err) {
          console.log(`[提示] 无法自动打开浏览器，请手动访问: ${url}`);
        }
      }
    });

    // 优雅停机处理
    const shutdown = (signal: string) => {
      console.log(`\n[${signal}] 正在停止服务...`);
      server.close(() => {
        console.log('[提示] Web 服务已停止');
        process.exit(0);
      });

      // 强制退出（超过 5 秒未正常关闭）
      setTimeout(() => {
        console.error('[错误] 服务关闭超时，强制退出');
        process.exit(1);
      }, 5000);
    };

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
  });