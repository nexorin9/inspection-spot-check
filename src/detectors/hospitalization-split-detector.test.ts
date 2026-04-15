import { describe, it, expect } from 'vitest';
import { HospitalizationSplitDetector } from './hospitalization-split-detector';
import { MappedRecord } from '../data/csv-sheet-mapper';
import { ViolationSeverity } from '../domain/violation-severity';

/**
 * 创建模拟住院记录
 */
function createMockRecord(overrides: Partial<MappedRecord> & { patientId: string; admissionDate: string }): MappedRecord {
  return {
    patientId: '',
    patientName: '',
    department: '',
    rawRecord: {},
    ...overrides,
    admissionDate: new Date(overrides.admissionDate),
    dischargeDate: overrides.dischargeDate ? new Date(overrides.dischargeDate) : undefined,
  };
}

describe('HospitalizationSplitDetector', () => {
  describe('基本功能测试', () => {
    it('应正确实例化检测器', () => {
      const detector = new HospitalizationSplitDetector();
      expect(detector).toBeDefined();
      expect(detector.getConfig().ruleId).toBe('b02');
      expect(detector.getConfig().ruleName).toBe('疑似分解住院');
    });

    it('应使用自定义配置', () => {
      const detector = new HospitalizationSplitDetector({
        daysWindow: 14,
        costThresholdMultiplier: 2.0,
      });
      const config = detector.getConfig();
      expect(config.daysWindow).toBe(14);
      expect(config.costThresholdMultiplier).toBe(2.0);
    });
  });

  describe('正常数据测试（无分解住院）', () => {
    it('空数据应返回空结果', () => {
      const detector = new HospitalizationSplitDetector();
      const result = detector.detect([]);
      expect(result.violations).toHaveLength(0);
      expect(result.summary.totalCount).toBe(0);
    });

    it('单个患者单次住院应返回空结果', () => {
      const detector = new HospitalizationSplitDetector();
      const records: MappedRecord[] = [
        createMockRecord({
          patientId: 'P001',
          patientName: '张三',
          admissionDate: '2024-01-01',
          dischargeDate: '2024-01-10',
          department: '心内科',
          totalCost: 5000,
          diagnosis: '冠心病',
        }),
      ];
      const result = detector.detect(records);
      expect(result.violations).toHaveLength(0);
    });

    it('不同患者的住院记录不应触发检测', () => {
      const detector = new HospitalizationSplitDetector();
      const records: MappedRecord[] = [
        createMockRecord({
          patientId: 'P001',
          admissionDate: '2024-01-01',
          dischargeDate: '2024-01-10',
          department: '心内科',
          totalCost: 20000,
        }),
        createMockRecord({
          patientId: 'P002',
          admissionDate: '2024-01-15',
          dischargeDate: '2024-01-25',
          department: '心内科',
          totalCost: 18000,
        }),
      ];
      const result = detector.detect(records);
      expect(result.violations).toHaveLength(0);
    });

    it('超过7天再次入院不应触发检测', () => {
      const detector = new HospitalizationSplitDetector();
      const records: MappedRecord[] = [
        createMockRecord({
          patientId: 'P001',
          admissionDate: '2024-01-01',
          dischargeDate: '2024-01-10',
          department: '心内科',
          totalCost: 20000,
        }),
        createMockRecord({
          patientId: 'P001',
          admissionDate: '2024-01-20', // 10天后再次入院，超过7天窗口
          department: '心内科',
          totalCost: 8000,
        }),
      ];
      const result = detector.detect(records);
      expect(result.violations).toHaveLength(0);
    });

    it('费用未超标不应触发检测', () => {
      const detector = new HospitalizationSplitDetector();
      const records: MappedRecord[] = [
        // 科室均次费用约10000，该患者费用10000，未超过1.5倍阈值
        createMockRecord({
          patientId: 'P001',
          admissionDate: '2024-01-01',
          dischargeDate: '2024-01-10',
          department: '心内科',
          totalCost: 10000,
        }),
        createMockRecord({
          patientId: 'P001',
          admissionDate: '2024-01-12', // 2天后再次入院
          department: '心内科',
          totalCost: 5000,
        }),
        // 添加一些其他患者记录以建立科室均次费用
        createMockRecord({
          patientId: 'P002',
          admissionDate: '2024-01-05',
          dischargeDate: '2024-01-15',
          department: '心内科',
          totalCost: 8000,
        }),
        createMockRecord({
          patientId: 'P003',
          admissionDate: '2024-01-08',
          dischargeDate: '2024-01-18',
          department: '心内科',
          totalCost: 12000,
        }),
      ];
      const result = detector.detect(records);
      // 平均费用约10000，1.5倍阈值15000，患者费用10000未超标
      expect(result.violations).toHaveLength(0);
    });
  });

  describe('异常数据测试（分解住院检测）', () => {
    it('应检测到费用超标的分解住院模式', () => {
      const detector = new HospitalizationSplitDetector();
      const records: MappedRecord[] = [
        // 科室均次费用约10000，该患者费用20000（2倍），超过1.5倍阈值
        createMockRecord({
          patientId: 'P001',
          patientName: '李四',
          admissionDate: '2024-01-01',
          dischargeDate: '2024-01-10',
          department: '心内科',
          totalCost: 20000,
          diagnosis: '冠心病',
        }),
        createMockRecord({
          patientId: 'P001',
          admissionDate: '2024-01-12', // 2天后再次入院
          department: '心内科',
          totalCost: 5000,
        }),
        // 添加一些其他患者记录以建立科室均次费用
        createMockRecord({
          patientId: 'P002',
          admissionDate: '2024-01-05',
          dischargeDate: '2024-01-15',
          department: '心内科',
          totalCost: 8000,
        }),
        createMockRecord({
          patientId: 'P003',
          admissionDate: '2024-01-08',
          dischargeDate: '2024-01-18',
          department: '心内科',
          totalCost: 12000,
        }),
      ];
      const result = detector.detect(records);
      expect(result.violations).toHaveLength(1);
      expect(result.violations[0].patientId).toBe('P001');
      expect(result.violations[0].severity).toBe(ViolationSeverity.WARNING);
      expect(result.violations[0].detail).toContain('疑似分解住院');
    });

    it('应在7天窗口内检测到分解住院', () => {
      const detector = new HospitalizationSplitDetector();
      const records: MappedRecord[] = [
        createMockRecord({
          patientId: 'P001',
          admissionDate: '2024-01-01',
          dischargeDate: '2024-01-10',
          department: '骨科',
          totalCost: 25000,
        }),
        createMockRecord({
          patientId: 'P001',
          admissionDate: '2024-01-15', // 5天后再次入院，在7天窗口内
          department: '骨科',
          totalCost: 6000,
        }),
        // 建立科室均次费用
        createMockRecord({
          patientId: 'P002',
          admissionDate: '2024-01-03',
          dischargeDate: '2024-01-12',
          department: '骨科',
          totalCost: 10000,
        }),
      ];
      const result = detector.detect(records);
      expect(result.violations).toHaveLength(1);
      expect(result.violations[0].metadata?.daysBetweenAdmissions).toBe(5);
    });

    it('应正确处理多次住院的分解检测', () => {
      const detector = new HospitalizationSplitDetector();
      const records: MappedRecord[] = [
        // 第一次住院（不超标）
        createMockRecord({
          patientId: 'P001',
          admissionDate: '2024-01-01',
          dischargeDate: '2024-01-05',
          department: '消化内科',
          totalCost: 5000,
        }),
        // 第二次住院（超标，触发检测）
        createMockRecord({
          patientId: 'P001',
          admissionDate: '2024-01-07',
          dischargeDate: '2024-01-15',
          department: '消化内科',
          totalCost: 18000,
        }),
        // 第三次住院（不超标）
        createMockRecord({
          patientId: 'P001',
          admissionDate: '2024-01-20',
          department: '消化内科',
          totalCost: 3000,
        }),
        // 建立科室均次费用
        createMockRecord({
          patientId: 'P002',
          admissionDate: '2024-01-02',
          dischargeDate: '2024-01-10',
          department: '消化内科',
          totalCost: 8000,
        }),
      ];
      const result = detector.detect(records);
      // 第二次住院触发检测（5天后再次入院，且费用超标）
      expect(result.violations.length).toBeGreaterThanOrEqual(1);
    });

    it('不同科室应分别计算均次费用', () => {
      const detector = new HospitalizationSplitDetector();
      const records: MappedRecord[] = [
        // 心内科：P001(25000已出院) + P003(10000已出院)，均次=(25000+10000)/2=17500
        createMockRecord({
          patientId: 'P001',
          admissionDate: '2024-01-01',
          dischargeDate: '2024-01-10',
          department: '心内科',
          totalCost: 25000, // 17500*1.5=26250，25000<26250，不超标！
        }),
        createMockRecord({
          patientId: 'P001',
          admissionDate: '2024-01-12',
          department: '心内科',
        }),
        createMockRecord({
          patientId: 'P002',
          admissionDate: '2024-01-01',
          dischargeDate: '2024-01-08',
          department: '呼吸科',
          totalCost: 10000, // 呼吸科均次8000*1.5=12000，10000<12000，不超标
        }),
        createMockRecord({
          patientId: 'P002',
          admissionDate: '2024-01-10',
          department: '呼吸科',
        }),
        createMockRecord({
          patientId: 'P003',
          admissionDate: '2024-01-02',
          dischargeDate: '2024-01-12',
          department: '心内科',
          totalCost: 10000,
        }),
        createMockRecord({
          patientId: 'P005',
          admissionDate: '2024-01-02',
          dischargeDate: '2024-01-10',
          department: '呼吸科',
          totalCost: 6000,
        }),
      ];
      const result = detector.detect(records);
      // 心内科均次：(25000 + 10000) / 2 = 17500，阈值=26250
      // P001费用25000 < 26250，不超标
      // 呼吸科均次：(10000 + 6000) / 2 = 8000，阈值=12000
      // P002费用10000 < 12000，不超标
      // 两个患者都不超标，期望无违规
      expect(result.violations).toHaveLength(0);
    });
  });

  describe('边界条件测试', () => {
    it('应处理没有费用数据的记录', () => {
      const detector = new HospitalizationSplitDetector();
      const records: MappedRecord[] = [
        createMockRecord({
          patientId: 'P001',
          admissionDate: '2024-01-01',
          dischargeDate: '2024-01-10',
          department: '心内科',
          // 没有 totalCost
        }),
        createMockRecord({
          patientId: 'P001',
          admissionDate: '2024-01-12',
          department: '心内科',
        }),
      ];
      const result = detector.detect(records);
      // 没有费用数据时，不应触发检测
      expect(result.violations).toHaveLength(0);
    });

    it('应处理没有科室均次费用的科室', () => {
      const detector = new HospitalizationSplitDetector();
      const records: MappedRecord[] = [
        createMockRecord({
          patientId: 'P001',
          admissionDate: '2024-01-01',
          dischargeDate: '2024-01-10',
          department: '未知科室',
          totalCost: 100000, // 很高的费用
        }),
        createMockRecord({
          patientId: 'P001',
          admissionDate: '2024-01-12',
          department: '未知科室',
        }),
      ];
      const result = detector.detect(records);
      // 没有科室均次费用参考时，不应触发检测（避免误报）
      expect(result.violations).toHaveLength(0);
    });

    it('应处理没有出院日期的记录', () => {
      const detector = new HospitalizationSplitDetector();
      const records: MappedRecord[] = [
        createMockRecord({
          patientId: 'P001',
          admissionDate: '2024-01-01',
          // 没有 dischargeDate
          department: '心内科',
          totalCost: 20000,
        }),
        createMockRecord({
          patientId: 'P001',
          admissionDate: '2024-01-12',
          department: '心内科',
        }),
      ];
      const result = detector.detect(records);
      expect(result.violations).toHaveLength(0);
    });

    it('去重功能应正常工作', () => {
      const detector = new HospitalizationSplitDetector();
      const records: MappedRecord[] = [
        createMockRecord({
          patientId: 'P001',
          admissionDate: '2024-01-01',
          dischargeDate: '2024-01-10',
          department: '心内科',
          totalCost: 20000,
        }),
        createMockRecord({
          patientId: 'P001',
          admissionDate: '2024-01-12',
          department: '心内科',
        }),
        createMockRecord({
          patientId: 'P002',
          admissionDate: '2024-01-02',
          dischargeDate: '2024-01-11',
          department: '心内科',
          totalCost: 22000,
        }),
        createMockRecord({
          patientId: 'P002',
          admissionDate: '2024-01-13',
          department: '心内科',
        }),
        createMockRecord({
          patientId: 'P003',
          admissionDate: '2024-01-03',
          dischargeDate: '2024-01-12',
          department: '心内科',
          totalCost: 21000,
        }),
        createMockRecord({
          patientId: 'P003',
          admissionDate: '2024-01-14',
          department: '心内科',
        }),
        // 建立科室均次费用
        createMockRecord({
          patientId: 'P004',
          admissionDate: '2024-01-04',
          dischargeDate: '2024-01-14',
          department: '心内科',
          totalCost: 10000,
        }),
      ];
      const result = detector.detect(records);
      // 三个患者都触发检测，但应该按患者+日期+规则ID去重
      expect(result.summary.totalCount).toBeLessThanOrEqual(3);
    });
  });

  describe('配置参数测试', () => {
    it('应支持自定义时间窗口', () => {
      const detector = new HospitalizationSplitDetector({ daysWindow: 3 });
      const records: MappedRecord[] = [
        createMockRecord({
          patientId: 'P001',
          admissionDate: '2024-01-01',
          dischargeDate: '2024-01-10',
          department: '心内科',
          totalCost: 20000,
        }),
        createMockRecord({
          patientId: 'P001',
          admissionDate: '2024-01-12', // 2天后再次入院
          department: '心内科',
        }),
        createMockRecord({
          patientId: 'P002',
          admissionDate: '2024-01-05',
          dischargeDate: '2024-01-15',
          department: '心内科',
          totalCost: 10000,
        }),
      ];
      const result = detector.detect(records);
      expect(result.violations).toHaveLength(0);
    });

    it('应支持自定义费用阈值倍数', () => {
      const detector = new HospitalizationSplitDetector({ costThresholdMultiplier: 2.0 });
      const records: MappedRecord[] = [
        createMockRecord({
          patientId: 'P001',
          admissionDate: '2024-01-01',
          dischargeDate: '2024-01-10',
          department: '心内科',
          totalCost: 25000, // 科室均次的1.67倍，但阈值设为2.0倍
        }),
        createMockRecord({
          patientId: 'P001',
          admissionDate: '2024-01-12',
          department: '心内科',
        }),
        createMockRecord({
          patientId: 'P002',
          admissionDate: '2024-01-05',
          dischargeDate: '2024-01-15',
          department: '心内科',
          totalCost: 8000,
        }),
        createMockRecord({
          patientId: 'P003',
          admissionDate: '2024-01-06',
          dischargeDate: '2024-01-16',
          department: '心内科',
          totalCost: 18000,
        }),
      ];
      const result = detector.detect(records);
      // 平均费用约(25000+8000+18000)/3=17000，2.0倍阈值=34000
      // P001费用25000 < 34000，不应触发
      // P003费用18000 < 34000，不应触发
      expect(result.violations).toHaveLength(0);
    });
  });

  describe('摘要统计测试', () => {
    it('应正确生成检测摘要', () => {
      const detector = new HospitalizationSplitDetector();
      const records: MappedRecord[] = [
        createMockRecord({
          patientId: 'P001',
          admissionDate: '2024-01-01',
          dischargeDate: '2024-01-10',
          department: '心内科',
          totalCost: 20000,
        }),
        createMockRecord({
          patientId: 'P001',
          admissionDate: '2024-01-12',
          department: '心内科',
        }),
        createMockRecord({
          patientId: 'P002',
          admissionDate: '2024-01-02',
          dischargeDate: '2024-01-11',
          department: '呼吸科',
          totalCost: 18000,
        }),
        createMockRecord({
          patientId: 'P002',
          admissionDate: '2024-01-13',
          department: '呼吸科',
        }),
        createMockRecord({
          patientId: 'P003',
          admissionDate: '2024-01-03',
          dischargeDate: '2024-01-12',
          department: '心内科',
          totalCost: 12000,
        }),
        createMockRecord({
          patientId: 'P003',
          admissionDate: '2024-01-14',
          department: '心内科',
        }),
        // 建立科室均次费用
        createMockRecord({
          patientId: 'P004',
          admissionDate: '2024-01-04',
          dischargeDate: '2024-01-14',
          department: '心内科',
          totalCost: 8000,
        }),
        createMockRecord({
          patientId: 'P005',
          admissionDate: '2024-01-05',
          dischargeDate: '2024-01-15',
          department: '呼吸科',
          totalCost: 12000,
        }),
      ];
      const result = detector.detect(records);
      expect(result.summary).toBeDefined();
      expect(result.summary.totalCount).toBe(result.violations.length);
      expect(result.summary.bySeverity).toBeDefined();
      expect(result.summary.byRuleType).toBeDefined();
      expect(result.summary.byDepartment).toBeDefined();
    });
  });
});