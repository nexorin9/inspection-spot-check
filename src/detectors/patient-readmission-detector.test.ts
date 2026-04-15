import { describe, it, expect } from 'vitest';
import { PatientReadmissionBearHulDetector } from './patient-readmission-detector';
import { MappedRecord } from '../data/csv-sheet-mapper';
import { ViolationSeverity } from '../domain/violation-severity';

/**
 * 创建模拟住院记录
 */
function createMockRecord(params: {
  patientId: string;
  patientName?: string;
  admissionDate: string;
  dischargeDate?: string;
  department?: string;
  diagnosis?: string;
  diagnosisCode?: string;
}): MappedRecord {
  return {
    patientId: params.patientId,
    patientName: params.patientName,
    admissionDate: new Date(params.admissionDate),
    dischargeDate: params.dischargeDate ? new Date(params.dischargeDate) : undefined,
    department: params.department || '内科',
    diagnosis: params.diagnosis,
    diagnosisCode: params.diagnosisCode,
    rawRecord: {},
  };
}

describe('PatientReadmissionBearHulDetector', () => {
  describe('ICD相似度判断', () => {
    it('应正确提取ICD主分类（前3位）', () => {
      const detector = new PatientReadmissionBearHulDetector();

      // 使用私有方法的测试方式：通过行为验证
      const mockRecords = [
        createMockRecord({
          patientId: 'P001',
          patientName: '张三',
          admissionDate: '2024-01-01',
          dischargeDate: '2024-01-05',
          diagnosisCode: 'J18.901',
        }),
        createMockRecord({
          patientId: 'P001',
          patientName: '张三',
          admissionDate: '2024-01-06',
          diagnosisCode: 'J18.101',
        }),
      ];

      const result = detector.detect(mockRecords);

      // J18.901 和 J18.101 前3位都是 J18，应被识别为相似
      expect(result.violations.length).toBeGreaterThan(0);
      expect(result.violations[0].severity).toBe(ViolationSeverity.CRITICAL);
    });

    it('不同ICD主分类不应被识别为相似', () => {
      const detector = new PatientReadmissionBearHulDetector();

      const mockRecords = [
        createMockRecord({
          patientId: 'P002',
          patientName: '李四',
          admissionDate: '2024-01-01',
          dischargeDate: '2024-01-05',
          diagnosisCode: 'J18.901', // 呼吸系统
        }),
        createMockRecord({
          patientId: 'P002',
          patientName: '李四',
          admissionDate: '2024-01-07',
          diagnosisCode: 'I10.001', // 循环系统
        }),
      ];

      const result = detector.detect(mockRecords);

      // J18 和 I10 不同，不应触发挂床警报
      expect(result.violations.length).toBe(0);
    });
  });

  describe('时间窗口检测', () => {
    it('应在出院3天内再次入院时触发警报', () => {
      const detector = new PatientReadmissionBearHulDetector();

      const mockRecords = [
        createMockRecord({
          patientId: 'P003',
          patientName: '王五',
          admissionDate: '2024-01-01',
          dischargeDate: '2024-01-10', // 1月10日出院
          diagnosisCode: 'J18.901',
        }),
        createMockRecord({
          patientId: 'P003',
          patientName: '王五',
          admissionDate: '2024-01-12', // 1月12日入院，间隔2天
          diagnosisCode: 'J18.201',
        }),
      ];

      const result = detector.detect(mockRecords);

      expect(result.violations.length).toBe(1);
      expect(result.violations[0].metadata.daysBetweenAdmissions).toBe(2);
    });

    it('出院超过3天不应触发警报', () => {
      const detector = new PatientReadmissionBearHulDetector();

      const mockRecords = [
        createMockRecord({
          patientId: 'P004',
          patientName: '赵六',
          admissionDate: '2024-01-01',
          dischargeDate: '2024-01-05',
          diagnosisCode: 'J18.901',
        }),
        createMockRecord({
          patientId: 'P004',
          patientName: '赵六',
          admissionDate: '2024-01-15', // 间隔10天，超过3天窗口
          diagnosisCode: 'J18.101',
        }),
      ];

      const result = detector.detect(mockRecords);

      expect(result.violations.length).toBe(0);
    });

    it('可配置时间窗口参数', () => {
      const detector = new PatientReadmissionBearHulDetector({
        daysWindow: 7, // 设置7天窗口
      });

      const mockRecords = [
        createMockRecord({
          patientId: 'P005',
          patientName: '孙七',
          admissionDate: '2024-01-01',
          dischargeDate: '2024-01-05',
          diagnosisCode: 'J18.901',
        }),
        createMockRecord({
          patientId: 'P005',
          patientName: '孙七',
          admissionDate: '2024-01-10', // 间隔5天，在7天窗口内
          diagnosisCode: 'J18.101',
        }),
      ];

      const result = detector.detect(mockRecords);

      expect(result.violations.length).toBe(1);
    });
  });

  describe('检测结果输出', () => {
    it('应正确生成违规记录详情', () => {
      const detector = new PatientReadmissionBearHulDetector();

      const mockRecords = [
        createMockRecord({
          patientId: 'P006',
          patientName: '周八',
          admissionDate: '2024-01-01',
          dischargeDate: '2024-01-05',
          department: '呼吸内科',
          diagnosis: '肺炎',
          diagnosisCode: 'J18.901',
        }),
        createMockRecord({
          patientId: 'P006',
          patientName: '周八',
          admissionDate: '2024-01-07',
          department: '呼吸内科',
          diagnosis: '支气管肺炎',
          diagnosisCode: 'J18.101',
        }),
      ];

      const result = detector.detect(mockRecords);

      expect(result.violations.length).toBe(1);
      const violation = result.violations[0];

      expect(violation.patientId).toBe('P006');
      expect(violation.patientName).toBe('周八');
      expect(violation.severity).toBe(ViolationSeverity.CRITICAL);
      expect(violation.ruleId).toBe('b01');
      expect(violation.ruleName).toBe('疑似挂床住院');
      expect(violation.department).toBe('呼吸内科');
      expect(violation.detail).toContain('2024-01-05');
      expect(violation.detail).toContain('2024-01-07');
      expect(violation.suggestion).toBeDefined();
      expect(violation.metadata).toBeDefined();
    });

    it('应正确汇总统计信息', () => {
      const detector = new PatientReadmissionBearHulDetector();

      const mockRecords = [
        createMockRecord({
          patientId: 'P007',
          patientName: '吴九',
          admissionDate: '2024-01-01',
          dischargeDate: '2024-01-05',
          department: '心内科',
          diagnosisCode: 'I10.001',
        }),
        createMockRecord({
          patientId: 'P007',
          patientName: '吴九',
          admissionDate: '2024-01-07',
          department: '心内科',
          diagnosisCode: 'I10.002',
        }),
      ];

      const result = detector.detect(mockRecords);

      expect(result.summary.totalCount).toBe(1);
      expect(result.summary.bySeverity.critical).toBe(1);
      expect(result.summary.byRuleType['b01']).toBe(1);
      expect(result.summary.byDepartment['心内科']).toBe(1);
    });

    it('应包含检测耗时信息', () => {
      const detector = new PatientReadmissionBearHulDetector();

      const mockRecords = [
        createMockRecord({
          patientId: 'P008',
          admissionDate: '2024-01-01',
          dischargeDate: '2024-01-05',
        }),
        createMockRecord({
          patientId: 'P008',
          admissionDate: '2024-01-07',
        }),
      ];

      const result = detector.detect(mockRecords);

      expect(result.duration).toBeDefined();
      expect(typeof result.duration).toBe('number');
      expect(result.timestamp).toBeDefined();
    });
  });

  describe('边界情况处理', () => {
    it('无住院号记录应被跳过', () => {
      const detector = new PatientReadmissionBearHulDetector();

      const mockRecords = [
        {
          patientId: undefined,
          admissionDate: new Date('2024-01-01'),
          rawRecord: {},
        } as MappedRecord,
      ];

      const result = detector.detect(mockRecords);

      expect(result.violations.length).toBe(0);
    });

    it('无入院日期记录应被跳过', () => {
      const detector = new PatientReadmissionBearHulDetector();

      const mockRecords = [
        {
          patientId: 'P009',
          admissionDate: undefined,
          rawRecord: {},
        } as MappedRecord,
      ];

      const result = detector.detect(mockRecords);

      expect(result.violations.length).toBe(0);
    });

    it('未出院记录不应参与检测', () => {
      const detector = new PatientReadmissionBearHulDetector();

      const mockRecords = [
        createMockRecord({
          patientId: 'P010',
          patientName: '郑十',
          admissionDate: '2024-01-01',
          // 无出院日期
          diagnosisCode: 'J18.901',
        }),
        createMockRecord({
          patientId: 'P010',
          patientName: '郑十',
          admissionDate: '2024-01-07',
          diagnosisCode: 'J18.101',
        }),
      ];

      const result = detector.detect(mockRecords);

      // 第一次住院未出院，不应触发警报
      expect(result.violations.length).toBe(0);
    });

    it('同一患者多次住院应两两检测', () => {
      const detector = new PatientReadmissionBearHulDetector();

      const mockRecords = [
        createMockRecord({
          patientId: 'P011',
          patientName: '测试',
          admissionDate: '2024-01-01',
          dischargeDate: '2024-01-05',
          diagnosisCode: 'J18.901',
        }),
        createMockRecord({
          patientId: 'P011',
          patientName: '测试',
          admissionDate: '2024-01-10', // 间隔5天
          dischargeDate: '2024-01-15',
          diagnosisCode: 'J18.101',
        }),
        createMockRecord({
          patientId: 'P011',
          patientName: '测试',
          admissionDate: '2024-01-16', // 间隔1天
          diagnosisCode: 'J18.201',
        }),
      ];

      const result = detector.detect(mockRecords);

      // 第1次和第2次（间隔5天，不触发）
      // 第2次和第3次（间隔1天，触发）
      expect(result.violations.length).toBe(1);
      expect(result.violations[0].metadata.daysBetweenAdmissions).toBe(1);
    });
  });

  describe('空数据处理', () => {
    it('空记录列表应返回空结果', () => {
      const detector = new PatientReadmissionBearHulDetector();
      const result = detector.detect([]);

      expect(result.violations.length).toBe(0);
      expect(result.summary.totalCount).toBe(0);
    });
  });
});
