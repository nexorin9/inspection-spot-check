/**
 * rules 子命令 - 列出所有规则（id/name/severity/enabled）
 */

import { Command } from 'commander';
import * as path from 'path';
import { RuleLibrary } from '../../domain/rule-library';
import { ViolationSeverity } from '../../domain/violation-severity';

/**
 * 获取严重级别显示标签
 */
function getSeverityDisplay(severity: ViolationSeverity): string {
  switch (severity) {
    case ViolationSeverity.CRITICAL:
      return '\x1b[31mCRITICAL\x1b[0m'; // 红色
    case ViolationSeverity.WARNING:
      return '\x1b[33mWARNING\x1b[0m';  // 黄色
    case ViolationSeverity.INFO:
      return '\x1b[36mINFO\x1b[0m';      // 青色
    default:
      return 'UNKNOWN';
  }
}

/**
 * 获取严重级别数字
 */
function getSeverityValue(severity: ViolationSeverity): number {
  switch (severity) {
    case ViolationSeverity.CRITICAL:
      return 1;
    case ViolationSeverity.WARNING:
      return 2;
    case ViolationSeverity.INFO:
      return 3;
    default:
      return 0;
  }
}

export const rulesCommand = new Command('rules')
  .description('查看和管理规则库（列出、查看详情、添加、启用/禁用规则）')
  .addHelpCommand('list', '列出所有规则')
  .action(() => {
    // 默认显示帮助
    rulesCommand.outputHelp();
  });

// rules list 子命令
rulesCommand
  .command('list')
  .description('列出所有规则（id/name/severity/enabled）')
  .option('-e, --enabled-only', '只显示已启用的规则', false)
  .option('-s, --severity <level>', '按严重级别过滤: CRITICAL, WARNING, INFO', '')
  .action(async (options) => {
    try {
      const ruleLibrary = new RuleLibrary();
      await ruleLibrary.load();

      let rules = options.enabledOnly
        ? ruleLibrary.getEnabledRules()
        : ruleLibrary.listRules();

      // 按严重级别过滤
      if (options.severity) {
        const sev = options.severity.toUpperCase();
        if (sev === 'CRITICAL' || sev === 'C') {
          rules = rules.filter(r => r.severity === ViolationSeverity.CRITICAL);
        } else if (sev === 'WARNING' || sev === 'W') {
          rules = rules.filter(r => r.severity === ViolationSeverity.WARNING);
        } else if (sev === 'INFO' || sev === 'I') {
          rules = rules.filter(r => r.severity === ViolationSeverity.INFO);
        }
      }

      // 按严重级别排序（CRITICAL 优先）
      rules.sort((a, b) => getSeverityValue(a.severity) - getSeverityValue(b.severity));

      console.log('\n========== 规则库列表 ==========\n');
      console.log(`共 ${rules.length} 条规则\n`);

      // 表头
      console.log(
        `${'规则ID'.padEnd(10)}${'规则名称'.padEnd(20)}${'严重级别'.padEnd(12)}${'启用状态'.padEnd(10)}${'描述'}`
      );
      console.log('─'.repeat(100));

      for (const rule of rules) {
        const sevLabel = ViolationSeverity[rule.severity];
        const sevDisplay = getSeverityDisplay(rule.severity);
        const enabled = rule.enabled ? '\x1b[32m✓ 启用\x1b[0m' : '\x1b[90m✗ 禁用\x1b[0m';
        console.log(
          `${rule.id.padEnd(10)}${(rule.name || rule.id).padEnd(20)}${sevDisplay.padEnd(12)}${enabled.padEnd(10)}${rule.description || ''}`
        );
      }

      console.log('');
    } catch (error) {
      console.error('\n[错误] 加载规则库失败:', (error as Error).message);
      process.exit(1);
    }
  });

// rules view 子命令 - 查看单条规则详情
rulesCommand
  .command('view <ruleId>')
  .description('查看单条规则的完整定义')
  .action(async (ruleId) => {
    try {
      const ruleLibrary = new RuleLibrary();
      await ruleLibrary.load();

      const rule = ruleLibrary.getRule(ruleId);
      if (!rule) {
        console.error(`\n[错误] 规则 ${ruleId} 不存在\n`);
        process.exit(1);
      }

      console.log('\n========== 规则详情 ==========\n');
      console.log(`规则ID:    ${rule.id}`);
      console.log(`规则名称:  ${rule.name}`);
      console.log(`严重级别:  ${getSeverityDisplay(rule.severity)}`);
      console.log(`启用状态:  ${rule.enabled ? '启用' : '禁用'}`);
      console.log(`版本:      ${rule.version || '1.0.0'}`);
      console.log(`\n描述:\n  ${rule.description || '无'}`);
      console.log(`\n条件:\n  ${JSON.stringify(rule.condition, null, 2).split('\n').join('\n  ')}`);

      if (rule.createdAt) {
        console.log(`\n创建时间:  ${rule.createdAt}`);
      }
      if (rule.updatedAt) {
        console.log(`更新时间:  ${rule.updatedAt}`);
      }
      console.log('');
    } catch (error) {
      console.error('\n[错误] 加载规则库失败:', (error as Error).message);
      process.exit(1);
    }
  });

// rules enable 子命令
rulesCommand
  .command('enable <ruleId>')
  .description('启用指定规则')
  .action(async (ruleId) => {
    try {
      const ruleLibrary = new RuleLibrary();
      await ruleLibrary.load();

      const success = ruleLibrary.setRuleEnabled(ruleId, true);
      if (!success) {
        console.error(`\n[错误] 规则 ${ruleId} 不存在\n`);
        process.exit(1);
      }

      await ruleLibrary.save();
      console.log(`\n[成功] 规则 ${ruleId} 已启用\n`);
    } catch (error) {
      console.error('\n[错误] 操作失败:', (error as Error).message);
      process.exit(1);
    }
  });

// rules disable 子命令
rulesCommand
  .command('disable <ruleId>')
  .description('禁用指定规则')
  .action(async (ruleId) => {
    try {
      const ruleLibrary = new RuleLibrary();
      await ruleLibrary.load();

      const success = ruleLibrary.setRuleEnabled(ruleId, false);
      if (!success) {
        console.error(`\n[错误] 规则 ${ruleId} 不存在\n`);
        process.exit(1);
      }

      await ruleLibrary.save();
      console.log(`\n[成功] 规则 ${ruleId} 已禁用\n`);
    } catch (error) {
      console.error('\n[错误] 操作失败:', (error as Error).message);
      process.exit(1);
    }
  });

// rules delete 子命令 - 删除规则
rulesCommand
  .command('delete <ruleId>')
  .description('删除指定规则')
  .action(async (ruleId) => {
    try {
      const ruleLibrary = new RuleLibrary();
      await ruleLibrary.load();

      const rule = ruleLibrary.getRule(ruleId);
      if (!rule) {
        console.error(`\n[错误] 规则 ${ruleId} 不存在\n`);
        process.exit(1);
      }

      const success = ruleLibrary.deleteRule(ruleId);
      if (!success) {
        console.error(`\n[错误] 删除规则 ${ruleId} 失败\n`);
        process.exit(1);
      }

      await ruleLibrary.save();
      console.log(`\n[成功] 规则 ${ruleId} (${rule.name}) 已删除\n`);
    } catch (error) {
      console.error('\n[错误] 操作失败:', (error as Error).message);
      process.exit(1);
    }
  });

// rules update 子命令 - 从 JSON 文件更新规则
rulesCommand
  .command('update <ruleId> <updateFile>')
  .description('从 JSON 文件更新规则内容')
  .action(async (ruleId, updateFile) => {
    try {
      const fs = await import('fs');
      const rulePath = path.isAbsolute(updateFile)
        ? updateFile
        : path.resolve(process.cwd(), updateFile);

      if (!fs.existsSync(rulePath)) {
        console.error(`\n[错误] 更新文件不存在: ${rulePath}\n`);
        process.exit(1);
      }

      const content = fs.readFileSync(rulePath, 'utf-8');
      const updates = JSON.parse(content);

      // 禁止通过 update 修改 id
      if (updates.id && updates.id !== ruleId) {
        console.error('\n[错误] 禁止通过 update 修改规则 ID\n');
        process.exit(1);
      }

      const ruleLibrary = new RuleLibrary();
      await ruleLibrary.load();

      const existingRule = ruleLibrary.getRule(ruleId);
      if (!existingRule) {
        console.error(`\n[错误] 规则 ${ruleId} 不存在\n`);
        process.exit(1);
      }

      const success = ruleLibrary.updateRule(ruleId, updates);
      if (!success) {
        console.error(`\n[错误] 更新规则 ${ruleId} 失败\n`);
        process.exit(1);
      }

      await ruleLibrary.save();
      console.log(`\n[成功] 规则 ${ruleId} 已更新\n`);
    } catch (error) {
      console.error('\n[错误] 操作失败:', (error as Error).message);
      process.exit(1);
    }
  });

// rules add 子命令 - 从 JSON 文件添加规则
rulesCommand
  .command('add <ruleFile>')
  .description('从 JSON 文件添加新规则')
  .action(async (ruleFile) => {
    try {
      const fs = await import('fs');
      const rulePath = path.isAbsolute(ruleFile)
        ? ruleFile
        : path.resolve(process.cwd(), ruleFile);

      if (!fs.existsSync(rulePath)) {
        console.error(`\n[错误] 规则文件不存在: ${rulePath}\n`);
        process.exit(1);
      }

      const content = fs.readFileSync(rulePath, 'utf-8');
      const rule = JSON.parse(content);

      // 验证规则格式
      if (!rule.id || !rule.name) {
        console.error('\n[错误] 规则文件格式错误：必须包含 id 和 name 字段\n');
        process.exit(1);
      }

      const ruleLibrary = new RuleLibrary();
      await ruleLibrary.load();

      if (ruleLibrary.getRule(rule.id)) {
        console.error(`\n[错误] 规则 ${rule.id} 已存在\n`);
        process.exit(1);
      }

      ruleLibrary.addRule(rule);
      await ruleLibrary.save();

      console.log(`\n[成功] 规则 ${rule.id} (${rule.name}) 已添加\n`);
    } catch (error) {
      console.error('\n[错误] 添加规则失败:', (error as Error).message);
      process.exit(1);
    }
  });
