/**
 * 交互式问答模式 - 通过 inquirer 引导用户完成巡查任务配置
 */

import inquirer from 'inquirer';
import * as path from 'path';
import * as fs from 'fs';
import { RuleLibrary } from '../../domain/rule-library';
import { DataLoaderService } from '../../data/data-loader-service';
import { DetectionCoordinator, InspectionTask } from '../../detectors/coordinator';
import { ViolationSeverity } from '../../domain/violation-severity';
import { RuleModel } from '../../domain/rule-model';

/**
 * 交互式巡查配置
 */
export interface InteractiveConfig {
  dataPath: string;
  rulesConfig: string;
  output: string;
  format: 'html' | 'json' | 'csv';
  hospitalName: string;
  inspectorName: string;
  reportNo: string;
  selectedRules: string[];
  minLevel: ViolationSeverity;
  parallel: boolean;
  thresholds: {
    toleranceFactor: number;
    daysThreshold: number;
    costThreshold: number;
  };
}

/**
 * 执行交互式问答模式
 */
export async function runInteractiveMode(): Promise<InteractiveConfig | null> {
  console.log('\n========== 飞检异常信号主动巡查台账 - 交互式模式 ==========\n');
  console.log('欢迎使用交互式巡查向导，请根据提示完成配置...\n');

  try {
    // Step 1: 询问数据路径
    const dataPathAnswer = await inquirer.prompt([
      {
        type: 'input',
        name: 'dataPath',
        message: '请输入数据文件或目录路径:',
        default: './data',
        validate: (input: string) => {
          const resolved = path.resolve(process.cwd(), input);
          if (!fs.existsSync(resolved)) {
            return `路径不存在: ${resolved}`;
          }
          return true;
        },
      },
    ]);

    // Step 2: 询问规则配置路径
    const rulesConfigAnswer = await inquirer.prompt([
      {
        type: 'input',
        name: 'rulesConfig',
        message: '请输入规则库配置文件路径:',
        default: './config/rules/default-rules.json',
      },
    ]);

    // Step 3: 加载规则库并询问选择哪些检测器
    const ruleLibrary = new RuleLibrary(
      path.isAbsolute(rulesConfigAnswer.rulesConfig)
        ? rulesConfigAnswer.rulesConfig
        : path.resolve(process.cwd(), rulesConfigAnswer.rulesConfig)
    );
    await ruleLibrary.load();
    const allRules = ruleLibrary.listRules();

    const ruleChoices = allRules.map((rule: RuleModel) => ({
      name: `[${ViolationSeverity[rule.severity]}] ${rule.id} - ${rule.name}`,
      value: rule.id,
      checked: rule.enabled,
    }));

    const rulesAnswer = await inquirer.prompt([
      {
        type: 'checkbox',
        name: 'selectedRules',
        message: '请选择要启用的检测器（可多选）:',
        choices: ruleChoices,
        validate: (input: string[]) => {
          if (input.length === 0) {
            return '请至少选择一个检测器';
          }
          return true;
        },
      },
    ]);

    // Step 4: 询问阈值自定义
    const thresholdsAnswer = await inquirer.prompt([
      {
        type: 'number',
        name: 'toleranceFactor',
        message: '药品虚记容差系数（默认 1.05，允许 5% 损耗）:',
        default: 1.05,
        validate: (input: number) => input > 0,
      },
      {
        type: 'number',
        name: 'daysThreshold',
        message: '挂床检测天数阈值（默认 3 天）:',
        default: 3,
        validate: (input: number) => input > 0,
      },
      {
        type: 'number',
        name: 'costThreshold',
        message: '分解住院费用倍数阈值（默认 1.5 倍）:',
        default: 1.5,
        validate: (input: number) => input > 0,
      },
    ]);

    // Step 5: 询问输出格式
    const formatAnswer = await inquirer.prompt([
      {
        type: 'list',
        name: 'format',
        message: '请选择输出报告格式:',
        choices: [
          { name: 'HTML 报告（可交互图表）', value: 'html' },
          { name: 'JSON 数据（便于系统对接）', value: 'json' },
          { name: 'CSV 清单（便于Excel编辑）', value: 'csv' },
        ],
        default: 'html',
      },
    ]);

    // Step 6: 询问报告元信息
    const metaAnswer = await inquirer.prompt([
      {
        type: 'input',
        name: 'hospitalName',
        message: '请输入医院名称:',
        default: '示例医院',
      },
      {
        type: 'input',
        name: 'inspectorName',
        message: '请输入自查负责人姓名:',
        default: '系统管理员',
      },
      {
        type: 'input',
        name: 'reportNo',
        message: '请输入报告编号（可选）:',
        default: '',
      },
    ]);

    // Step 7: 询问严重级别过滤
    const levelAnswer = await inquirer.prompt([
      {
        type: 'list',
        name: 'minLevel',
        message: '请选择最低严重级别（显示该级别及以上的异常）:',
        choices: [
          { name: '全部（INFO 及以上）', value: ViolationSeverity.INFO },
          { name: '警告及以上（WARNING 及以上）', value: ViolationSeverity.WARNING },
          { name: '仅严重（CRITICAL 仅显示）', value: ViolationSeverity.CRITICAL },
        ],
        default: ViolationSeverity.INFO,
      },
    ]);

    // Step 8: 询问执行模式
    const execModeAnswer = await inquirer.prompt([
      {
        type: 'list',
        name: 'parallel',
        message: '请选择检测引擎执行模式:',
        choices: [
          { name: '并行执行（速度快，建议大数据量时使用）', value: true },
          { name: '顺序执行（便于调试查看日志）', value: false },
        ],
        default: true,
      },
    ]);

    // Step 9: 询问输出路径
    const outputAnswer = await inquirer.prompt([
      {
        type: 'input',
        name: 'output',
        message: '请输入输出报告文件路径:',
        default: formatAnswer.format === 'html'
          ? './output/report.html'
          : formatAnswer.format === 'json'
            ? './output/report.json'
            : './output/report.csv',
      },
    ]);

    // 组合配置
    const config: InteractiveConfig = {
      dataPath: dataPathAnswer.dataPath,
      rulesConfig: rulesConfigAnswer.rulesConfig,
      output: outputAnswer.output,
      format: formatAnswer.format,
      hospitalName: metaAnswer.hospitalName,
      inspectorName: metaAnswer.inspectorName,
      reportNo: metaAnswer.reportNo,
      selectedRules: rulesAnswer.selectedRules,
      minLevel: levelAnswer.minLevel,
      parallel: execModeAnswer.parallel,
      thresholds: {
        toleranceFactor: thresholdsAnswer.toleranceFactor,
        daysThreshold: thresholdsAnswer.daysThreshold,
        costThreshold: thresholdsAnswer.costThreshold,
      },
    };

    console.log('\n========== 配置完成，开始执行巡查... ==========\n');

    return config;
  } catch (error) {
    if ((error as Error).name === 'InquirerError') {
      console.log('\n交互式问答已取消');
      return null;
    }
    throw error;
  }
}

/**
 * 根据交互式配置执行巡查
 */
export async function executeInteractiveInspection(config: InteractiveConfig): Promise<void> {
  // 加载规则库
  console.log('[1/4] 加载规则库...');
  const ruleLibrary = new RuleLibrary(
    path.isAbsolute(config.rulesConfig)
      ? config.rulesConfig
      : path.resolve(process.cwd(), config.rulesConfig)
  );
  await ruleLibrary.load();

  // 根据选择启用/禁用规则
  const allRules = ruleLibrary.listRules();
  for (const rule of allRules) {
    const shouldEnable = config.selectedRules.includes(rule.id);
    ruleLibrary.setRuleEnabled(rule.id, shouldEnable);
  }
  const enabledRules = ruleLibrary.getEnabledRules();
  console.log(`已启用 ${enabledRules.length} 条规则: ${enabledRules.map(r => r.id).join(', ')}\n`);

  // 加载数据
  console.log('[2/4] 加载数据文件...');
  const dataLoader = new DataLoaderService();
  const dataPath = path.resolve(process.cwd(), config.dataPath);

  let loadedData;
  const stat = fs.statSync(dataPath);
  if (stat.isDirectory()) {
    loadedData = await dataLoader.loadDirectory(dataPath);
    console.log(`已加载 ${loadedData.length} 个数据文件`);
  } else {
    loadedData = [await dataLoader.load(dataPath)];
    console.log(`已加载 1 个数据文件`);
  }

  for (const data of loadedData) {
    console.log(`  - ${path.basename(data.filePath)}: ${data.rowCount} 条记录`);
  }
  console.log('');

  // 准备检测任务
  const tasks: InspectionTask[] = [];
  for (const data of loadedData) {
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
  const coordinatorConfig = {
    parallel: config.parallel,
    enableAllRules: false, // 使用自定义规则选择
    minSeverity: config.minLevel,
    enabledRuleIds: config.selectedRules,
  };

  const coordinator = new DetectionCoordinator(coordinatorConfig, ruleLibrary);
  const result = await coordinator.inspect(tasks);

  console.log(`检测完成，发现 ${result.allViolations.length} 条异常记录`);
  console.log(`总耗时: ${result.totalDuration}ms\n`);

  // 打印摘要
  printSummary(result.summary);

  // 生成报告
  console.log('\n[4/4] 生成报告文件...');
  const outputPath = path.resolve(process.cwd(), config.output);
  const outputDir = path.dirname(outputPath);
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  if (config.format === 'html') {
    const htmlContent = generateHtmlReport(result, config);
    fs.writeFileSync(outputPath, htmlContent, 'utf-8');
    console.log(`HTML 报告已生成: ${outputPath}`);
  } else if (config.format === 'json') {
    const jsonContent = JSON.stringify(result, null, 2);
    fs.writeFileSync(outputPath, jsonContent, 'utf-8');
    console.log(`JSON 报告已生成: ${outputPath}`);
  } else if (config.format === 'csv') {
    const csvContent = generateCsvReport(result);
    fs.writeFileSync(outputPath, '\ufeff' + csvContent, 'utf-8');
    console.log(`CSV 报告已生成: ${outputPath}`);
  }

  console.log('\n========== 交互式巡查完成 ==========');
  console.log(`报告文件: ${outputPath}`);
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
  console.log('========== 巡查结果摘要 ==========\n');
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

/**
 * 生成 HTML 报告
 */
function generateHtmlReport(
  result: {
    id: string;
    timestamp: string;
    allViolations: {
      ruleId: string;
      ruleName?: string;
      patientId: string;
      recordDate: string;
      department?: string;
      severity: ViolationSeverity;
      detail: string;
    }[];
    summary: { totalViolations: number; bySeverity: { critical: number; warning: number; info: number } };
  },
  config: InteractiveConfig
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
      <p class="meta-item"><strong>报告编号</strong>${config.reportNo || result.id}</p>
      <p class="meta-item"><strong>巡查时间</strong>${new Date(result.timestamp).toLocaleString('zh-CN')}</p>
      <p class="meta-item"><strong>医院名称</strong>${config.hospitalName}</p>
      <p class="meta-item"><strong>自查负责人</strong>${config.inspectorName}</p>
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
    allViolations: {
      ruleId: string;
      ruleName?: string;
      patientId: string;
      recordDate: string;
      department?: string;
      severity: ViolationSeverity;
      detail: string;
    }[];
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