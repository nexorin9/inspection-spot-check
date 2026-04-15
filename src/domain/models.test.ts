import { describe, it, expect } from 'vitest';
import {
  ViolationSeverity,
  getSeverityLabel,
  getSeverityColor,
} from './violation-severity';
import { createViolationRecord } from './rule-violation-record';
import { createRuleModel } from './rule-model';
import { mergeDetectionResults } from './detection-result';
import { createDefaultReportMetaData } from './report-metadata';

describe('ViolationSeverity', () => {
  it('should have correct ordinal values', () => {
    expect(ViolationSeverity.CRITICAL).toBe(1);
    expect(ViolationSeverity.WARNING).toBe(2);
    expect(ViolationSeverity.INFO).toBe(3);
  });

  it('should get correct label', () => {
    expect(getSeverityLabel(ViolationSeverity.CRITICAL)).toBe('严重');
    expect(getSeverityLabel(ViolationSeverity.WARNING)).toBe('警告');
    expect(getSeverityLabel(ViolationSeverity.INFO)).toBe('提示');
    expect(getSeverityLabel(99 as ViolationSeverity)).toBe('未知');
  });

  it('should get correct color', () => {
    expect(getSeverityColor(ViolationSeverity.CRITICAL)).toBe('#dc3545');
    expect(getSeverityColor(ViolationSeverity.WARNING)).toBe('#ffc107');
    expect(getSeverityColor(ViolationSeverity.INFO)).toBe('#17a2b8');
    expect(getSeverityColor(99 as ViolationSeverity)).toBe('#6c757d');
  });
});

describe('createViolationRecord', () => {
  it('should create a violation record with auto-generated id', () => {
    const record = createViolationRecord({
      ruleId: 'b01',
      ruleName: '疑似挂床住院',
      patientId: 'P001',
      recordDate: '2024-01-15',
      department: '内科',
      severity: ViolationSeverity.CRITICAL,
      detail: '患者出院3天内以相似诊断再次入院',
    });

    expect(record.id).toMatch(/^VR-\d+-[a-z0-9]+$/);
    expect(record.ruleId).toBe('b01');
    expect(record.patientId).toBe('P001');
    expect(record.department).toBe('内科');
    expect(record.severity).toBe(ViolationSeverity.CRITICAL);
  });

  it('should include optional fields when provided', () => {
    const record = createViolationRecord({
      ruleId: 'b02',
      ruleName: '疑似分解住院',
      patientId: 'P002',
      recordDate: '2024-01-16',
      department: '外科',
      severity: ViolationSeverity.WARNING,
      detail: '同次住院中途出院且短期内重新入院',
      patientName: '张三',
      suggestion: '建议加强住院管理',
      metadata: { bedNo: '301' },
    });

    expect(record.patientName).toBe('张三');
    expect(record.suggestion).toBe('建议加强住院管理');
    expect(record.metadata).toEqual({ bedNo: '301' });
  });
});

describe('createRuleModel', () => {
  it('should create a rule model with auto-generated id and timestamps', () => {
    const rule = createRuleModel({
      name: '疑似挂床住院',
      description: '同一患者出院3天内以相似诊断再次入院',
      condition: {
        type: 'time_window',
        description: '出院3天内再次入院',
        expression: 'readmission_within_days(3)',
      },
      threshold: 3,
      severity: ViolationSeverity.CRITICAL,
      enabled: true,
    });

    expect(rule.id).toMatch(/^RULE-\d+-[a-z0-9]+$/);
    expect(rule.name).toBe('疑似挂床住院');
    expect(rule.enabled).toBe(true);
    expect(rule.createdAt).toBeDefined();
    expect(rule.updatedAt).toBeDefined();
  });
});

describe('mergeDetectionResults', () => {
  it('should merge results by ruleId, keeping latest', () => {
    const results = [
      {
        ruleId: 'b01',
        ruleName: '规则1',
        violations: [],
        summary: { totalCount: 0, bySeverity: { critical: 0, warning: 0, info: 0 }, byRuleType: {}, byDepartment: {} },
        timestamp: '2024-01-15T10:00:00Z',
      },
      {
        ruleId: 'b01',
        ruleName: '规则1',
        violations: [],
        summary: { totalCount: 5, bySeverity: { critical: 5, warning: 0, info: 0 }, byRuleType: { b01: 5 }, byDepartment: { 内科: 5 } },
        timestamp: '2024-01-15T11:00:00Z',
      },
      {
        ruleId: 'b02',
        ruleName: '规则2',
        violations: [],
        summary: { totalCount: 3, bySeverity: { critical: 0, warning: 3, info: 0 }, byRuleType: { b02: 3 }, byDepartment: { 外科: 3 } },
        timestamp: '2024-01-15T10:00:00Z',
      },
    ];

    const merged = mergeDetectionResults(results);

    expect(merged).toHaveLength(2);
    const b01Result = merged.find((r) => r.ruleId === 'b01');
    expect(b01Result?.summary.totalCount).toBe(5);
  });

  it('should return empty array for empty input', () => {
    expect(mergeDetectionResults([])).toEqual([]);
  });
});

describe('createDefaultReportMetaData', () => {
  it('should create default metadata with current date', () => {
    const metadata = createDefaultReportMetaData();

    expect(metadata.hospitalName).toBe('示例医院');
    expect(metadata.inspectorName).toBe('系统管理员');
    expect(metadata.inspectDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(metadata.version).toBe('1.0.0');
  });
});
