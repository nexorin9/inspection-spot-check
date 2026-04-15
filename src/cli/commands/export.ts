/**
 * export 子命令 - 触发检测并导出 CSV/JSON
 */

import { Command } from 'commander';
import * as path from 'path';
import * as fs from 'fs';
import { DataLoaderService } from '../../data/data-loader-service';
import { RuleLibrary } from '../../domain/rule-library';
import { DetectionCoordinator, InspectionTask } from '../../detectors/coordinator';
import { ViolationSeverity } from '../../domain/violation-severity';
import { CsvExporter } from '../../output/csv-exporter';

/**
 * 生成整改建议
 */
function generateRemedySuggestion(ruleId: string, severity: ViolationSeverity): string {
  const sevText = severity === ViolationSeverity.CRITICAL ? '严重' : '警告';
  switch (ruleId) {
    case 'b01': // 挂床
      return `此为${sevText}异常，建议立即核查患者住院真实性，完善护理记录和查房制度`;
    case 'b02': // 分解住院
      return `此为${sevText}异常，建议核查科室均次费用指标，加强住院计费审核`;
    case 'b03': // 药品虚记
      return `此为${sevText}异常，建议核查药房发药记录与计费记录，确保账物相符`;
    case 'b04': // 串换项目
      return `此为${sevText}异常，建议核查耗材采购和使用记录，规范耗材管理`;
    case 'b05': // 超限用药
      return `此为${sevText}异常，建议核查医嘱与医保药品限制条件，加强合理用药审核`;
    default:
      return `此为${sevText}异常，建议进一步核查并采取相应整改措施`;
  }
}

/**
 * 生成 JSON 导出内容
 */
function generateJsonContent(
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
      metadata?: Record<string, unknown>;
    }[];
    summary: {
      totalViolations: number;
      bySeverity: { critical: number; warning: number; info: number };
      byRuleType: Record<string, { count: number; percentage: number; ruleName: string }>;
      byDepartment: Record<string, number>;
      engineDurations: Record<string, number>;
    };
  },
  options: {
    hospitalName?: string;
    inspectorName?: string;
    reportNo?: string;
  }
): Record<string, unknown> {
  return {
    metadata: {
      reportId: result.id,
      generatedAt: result.timestamp,
      hospitalName: options.hospitalName || '示例医院',
      inspectorName: options.inspectorName || '系统管理员',
      reportNo: options.reportNo || '',
      version: '1.0.0',
    },
    summary: {
      totalViolations: result.summary.totalViolations,
      bySeverity: result.summary.bySeverity,
      byRuleType: Object.entries(result.summary.byRuleType).map(([ruleId, stats]) => ({
        ruleId,
        ruleName: stats.ruleName,
        count: stats.count,
        percentage: stats.percentage,
      })),
      byDepartment: result.summary.byDepartment,
      engineDurations: result.summary.engineDurations,
    },
    violations: result.allViolations.map((v, i) => ({
      index: i + 1,
      ruleId: v.ruleId,
      ruleName: v.ruleName || v.ruleId,
      severity: ViolationSeverity[v.severity],
      patientId: v.patientId,
      department: v.department || '',
      recordDate: v.recordDate,
      detail: v.detail,
      remedySuggestion: generateRemedySuggestion(v.ruleId, v.severity),
      metadata: v.metadata || {},
    })),
  };
}

export const exportCommand = new Command('export')
  .description('触发检测并导出结果（CSV/JSON格式）')
  .requiredOption('-d, --data-path <path>', '数据文件或目录路径')
  .requiredOption('-o, --output <path>', '输出文件路径')
  .requiredOption('-f, --format <format>', '导出格式: csv, json', 'csv')
  .option('-r, --rules-config <path>', '规则库配置文件路径', './config/rules/default-rules.json')
  .option('--min-level <level>', '最小严重级别过滤: CRITICAL, WARNING, INFO', 'INFO')
  .option('--hospital-name <name>', '医院名称（报告元信息）', '示例医院')
  .option('--inspector-name <name>', '自查负责人（报告元信息）', '系统管理员')
  .option('--report-no <no>', '报告编号（报告元信息）', '')
  .action(async (options) => {
    try {
      console.log('========== 飞检异常信号导出工具 ==========\n');
      console.log(`数据路径: ${options.dataPath}`);
      console.log(`输出文件: ${options.output}`);
      console.log(`导出格式: ${options.format}`);

      // 加载规则库
      console.log('\n[1/3] 加载规则库...');
      const ruleLibrary = new RuleLibrary(
        path.isAbsolute(options.rulesConfig)
          ? options.rulesConfig
          : path.resolve(process.cwd(), options.rulesConfig)
      );
      await ruleLibrary.load();
      console.log(`已加载 ${ruleLibrary.listRules().length} 条规则`);

      // 加载数据
      console.log('\n[2/3] 加载数据文件...');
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
      console.log('\n[3/3] 执行异常检测...');
      let minSeverity: ViolationSeverity | undefined;
      const levelMap: Record<string, ViolationSeverity> = {
        'CRITICAL': ViolationSeverity.CRITICAL,
        'C': ViolationSeverity.CRITICAL,
        '1': ViolationSeverity.CRITICAL,
        'WARNING': ViolationSeverity.WARNING,
        'W': ViolationSeverity.WARNING,
        '2': ViolationSeverity.WARNING,
        'INFO': ViolationSeverity.INFO,
        'I': ViolationSeverity.INFO,
        '3': ViolationSeverity.INFO,
      };
      minSeverity = levelMap[options.minLevel?.toUpperCase()];

      const coordinator = new DetectionCoordinator(
        { parallel: true, enableAllRules: true, minSeverity },
        ruleLibrary
      );
      const result = await coordinator.inspect(tasks);

      console.log(`检测完成，发现 ${result.allViolations.length} 条异常记录`);

      // 导出
      const outputPath = path.resolve(process.cwd(), options.output);
      const outputDir = path.dirname(outputPath);
      if (!fs.existsSync(outputDir)) {
        fs.mkdirSync(outputDir, { recursive: true });
      }

      if (options.format === 'csv') {
        // 使用 CsvExporter 类进行流式导出
        const exporter = new CsvExporter({ outputPath, bom: true });
        await exporter.export(result.allViolations);
        console.log(`\n[成功] CSV 报告已导出: ${outputPath}`);
      } else if (options.format === 'json') {
        const jsonContent = JSON.stringify(
          generateJsonContent(result, options),
          null,
          2
        );
        fs.writeFileSync(outputPath, jsonContent, 'utf-8');
        console.log(`\n[成功] JSON 报告已导出: ${outputPath}`);
      } else {
        console.error(`\n[错误] 不支持的导出格式: ${options.format}`);
        process.exit(1);
      }

      console.log('\n========== 导出完成 ==========');
    } catch (error) {
      console.error('\n[错误] 导出失败:', (error as Error).message);
      if (process.env.DEBUG) {
        console.error((error as Error).stack);
      }
      process.exit(1);
    }
  });
