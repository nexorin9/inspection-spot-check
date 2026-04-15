/**
 * inspect 子命令 - 加载数据、执行检测、输出结果摘要、生成报告文件
 */

import { Command } from 'commander';
import * as path from 'path';
import * as fs from 'fs';
import { DataLoaderService } from '../../data/data-loader-service';
import { RuleLibrary } from '../../domain/rule-library';
import { DetectionCoordinator, InspectionTask } from '../../detectors/coordinator';
import { ViolationSeverity } from '../../domain/violation-severity';
import { runInteractiveMode, executeInteractiveInspection } from './interactive';
import { HtmlReportGenerator, createOverviewData } from '../../output';
import { ReportMetaData, createDefaultReportMetaData } from '../../domain/report-metadata';
const VERSION = '1.0.0';

/**
 * 解析严重级别字符串
 */
function parseSeverity(level?: string): ViolationSeverity | undefined {
  if (!level) return undefined;
  switch (level.toUpperCase()) {
    case 'CRITICAL':
    case 'C':
    case '1':
      return ViolationSeverity.CRITICAL;
    case 'WARNING':
    case 'W':
    case '2':
      return ViolationSeverity.WARNING;
    case 'INFO':
    case 'I':
    case '3':
      return ViolationSeverity.INFO;
    default:
      return undefined;
  }
}

/**
 * 打印巡查结果摘要
 */
function printSummary(result: {
  totalViolations: number;
  bySeverity: { critical: number; warning: number; info: number };
  byRuleType: Record<string, { count: number; percentage: number; ruleName: string }>;
  byDepartment: Record<string, number>;
  engineDurations: Record<string, number>;
}): void {
  console.log('\n========== 巡查结果摘要 ==========\n');
  console.log(`总异常数: ${result.totalViolations}`);
  console.log('\n按严重级别:');
  console.log(`  CRITICAL (严重): ${result.bySeverity.critical}`);
  console.log(`  WARNING (警告): ${result.bySeverity.warning}`);
  console.log(`  INFO (提示): ${result.bySeverity.info}`);

  console.log('\n按规则类型:');
  for (const [ruleId, stats] of Object.entries(result.byRuleType)) {
    console.log(`  ${stats.ruleName} (${ruleId}): ${stats.count} (${stats.percentage.toFixed(1)}%)`);
  }

  if (Object.keys(result.byDepartment).length > 0) {
    console.log('\n按科室分布:');
    for (const [dept, count] of Object.entries(result.byDepartment)) {
      console.log(`  ${dept}: ${count}`);
    }
  }

  console.log('\n检测引擎耗时:');
  for (const [engine, duration] of Object.entries(result.engineDurations)) {
    console.log(`  ${engine}: ${duration}ms`);
  }
}

export const inspectCommand = new Command('inspect')
  .description('加载数据文件，执行飞检异常检测，输出结果摘要和报告文件')
  .option('-d, --data-path <path>', '数据文件或目录路径', './data')
  .option('-r, --rules-config <path>', '规则库配置文件路径', './config/rules/default-rules.json')
  .option('-o, --output <path>', '输出报告文件路径（HTML格式）', './output/report.html')
  .option('-f, --format <format>', '输出格式: html, json, csv', 'html')
  .option('--min-level <level>', '最小严重级别过滤: CRITICAL, WARNING, INFO', 'INFO')
  .option('--parallel', '并行执行检测引擎（默认开启）', true)
  .option('--sequential', '顺序执行检测引擎', false)
  .option('--hospital-name <name>', '医院名称（报告元信息）', '示例医院')
  .option('--inspector-name <name>', '自查负责人（报告元信息）', '系统管理员')
  .option('--report-no <no>', '报告编号（报告元信息）', '')
  .option('--interactive', '启用交互式问答模式', false)
  .action(async (options) => {
    // 如果启用了交互式模式，则进入交互式问答流程
    if (options.interactive) {
      try {
        const config = await runInteractiveMode();
        if (config) {
          await executeInteractiveInspection(config);
        } else {
          console.log('已取消交互式巡查');
          process.exit(0);
        }
        return;
      } catch (error) {
        console.error('\n[错误] 交互式巡查执行失败:', (error as Error).message);
        if ((error as Error).stack && process.env.DEBUG) {
          console.error((error as Error).stack);
        }
        process.exit(1);
      }
    }

    try {
      console.log('========== 飞检异常信号主动巡查台账 ==========\n');
      console.log(`版本: ${VERSION}`);
      console.log(`数据路径: ${options.dataPath}`);
      console.log(`规则配置: ${options.rulesConfig}`);
      console.log(`输出格式: ${options.format}`);
      console.log('');

      // 加载规则库
      console.log('[1/4] 加载规则库...');
      const ruleLibrary = new RuleLibrary(
        path.isAbsolute(options.rulesConfig)
          ? options.rulesConfig
          : path.resolve(process.cwd(), options.rulesConfig)
      );
      await ruleLibrary.load();
      const rules = ruleLibrary.listRules();
      console.log(`已加载 ${rules.length} 条规则\n`);

      // 加载数据
      console.log('[2/4] 加载数据文件...');
      const dataLoader = new DataLoaderService();
      const dataPath = path.resolve(process.cwd(), options.dataPath);

      let loadedData;
      const stat = fs.statSync(dataPath);
      if (stat.isDirectory()) {
        loadedData = await dataLoader.loadDirectory(dataPath);
        console.log(`已加载 ${loadedData.length} 个数据文件`);
      } else {
        loadedData = [await dataLoader.load(dataPath)];
        console.log(`已加载 1 个数据文件`);
      }

      // 打印数据概览
      for (const data of loadedData) {
        console.log(`  - ${path.basename(data.filePath)}: ${data.rowCount} 条记录`);
      }
      console.log('');

      // 准备检测任务
      const tasks: InspectionTask[] = [];
      for (const data of loadedData) {
        // 根据文件名推断数据类型
        const fileName = path.basename(data.filePath).toLowerCase();
        let dataType: InspectionTask['dataType'] = 'hospitalization';

        if (fileName.includes('drug') || fileName.includes('药品')) {
          dataType = 'drug_billing';
        } else if (fileName.includes('material') || fileName.includes('耗材')) {
          dataType = 'material';
        } else if (fileName.includes('order') || fileName.includes('医嘱')) {
          dataType = 'medical_order';
        } else if (fileName.includes('diagnos') || fileName.includes('诊断')) {
          dataType = 'diagnosis';
        }

        tasks.push({
          dataType,
          records: data.records,
          mappedRecords: data.mappedRecords,
        });
      }

      // 执行检测
      console.log('[3/4] 执行异常检测...');
      const minSeverity = parseSeverity(options.minLevel);
      const coordinatorConfig = {
        parallel: !options.sequential,
        enableAllRules: true,
        minSeverity,
      };

      const coordinator = new DetectionCoordinator(coordinatorConfig, ruleLibrary);
      const result = await coordinator.inspect(tasks);

      console.log(`检测完成，发现 ${result.allViolations.length} 条异常记录`);
      console.log(`总耗时: ${result.totalDuration}ms\n`);

      // 打印摘要
      printSummary(result.summary);

      // 生成报告
      console.log('\n[4/4] 生成报告文件...');
      const outputPath = path.resolve(process.cwd(), options.output);
      const outputDir = path.dirname(outputPath);
      if (!fs.existsSync(outputDir)) {
        fs.mkdirSync(outputDir, { recursive: true });
      }

      if (options.format === 'html') {
        // 构建报告元数据
        const defaultMeta = createDefaultReportMetaData();
        const reportMetaData: ReportMetaData = {
          hospitalName: (options['hospitalName'] as string) || defaultMeta.hospitalName,
          inspectorName: (options['inspectorName'] as string) || defaultMeta.inspectorName,
          inspectDate: defaultMeta.inspectDate,
          reportNo: (options['reportNo'] as string) || undefined,
          version: defaultMeta.version,
        };

        // 构建概览数据
        const overviewData = createOverviewData(
          result.summary,
          reportMetaData,
          result.timestamp,
          result.totalDuration
        );

        // 使用 HtmlReportGenerator 生成报告
        const generator = new HtmlReportGenerator(outputPath);
        await generator.generateReport(overviewData, result.allViolations);
        console.log(`HTML 报告已生成: ${outputPath}`);
      } else if (options.format === 'json') {
        const jsonContent = JSON.stringify(result, null, 2);
        fs.writeFileSync(outputPath.replace('.html', '.json'), jsonContent, 'utf-8');
        console.log(`JSON 报告已生成: ${outputPath.replace('.html', '.json')}`);
      } else if (options.format === 'csv') {
        const csvContent = generateCsvReport(result);
        fs.writeFileSync(outputPath.replace('.html', '.csv'), '\ufeff' + csvContent, 'utf-8');
        console.log(`CSV 报告已生成: ${outputPath.replace('.html', '.csv')}`);
      }

      console.log('\n========== 巡查完成 ==========');
      console.log(`报告文件: ${outputPath}`);
    } catch (error) {
      console.error('\n[错误] 巡查执行失败:', (error as Error).message);
      if ((error as Error).stack && process.env.DEBUG) {
        console.error((error as Error).stack);
      }
      process.exit(1);
    }
  });

/**
 * 生成简单的 HTML 报告
 */
function generateSimpleHtmlReport(
  result: {
    id: string;
    timestamp: string;
    allViolations: { ruleId: string; ruleName?: string; patientId: string; recordDate: string; department?: string; severity: ViolationSeverity; detail: string }[];
    summary: { totalViolations: number; bySeverity: { critical: number; warning: number; info: number } };
  },
  options: Record<string, unknown>
): string {
  const severityLabels: Record<number, string> = {
    [ViolationSeverity.CRITICAL]: 'CRITICAL',
    [ViolationSeverity.WARNING]: 'WARNING',
    [ViolationSeverity.INFO]: 'INFO',
  };

  const severityColors: Record<number, string> = {
    [ViolationSeverity.CRITICAL]: '#dc3545',
    [ViolationSeverity.WARNING]: '#ffc107',
    [ViolationSeverity.INFO]: '#17a2b8',
  };

  const rows = result.allViolations.map((v, i) => `
    <tr style="background-color: ${severityColors[v.severity]}20">
      <td>${i + 1}</td>
      <td>${v.ruleId}</td>
      <td>${v.ruleName || v.ruleId}</td>
      <td style="color: ${severityColors[v.severity]}; font-weight: bold;">${severityLabels[v.severity]}</td>
      <td>${v.patientId}</td>
      <td>${v.department || '-'}</td>
      <td>${v.recordDate}</td>
      <td>${v.detail}</td>
    </tr>
  `).join('');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>飞检异常信号巡查报告</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; margin: 20px; background: #f5f5f5; }
    .container { max-width: 1400px; margin: 0 auto; background: white; padding: 30px; border-radius: 8px; box-shadow: 0 2px 10px rgba(0,0,0,0.1); }
    h1 { color: #333; border-bottom: 3px solid #007bff; padding-bottom: 15px; }
    .meta { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 15px; margin: 20px 0; padding: 15px; background: #f8f9fa; border-radius: 5px; }
    .meta-item { margin: 0; }
    .meta-item strong { display: block; color: #666; font-size: 12px; }
    .summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 15px; margin: 20px 0; }
    .summary-card { padding: 20px; border-radius: 8px; text-align: center; }
    .summary-card.critical { background: linear-gradient(135deg, #dc3545, #c82333); color: white; }
    .summary-card.warning { background: linear-gradient(135deg, #ffc107, #e0a800); color: #333; }
    .summary-card.info { background: linear-gradient(135deg, #17a2b8, #138496); color: white; }
    .summary-card.total { background: linear-gradient(135deg, #007bff, #0056b3); color: white; }
    .summary-card h3 { margin: 0 0 10px 0; font-size: 14px; opacity: 0.9; }
    .summary-card p { margin: 0; font-size: 28px; font-weight: bold; }
    table { width: 100%; border-collapse: collapse; margin-top: 20px; }
    th { background: #007bff; color: white; padding: 12px 8px; text-align: left; font-size: 14px; }
    td { padding: 10px 8px; border-bottom: 1px solid #dee2e6; font-size: 13px; }
    tr:hover { background: #f8f9fa; }
    .footer { margin-top: 30px; text-align: center; color: #666; font-size: 12px; }
  </style>
</head>
<body>
  <div class="container">
    <h1>飞检异常信号巡查报告</h1>
    <div class="meta">
      <p class="meta-item"><strong>报告编号</strong>${result.id}</p>
      <p class="meta-item"><strong>巡查时间</strong>${new Date(result.timestamp).toLocaleString('zh-CN')}</p>
      <p class="meta-item"><strong>医院名称</strong>${options['hospitalName'] || '示例医院'}</p>
      <p class="meta-item"><strong>自查负责人</strong>${options['inspectorName'] || '系统管理员'}</p>
    </div>
    <div class="summary">
      <div class="summary-card total">
        <h3>总异常数</h3>
        <p>${result.summary.totalViolations}</p>
      </div>
      <div class="summary-card critical">
        <h3>严重 (CRITICAL)</h3>
        <p>${result.summary.bySeverity.critical}</p>
      </div>
      <div class="summary-card warning">
        <h3>警告 (WARNING)</h3>
        <p>${result.summary.bySeverity.warning}</p>
      </div>
      <div class="summary-card info">
        <h3>提示 (INFO)</h3>
        <p>${result.summary.bySeverity.info}</p>
      </div>
    </div>
    <h2>异常明细</h2>
    <table>
      <thead>
        <tr>
          <th>序号</th>
          <th>规则ID</th>
          <th>规则名称</th>
          <th>严重级别</th>
          <th>患者ID</th>
          <th>科室</th>
          <th>日期</th>
          <th>详情</th>
        </tr>
      </thead>
      <tbody>
        ${rows || '<tr><td colspan="8" style="text-align:center;">未发现异常记录</td></tr>'}
      </tbody>
    </table>
    <div class="footer">
      <p>飞检异常信号主动巡查台账 v1.0.0 | 生成时间: ${new Date().toLocaleString('zh-CN')}</p>
    </div>
  </div>
</body>
</html>`;
}

/**
 * 生成 CSV 报告
 */
function generateCsvReport(
  result: {
    allViolations: { ruleId: string; ruleName?: string; patientId: string; recordDate: string; department?: string; severity: ViolationSeverity; detail: string }[];
  }
): string {
  const headers = ['序号', '规则ID', '规则名称', '严重级别', '患者ID', '科室', '日期', '详情'];
  const rows = result.allViolations.map((v, i) => [
    i + 1,
    v.ruleId,
    v.ruleName || v.ruleId,
    ViolationSeverity[v.severity],
    v.patientId,
    v.department || '',
    v.recordDate,
    `"${(v.detail || '').replace(/"/g, '""')}"`,
  ]);

  return [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
}
