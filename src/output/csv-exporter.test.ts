import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { CsvExporter } from './csv-exporter';
import { RuleViolationRecord, createViolationRecord } from '../domain/rule-violation-record';
import { ViolationSeverity } from '../domain/violation-severity';

describe('CsvExporter', () => {
  const testOutputDir = path.join(__dirname, '../../test-output/csv-exporter');
  const testOutputPath = path.join(testOutputDir, 'test-export.csv');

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
    it('应生成包含正确表头的 CSV 字符串', () => {
      const records: RuleViolationRecord[] = [];
      const exporter = new CsvExporter({ outputPath: testOutputPath });

      const csv = exporter.exportToString(records);

      expect(csv).toContain('序号');
      expect(csv).toContain('异常类型');
      expect(csv).toContain('严重级别');
      expect(csv).toContain('患者ID');
      expect(csv).toContain('科室');
      expect(csv).toContain('日期');
      expect(csv).toContain('详细描述');
      expect(csv).toContain('建议整改措施');
    });

    it('应正确转换违规记录为 CSV 行', () => {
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

      const exporter = new CsvExporter({ outputPath: testOutputPath });
      const csv = exporter.exportToString([record]);

      expect(csv).toContain('P001');
      expect(csv).toContain('张三');
      expect(csv).toContain('b01');
      expect(csv).toContain('疑似挂床住院');
      expect(csv).toContain('CRITICAL');
      expect(csv).toContain('心内科');
      expect(csv).toContain('2024-01-15');
      expect(csv).toContain('患者出院3天内以相似诊断再次入院');
    });

    it('应正确处理多天记录', () => {
      const records = [
        createViolationRecord({
          ruleId: 'b01',
          ruleName: '疑似挂床住院',
          patientId: 'P001',
          recordDate: '2024-01-15',
          department: '心内科',
          severity: ViolationSeverity.CRITICAL,
          detail: '记录1',
        }),
        createViolationRecord({
          ruleId: 'b02',
          ruleName: '疑似分解住院',
          patientId: 'P002',
          recordDate: '2024-01-16',
          department: '神经科',
          severity: ViolationSeverity.WARNING,
          detail: '记录2',
        }),
      ];

      const exporter = new CsvExporter({ outputPath: testOutputPath });
      const csv = exporter.exportToString(records);
      const lines = csv.split('\n').filter(line => line.trim());

      // 表头 + 2条数据
      expect(lines.length).toBe(3);
      expect(lines[1]).toContain('P001');
      expect(lines[2]).toContain('P002');
    });

    it('应正确转义包含逗号的字段', () => {
      const record = createViolationRecord({
        ruleId: 'b01',
        ruleName: '疑似挂床住院',
        patientId: 'P001',
        recordDate: '2024-01-15',
        department: '心内科',
        severity: ViolationSeverity.CRITICAL,
        detail: '患者体温：38.5, 需要注意',
      });

      const exporter = new CsvExporter({ outputPath: testOutputPath });
      const csv = exporter.exportToString([record]);

      expect(csv).toContain('"患者体温：38.5, 需要注意"');
    });

    it('应正确转义包含引号的字段', () => {
      const record = createViolationRecord({
        ruleId: 'b01',
        ruleName: '疑似挂床住院',
        patientId: 'P001',
        recordDate: '2024-01-15',
        department: '心内科',
        severity: ViolationSeverity.CRITICAL,
        detail: '医生说："患者情况稳定"',
      });

      const exporter = new CsvExporter({ outputPath: testOutputPath });
      const csv = exporter.exportToString([record]);

      expect(csv).toContain('"医生说：""患者情况稳定"""');
    });

    it('应正确处理空字段', () => {
      const record = createViolationRecord({
        ruleId: 'b01',
        ruleName: '疑似挂床住院',
        patientId: 'P001',
        // patientName 未设置
        recordDate: '2024-01-15',
        // department 未设置
        severity: ViolationSeverity.CRITICAL,
        detail: '测试详情',
      });

      const exporter = new CsvExporter({ outputPath: testOutputPath });
      const csv = exporter.exportToString([record]);

      expect(csv).toContain('P001');
      // 空字段应该输出为空
      expect(csv).toContain(',,');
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

      const exporter = new CsvExporter({ outputPath: testOutputPath });
      const csv = exporter.exportToString([record]);

      expect(csv).toContain('此为严重异常');
      expect(csv).toContain('建议立即核查患者住院真实性');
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

      const exporter = new CsvExporter({ outputPath: testOutputPath });
      const csv = exporter.exportToString([record]);

      expect(csv).toContain('自定义整改建议：立即核查');
    });
  });

  describe('export (streaming)', () => {
    it('应正确创建 CSV 文件', async () => {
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

      const exporter = new CsvExporter({ outputPath: testOutputPath });
      const resultPath = await exporter.export(records);

      expect(resultPath).toBe(testOutputPath);
      expect(fs.existsSync(testOutputPath)).toBe(true);
    });

    it('应写入 UTF-8 BOM', async () => {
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

      const exporter = new CsvExporter({ outputPath: testOutputPath, bom: true });
      await exporter.export(records);

      const buffer = fs.readFileSync(testOutputPath);
      // UTF-8 BOM is 0xEF 0xBB 0xBF
      expect(buffer[0]).toBe(0xef);
      expect(buffer[1]).toBe(0xbb);
      expect(buffer[2]).toBe(0xbf);
    });

    it('应正确处理大量记录', async () => {
      const records: RuleViolationRecord[] = [];
      for (let i = 0; i < 200; i++) {
        records.push(
          createViolationRecord({
            ruleId: 'b01',
            ruleName: '疑似挂床住院',
            patientId: `P${String(i).padStart(3, '0')}`,
            recordDate: '2024-01-15',
            department: '心内科',
            severity: ViolationSeverity.CRITICAL,
            detail: `测试记录 ${i}`,
          })
        );
      }

      const exporter = new CsvExporter({ outputPath: testOutputPath });
      await exporter.export(records);

      expect(fs.existsSync(testOutputPath)).toBe(true);

      const content = fs.readFileSync(testOutputPath, 'utf-8');
      const lines = content.split('\n').filter(line => line.trim());
      // 表头 + 200条数据
      expect(lines.length).toBe(201);
    });

    it('应正确处理不同严重级别', async () => {
      const records = [
        createViolationRecord({
          ruleId: 'b01',
          ruleName: '挂床',
          patientId: 'P001',
          recordDate: '2024-01-15',
          department: '心内科',
          severity: ViolationSeverity.CRITICAL,
          detail: 'CRITICAL',
        }),
        createViolationRecord({
          ruleId: 'b02',
          ruleName: '分解住院',
          patientId: 'P002',
          recordDate: '2024-01-15',
          department: '神经科',
          severity: ViolationSeverity.WARNING,
          detail: 'WARNING',
        }),
        createViolationRecord({
          ruleId: 'b03',
          ruleName: '药品虚记',
          patientId: 'P003',
          recordDate: '2024-01-15',
          department: '消化科',
          severity: ViolationSeverity.INFO,
          detail: 'INFO',
        }),
      ];

      const exporter = new CsvExporter({ outputPath: testOutputPath });
      await exporter.export(records);

      const content = fs.readFileSync(testOutputPath, 'utf-8');
      expect(content).toContain('CRITICAL');
      expect(content).toContain('WARNING');
      expect(content).toContain('INFO');
    });
  });
});
