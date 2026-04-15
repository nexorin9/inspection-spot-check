#!/usr/bin/env node

/**
 * 飞检异常信号主动巡查台账 - CLI 主入口
 * 支持 inspect、rules、export、version 等子命令
 */

import { Command } from 'commander';
import { inspectCommand } from './cli/commands/inspect';
import { rulesCommand } from './cli/commands/rules';
import { exportCommand } from './cli/commands/export';
import { serveCommand } from './cli/commands/serve';

// 版本信息
const VERSION = '1.0.0';
const DESCRIPTION = '飞检异常信号主动巡查台账 v1.0.0 - 以历年医保飞检案例中提炼的异常模式为规则模板，在医院日常运营数据中主动巡查同类信号，输出「自查清单 + 整改建议」';

const program = new Command();

// 程序信息
program
  .name('inspect')
  .description(DESCRIPTION)
  .version(VERSION, '-v, --version', '显示版本信息')
  .option('-d, --debug', '开启调试模式', false);

program
  .hook('preAction', (thisCommand) => {
    const opts = thisCommand.opts();
    if (opts.debug) {
      console.error('[DEBUG] 调试模式已开启');
    }
  });

// inspect 子命令 - 加载数据、执行检测、输出结果摘要、生成报告文件
program.addCommand(inspectCommand);

// rules 子命令 - 列出所有规则（id/name/severity/enabled）
program.addCommand(rulesCommand);

// export 子命令 - 触发检测并导出 CSV/JSON
program.addCommand(exportCommand);

// serve 子命令 - 启动 Web 服务
program.addCommand(serveCommand);

// 解析命令行参数
program.parse(process.argv);

// 显示帮助信息（如果没有任何命令）
if (!process.argv.slice(2).length) {
  program.outputHelp();
}
