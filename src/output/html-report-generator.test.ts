import { describe, it, expect, beforeEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { HtmlReportGenerator } from './html-report-generator';
import { ReportOverviewData } from './report-data-model';
import { RuleViolationRecord } from '../domain/rule-violation-record';
import { ViolationSeverity } from '../domain/violation-severity';

const testOutputDir = path.join(__dirname, 'test-reports');
const testOutputPath = path.join(testOutputDir, 'test-report.html');

describe('HtmlReportGenerator', () => {
  beforeEach(() => {
    // 确保测试输出目录存在
    if (!fs.existsSync(testOutputDir)) {
      fs.mkdirSync(testOutputDir, { recursive: true });
    }
  });

  it('should generate HTML report successfully', async () => {
    const generator = new HtmlReportGenerator(testOutputPath);

    // 准备测试数据
    const overviewData: ReportOverviewData = {
      meta: {
        hospitalName: '测试医院',
        inspectorName: '张三',
        inspectDate: '2024-01-15',
        reportNo: 'RPT-2024-001',
      },
      totalViolations: 5,
      bySeverity: { critical: 2, warning: 2, info: 1 },
      byRuleType: [
        { ruleId: 'b01', ruleName: '疑似挂床住院', count: 2, percentage: 40 },
        { ruleId: 'b02', ruleName: '疑似分解住院', count: 1, percentage: 20 },
        { ruleId: 'b03', ruleName: '疑似药品虚记', count: 2, percentage: 40 },
      ],
      byDepartment: [
        { department: '心内科', count: 2 },
        { department: '神经内科', count: 1 },
        { department: '呼吸内科', count: 2 },
      ],
      byDate: [],
      duration: 1234,
      timestamp: new Date().toISOString(),
    };

    const violations: RuleViolationRecord[] = [
      {
        id: 'V001',
        ruleId: 'b01',
        ruleName: '疑似挂床住院',
        patientId: 'P001',
        patientName: '李四',
        recordDate: '2024-01-10',
        department: '心内科',
        severity: ViolationSeverity.CRITICAL,
        detail: '患者出院后3天内以相似诊断再次入院',
        suggestion: '建议核实住院真实性',
      },
      {
        id: 'V002',
        ruleId: 'b02',
        ruleName: '疑似分解住院',
        patientId: 'P002',
        patientName: '王五',
        recordDate: '2024-01-12',
        department: '神经内科',
        severity: ViolationSeverity.WARNING,
        detail: '同次住院中途出院且短期内重新入院',
        suggestion: '建议核查费用分解情况',
      },
    ];

    // 生成报告
    const outputPath = await generator.generateReport(overviewData, violations);

    // 验证
    expect(fs.existsSync(outputPath)).toBe(true);
    const content = fs.readFileSync(outputPath, 'utf-8');

    // 验证包含关键内容
    expect(content).toContain('测试医院');
    expect(content).toContain('张三');
    expect(content).toContain('RPT-2024-001');
    expect(content).toContain('5'); // 总异常数
    expect(content).toContain('2'); // CRITICAL数量
    expect(content).toContain('疑似挂床住院');
    expect(content).toContain('P001');
    expect(content).toContain('心内科');

    // 验证ECharts配置存在
    expect(content).toContain('pie-chart');
    expect(content).toContain('bar-chart');
    expect(content).toContain('line-chart');
    expect(content).toContain('echarts.min.js');

    // 验证表格存在
    expect(content).toContain('violations-table');
  });

  it('should handle empty violations list', async () => {
    const generator = new HtmlReportGenerator(testOutputPath);

    const overviewData: ReportOverviewData = {
      meta: {
        hospitalName: '空报告测试医院',
        inspectorName: '测试员',
        inspectDate: '2024-01-15',
      },
      totalViolations: 0,
      bySeverity: { critical: 0, warning: 0, info: 0 },
      byRuleType: [],
      byDepartment: [],
      byDate: [],
      duration: 100,
      timestamp: new Date().toISOString(),
    };

    const outputPath = await generator.generateReport(overviewData, []);
    expect(fs.existsSync(outputPath)).toBe(true);

    const content = fs.readFileSync(outputPath, 'utf-8');
    expect(content).toContain('空报告测试医院');
    expect(content).toContain('暂无数据');
  });

  it('should set and get output path', () => {
    const generator = new HtmlReportGenerator('/initial/path.html');
    const newPath = '/custom/path/report.html';
    generator.setOutputPath(newPath);
    expect(generator.getOutputPath()).toBe(newPath);
  });
});
