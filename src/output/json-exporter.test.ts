import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { JsonExporter } from './json-exporter';
import { RuleViolationRecord, createViolationRecord } from '../domain/rule-violation-record';
import { ViolationSeverity } from '../domain/violation-severity';

describe('JsonExporter', () => {
  const testOutputDir = path.join(__dirname, '../../test-output/json-exporter');
  const testOutputPath = path.join(testOutputDir, 'test-export.json');

  beforeEach(() => {
    // 确保测试输出目录存在
    if (!fs.existsSync(testOutputDir)) {
      fs.mkdirSync(testOutputDir, { recursive: true });
    }
    // 清理之前的测试文件
    if (fs.existsSync(testOutputPath)) {
      fs.unlinkSync(testOutputPath);
    }
  });

  afterEach(() => {
    // 清理测试文件
    if (fs.existsSync(testOutputPath)) {
      fs.unlinkSync(testOutputPath);
    }
  });

  describe('exportToString', () => {
    it('应生成包含正确结构的 JSON 字符串', () => {
      const records: RuleViolationRecord[] = [];
      const exporter = new JsonExporter({ outputPath: testOutputPath });

      const json = exporter.exportToString(records);
      const parsed = JSON.parse(json);

      expect(parsed).toHaveProperty('metadata');
      expect(parsed).toHaveProperty('summary');
      expect(parsed).toHaveProperty('violations');
    });

    it('应包含正确的元数据字段', () => {
      const records: RuleViolationRecord[] = [];
      const exporter = new JsonExporter({ outputPath: testOutputPath });

      const json = exporter.exportToString(records, {
        hospitalName: '测试医院',
        inspectorName: '测试员',
        reportNo: 'RPT-001',
      });
      const parsed = JSON.parse(json);

      expect(parsed.metadata.hospitalName).toBe('测试医院');
      expect(parsed.metadata.inspectorName).toBe('测试员');
      expect(parsed.metadata.reportNo).toBe('RPT-001');
      expect(parsed.metadata.version).toBe('1.0.0');
    });

    it('应正确转换违规记录', () => {
      const record = createViolationRecord({
        ruleId: 'b01',
        ruleName: '疑似挂床住院',
        patientId: 'P001',
        patientName: '张三',
        recordDate: '2024-01-15',
        department: '心内科',
        severity: ViolationSeverity.CRITICAL,
        detail: '患者出院3天内以相似诊断再次入院',
      });

      const exporter = new JsonExporter({ outputPath: testOutputPath });
      const json = exporter.exportToString([record]);
      const parsed = JSON.parse(json);

      expect(parsed.violations).toHaveLength(1);
      expect(parsed.violations[0].index).toBe(1);
      expect(parsed.violations[0].ruleId).toBe('b01');
      expect(parsed.violations[0].ruleName).toBe('疑似挂床住院');
      expect(parsed.violations[0].severity).toBe('CRITICAL');
      expect(parsed.violations[0].patientId).toBe('P001');
      expect(parsed.violations[0].patientName).toBe('张三');
      expect(parsed.violations[0].department).toBe('心内科');
      expect(parsed.violations[0].recordDate).toBe('2024-01-15');
      expect(parsed.violations[0].detail).toBe('患者出院3天内以相似诊断再次入院');
    });

    it('应正确统计严重级别', () => {
      const records = [
        createViolationRecord({
          ruleId: 'b01',
          ruleName: '疑似挂床住院',
          patientId: 'P001',
          recordDate: '2024-01-15',
          department: '心内科',
          severity: ViolationSeverity.CRITICAL,
          detail: 'CRITICAL',
        }),
        createViolationRecord({
          ruleId: 'b02',
          ruleName: '疑似分解住院',
          patientId: 'P002',
          recordDate: '2024-01-15',
          department: '神经科',
          severity: ViolationSeverity.WARNING,
          detail: 'WARNING',
        }),
        createViolationRecord({
          ruleId: 'b03',
          ruleName: '疑似药品虚记',
          patientId: 'P003',
          recordDate: '2024-01-15',
          department: '消化科',
          severity: ViolationSeverity.INFO,
          detail: 'INFO',
        }),
      ];

      const exporter = new JsonExporter({ outputPath: testOutputPath });
      const json = exporter.exportToString(records);
      const parsed = JSON.parse(json);

      expect(parsed.summary.totalCount).toBe(3);
      expect(parsed.summary.bySeverity.critical).toBe(1);
      expect(parsed.summary.bySeverity.warning).toBe(1);
      expect(parsed.summary.bySeverity.info).toBe(1);
    });

    it('应正确统计规则类型', () => {
      const records = [
        createViolationRecord({
          ruleId: 'b01',
          ruleName: '疑似挂床住院',
          patientId: 'P001',
          recordDate: '2024-01-15',
          department: '心内科',
          severity: ViolationSeverity.CRITICAL,
          detail: '测试1',
        }),
        createViolationRecord({
          ruleId: 'b01',
          ruleName: '疑似挂床住院',
          patientId: 'P002',
          recordDate: '2024-01-16',
          department: '心内科',
          severity: ViolationSeverity.CRITICAL,
          detail: '测试2',
        }),
        createViolationRecord({
          ruleId: 'b02',
          ruleName: '疑似分解住院',
          patientId: 'P003',
          recordDate: '2024-01-17',
          department: '神经科',
          severity: ViolationSeverity.WARNING,
          detail: '测试3',
        }),
      ];

      const exporter = new JsonExporter({ outputPath: testOutputPath });
      const json = exporter.exportToString(records);
      const parsed = JSON.parse(json);

      expect(parsed.summary.byRuleType).toHaveLength(2);
      const b01Stats = parsed.summary.byRuleType.find((r: any) => r.ruleId === 'b01');
      expect(b01Stats.count).toBe(2);
      expect(b01Stats.ruleName).toBe('疑似挂床住院');
      expect(b01Stats.percentage).toBeCloseTo(66.67, 1);
    });

    it('应正确统计科室分布', () => {
      const records = [
        createViolationRecord({
          ruleId: 'b01',
          ruleName: '疑似挂床住院',
          patientId: 'P001',
          recordDate: '2024-01-15',
          department: '心内科',
          severity: ViolationSeverity.CRITICAL,
          detail: '测试1',
        }),
        createViolationRecord({
          ruleId: 'b02',
          ruleName: '疑似分解住院',
          patientId: 'P002',
          recordDate: '2024-01-16',
          department: '心内科',
          severity: ViolationSeverity.WARNING,
          detail: '测试2',
        }),
        createViolationRecord({
          ruleId: 'b03',
          ruleName: '疑似药品虚记',
          patientId: 'P003',
          recordDate: '2024-01-17',
          department: '神经科',
          severity: ViolationSeverity.INFO,
          detail: '测试3',
        }),
      ];

      const exporter = new JsonExporter({ outputPath: testOutputPath });
      const json = exporter.exportToString(records);
      const parsed = JSON.parse(json);

      expect(parsed.summary.byDepartment['心内科']).toBe(2);
      expect(parsed.summary.byDepartment['神经科']).toBe(1);
    });

    it('应自动生成整改建议', () => {
      const record = createViolationRecord({
        ruleId: 'b01',
        ruleName: '疑似挂床住院',
        patientId: 'P001',
        recordDate: '2024-01-15',
        department: '心内科',
        severity: ViolationSeverity.CRITICAL,
        detail: '测试',
        // suggestion 未设置
      });

      const exporter = new JsonExporter({ outputPath: testOutputPath });
      const json = exporter.exportToString([record]);
      const parsed = JSON.parse(json);

      expect(parsed.violations[0].suggestion).toContain('此为严重异常');
      expect(parsed.violations[0].suggestion).toContain('建议立即核查患者住院真实性');
    });

    it('应使用已设置的整改建议', () => {
      const record = createViolationRecord({
        ruleId: 'b01',
        ruleName: '疑似挂床住院',
        patientId: 'P001',
        recordDate: '2024-01-15',
        department: '心内科',
        severity: ViolationSeverity.CRITICAL,
        detail: '测试',
        suggestion: '自定义整改建议：立即核查',
      });

      const exporter = new JsonExporter({ outputPath: testOutputPath });
      const json = exporter.exportToString([record]);
      const parsed = JSON.parse(json);

      expect(parsed.violations[0].suggestion).toBe('自定义整改建议：立即核查');
    });

    it('应正确处理空记录列表', () => {
      const exporter = new JsonExporter({ outputPath: testOutputPath });
      const json = exporter.exportToString([]);
      const parsed = JSON.parse(json);

      expect(parsed.summary.totalCount).toBe(0);
      expect(parsed.violations).toHaveLength(0);
    });

    it('应正确处理可选字段缺失', () => {
      const record = createViolationRecord({
        ruleId: 'b01',
        ruleName: '疑似挂床住院',
        patientId: 'P001',
        recordDate: '2024-01-15',
        severity: ViolationSeverity.CRITICAL,
        detail: '测试',
        // patientName、department 未设置
      });

      const exporter = new JsonExporter({ outputPath: testOutputPath });
      const json = exporter.exportToString([record]);
      const parsed = JSON.parse(json);

      expect(parsed.violations[0].patientName).toBeUndefined();
      expect(parsed.violations[0].department).toBe('');
    });
  });

  describe('export (file)', () => {
    it('应正确创建 JSON 文件', async () => {
      const records = [
        createViolationRecord({
          ruleId: 'b01',
          ruleName: '疑似挂床住院',
          patientId: 'P001',
          recordDate: '2024-01-15',
          department: '心内科',
          severity: ViolationSeverity.CRITICAL,
          detail: '测试',
        }),
      ];

      const exporter = new JsonExporter({ outputPath: testOutputPath });
      const resultPath = await exporter.export(records);

      expect(resultPath).toBe(testOutputPath);
      expect(fs.existsSync(testOutputPath)).toBe(true);
    });

    it('应写入格式化的 JSON', async () => {
      const records = [
        createViolationRecord({
          ruleId: 'b01',
          ruleName: '疑似挂床住院',
          patientId: 'P001',
          recordDate: '2024-01-15',
          department: '心内科',
          severity: ViolationSeverity.CRITICAL,
          detail: '测试',
        }),
      ];

      const exporter = new JsonExporter({ outputPath: testOutputPath, pretty: true, indent: 2 });
      await exporter.export(records);

      const content = fs.readFileSync(testOutputPath, 'utf-8');
      const parsed = JSON.parse(content);

      expect(parsed.violations).toHaveLength(1);
      expect(parsed.metadata.hospitalName).toBe('示例医院');
    });

    it('应正确处理大量记录', async () => {
      const records: RuleViolationRecord[] = [];
      for (let i = 0; i < 100; i++) {
        records.push(
          createViolationRecord({
            ruleId: i % 2 === 0 ? 'b01' : 'b02',
            ruleName: i % 2 === 0 ? '疑似挂床住院' : '疑似分解住院',
            patientId: `P${String(i).padStart(3, '0')}`,
            recordDate: '2024-01-15',
            department: i % 3 === 0 ? '心内科' : '神经科',
            severity: i % 2 === 0 ? ViolationSeverity.CRITICAL : ViolationSeverity.WARNING,
            detail: `测试记录 ${i}`,
          })
        );
      }

      const exporter = new JsonExporter({ outputPath: testOutputPath });
      await exporter.export(records);

      expect(fs.existsSync(testOutputPath)).toBe(true);

      const content = fs.readFileSync(testOutputPath, 'utf-8');
      const parsed = JSON.parse(content);

      expect(parsed.summary.totalCount).toBe(100);
      expect(parsed.violations).toHaveLength(100);
    });

    it('应正确写入自定义元数据', async () => {
      const records: RuleViolationRecord[] = [
        createViolationRecord({
          ruleId: 'b01',
          ruleName: '疑似挂床住院',
          patientId: 'P001',
          recordDate: '2024-01-15',
          department: '心内科',
          severity: ViolationSeverity.CRITICAL,
          detail: '测试',
        }),
      ];

      const exporter = new JsonExporter({ outputPath: testOutputPath });
      await exporter.export(records, {
        hospitalName: '自定义医院',
        inspectorName: '自定义检查员',
        reportNo: 'CUSTOM-001',
      });

      const content = fs.readFileSync(testOutputPath, 'utf-8');
      const parsed = JSON.parse(content);

      expect(parsed.metadata.hospitalName).toBe('自定义医院');
      expect(parsed.metadata.inspectorName).toBe('自定义检查员');
      expect(parsed.metadata.reportNo).toBe('CUSTOM-001');
    });
  });

  describe('pretty print options', () => {
    it('应支持自定义缩进', () => {
      const records: RuleViolationRecord[] = [
        createViolationRecord({
          ruleId: 'b01',
          ruleName: '疑似挂床住院',
          patientId: 'P001',
          recordDate: '2024-01-15',
          department: '心内科',
          severity: ViolationSeverity.CRITICAL,
          detail: '测试',
        }),
      ];

      const exporter = new JsonExporter({ outputPath: testOutputPath, indent: 4 });
      const json = exporter.exportToString(records);

      // 4空格缩进应该产生明确的缩进行
      expect(json).toContain('\n    "metadata"');
    });

    it('pretty 为 false 时应输出紧凑 JSON', () => {
      const records: RuleViolationRecord[] = [
        createViolationRecord({
          ruleId: 'b01',
          ruleName: '疑似挂床住院',
          patientId: 'P001',
          recordDate: '2024-01-15',
          department: '心内科',
          severity: ViolationSeverity.CRITICAL,
          detail: '测试',
        }),
      ];

      const exporter = new JsonExporter({ outputPath: testOutputPath, pretty: false });
      const json = exporter.exportToString(records);

      // 紧凑JSON不应有缩进和换行（除了数组元素分隔）
      expect(json.includes('\n')).toBe(false);
    });
  });
});