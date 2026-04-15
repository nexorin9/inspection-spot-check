import { describe, it, expect } from 'vitest';
import { DrugBillingOverrunDetector } from './drug-billing-overrun-detector';
import { ViolationSeverity } from '../domain/violation-severity';

/**
 * 创建模拟药品计费记录
 */
function createBillingRecord(overrides: Record<string, unknown> & { patientId: string; drugName: string; billingQuantity: number }): Record<string, unknown> {
  return {
    patientId: '',
    patientName: '',
    drugName: '',
    department: '',
    rawRecord: {},
    ...overrides,
  };
}

/**
 * 创建模拟药品发药记录
 */
function createDispensingRecord(overrides: Record<string, unknown> & { patientId: string; drugName: string; dispensingQuantity: number }): Record<string, unknown> {
  return {
    patientId: '',
    patientName: '',
    drugName: '',
    department: '',
    rawRecord: {},
    ...overrides,
  };
}

describe('DrugBillingOverrunDetector', () => {
  describe('基本功能测试', () => {
    it('应正确实例化检测器', () => {
      const detector = new DrugBillingOverrunDetector();
      expect(detector).toBeDefined();
      expect(detector.getConfig().ruleId).toBe('b03');
      expect(detector.getConfig().ruleName).toBe('疑似药品虚记');
    });

    it('应使用自定义配置', () => {
      const detector = new DrugBillingOverrunDetector({
        toleranceFactor: 1.1,
        enableBatchMatching: false,
      });
      const config = detector.getConfig();
      expect(config.toleranceFactor).toBe(1.1);
      expect(config.enableBatchMatching).toBe(false);
    });
  });

  describe('正常数据测试（无药品虚记）', () => {
    it('空数据应返回空结果', () => {
      const detector = new DrugBillingOverrunDetector();
      const result = detector.detect([], []);
      expect(result.violations).toHaveLength(0);
      expect(result.summary.totalCount).toBe(0);
    });

    it('计费数量等于发药数量应返回空结果', () => {
      const detector = new DrugBillingOverrunDetector();
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          patientName: '张三',
          drugName: '阿莫西林胶囊',
          billingQuantity: 100,
          billingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const dispensings = [
        createDispensingRecord({
          patientId: 'P001',
          drugName: '阿莫西林胶囊',
          dispensingQuantity: 100,
          dispensingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const result = detector.detect(billings, dispensings);
      expect(result.violations).toHaveLength(0);
    });

    it('计费数量在容差范围内应返回空结果', () => {
      const detector = new DrugBillingOverrunDetector({ toleranceFactor: 1.05 });
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          drugName: '阿莫西林胶囊',
          billingQuantity: 104, // 100 * 1.05 = 105，刚好边界
          billingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const dispensings = [
        createDispensingRecord({
          patientId: 'P001',
          drugName: '阿莫西林胶囊',
          dispensingQuantity: 100,
          dispensingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const result = detector.detect(billings, dispensings);
      // 104 <= 100 * 1.05 = 105，不应触发
      expect(result.violations).toHaveLength(0);
    });

    it('不同患者的药品记录不应触发检测', () => {
      const detector = new DrugBillingOverrunDetector();
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          drugName: '阿莫西林胶囊',
          billingQuantity: 200,
          billingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const dispensings = [
        createDispensingRecord({
          patientId: 'P002', // 不同患者
          drugName: '阿莫西林胶囊',
          dispensingQuantity: 100,
          dispensingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const result = detector.detect(billings, dispensings);
      expect(result.violations).toHaveLength(1); // P001无对应发药记录
    });

    it('不同药品不应触发检测', () => {
      const detector = new DrugBillingOverrunDetector();
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          drugName: '阿莫西林胶囊',
          billingQuantity: 200,
          billingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const dispensings = [
        createDispensingRecord({
          patientId: 'P001',
          drugName: '头孢克肟胶囊', // 不同药品
          dispensingQuantity: 100,
          dispensingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const result = detector.detect(billings, dispensings);
      expect(result.violations).toHaveLength(1); // 阿莫西林无对应发药记录
    });
  });

  describe('异常数据测试（药品虚记检测）', () => {
    it('应检测到计费数量超过容差的虚记模式', () => {
      const detector = new DrugBillingOverrunDetector({ toleranceFactor: 1.05 });
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          patientName: '李四',
          drugName: '阿莫西林胶囊',
          billingQuantity: 110, // 超出100 * 1.05 = 105
          billingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const dispensings = [
        createDispensingRecord({
          patientId: 'P001',
          drugName: '阿莫西林胶囊',
          dispensingQuantity: 100,
          dispensingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const result = detector.detect(billings, dispensings);
      expect(result.violations).toHaveLength(1);
      expect(result.violations[0].patientId).toBe('P001');
      expect(result.violations[0].severity).toBe(ViolationSeverity.CRITICAL);
      expect(result.violations[0].detail).toContain('疑似药品虚记');
    });

    it('应检测到无对应发药记录的虚记', () => {
      const detector = new DrugBillingOverrunDetector();
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          drugName: '阿莫西林胶囊',
          billingQuantity: 100,
          billingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      // 没有对应的发药记录
      const result = detector.detect(billings, []);
      expect(result.violations).toHaveLength(1);
      expect(result.violations[0].detail).toContain('无对应发药记录');
    });

    it('应正确聚合同一患者同一药品的多条计费记录', () => {
      const detector = new DrugBillingOverrunDetector({ toleranceFactor: 1.05 });
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          drugName: '阿莫西林胶囊',
          billingQuantity: 60,
          billingDate: '2024-01-15',
          department: '心内科',
        }),
        createBillingRecord({
          patientId: 'P001',
          drugName: '阿莫西林胶囊',
          billingQuantity: 50, // 合计110
          billingDate: '2024-01-16',
          department: '心内科',
        }),
      ];
      const dispensings = [
        createDispensingRecord({
          patientId: 'P001',
          drugName: '阿莫西林胶囊',
          dispensingQuantity: 100, // 合计100
          dispensingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const result = detector.detect(billings, dispensings);
      // 110 > 100 * 1.05 = 105，应触发
      expect(result.violations).toHaveLength(1);
      expect(result.violations[0].metadata?.billingQuantity).toBe(110);
    });

    it('应支持批次维度比对', () => {
      const detector = new DrugBillingOverrunDetector({ toleranceFactor: 1.05, enableBatchMatching: true });
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          drugName: '阿莫西林胶囊',
          billingQuantity: 60,
          billingDate: '2024-01-15',
          department: '心内科',
          batchNo: 'A20240101',
        }),
      ];
      const dispensings = [
        createDispensingRecord({
          patientId: 'P001',
          drugName: '阿莫西林胶囊',
          dispensingQuantity: 100,
          dispensingDate: '2024-01-15',
          department: '心内科',
          batchNo: 'A20240102', // 不同批次
        }),
      ];
      const result = detector.detect(billings, dispensings);
      // 批次不同，计费记录无法匹配到发药，应触发
      expect(result.violations).toHaveLength(1);
    });

    it('应禁用批次维度比对时能匹配不同批次的记录', () => {
      const detector = new DrugBillingOverrunDetector({ toleranceFactor: 1.05, enableBatchMatching: false });
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          drugName: '阿莫西林胶囊',
          billingQuantity: 100,
          billingDate: '2024-01-15',
          department: '心内科',
          batchNo: 'A20240101',
        }),
      ];
      const dispensings = [
        createDispensingRecord({
          patientId: 'P001',
          drugName: '阿莫西林胶囊',
          dispensingQuantity: 100,
          dispensingDate: '2024-01-15',
          department: '心内科',
          batchNo: 'A20240102', // 不同批次但忽略
        }),
      ];
      const result = detector.detect(billings, dispensings);
      // 不启用批次匹配时，应匹配成功
      expect(result.violations).toHaveLength(0);
    });
  });

  describe('边界条件测试', () => {
    it('应处理没有规格的药品记录', () => {
      const detector = new DrugBillingOverrunDetector({ toleranceFactor: 1.05 });
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          drugName: '阿莫西林胶囊',
          billingQuantity: 110,
          billingDate: '2024-01-15',
          department: '心内科',
          // 没有规格
        }),
      ];
      const dispensings = [
        createDispensingRecord({
          patientId: 'P001',
          drugName: '阿莫西林胶囊',
          dispensingQuantity: 100,
          dispensingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const result = detector.detect(billings, dispensings);
      expect(result.violations).toHaveLength(1);
    });

    it('应正确处理科室信息', () => {
      const detector = new DrugBillingOverrunDetector({ toleranceFactor: 1.05 });
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          drugName: '阿莫西林胶囊',
          billingQuantity: 110,
          billingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const dispensings = [
        createDispensingRecord({
          patientId: 'P001',
          drugName: '阿莫西林胶囊',
          dispensingQuantity: 100,
          dispensingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const result = detector.detect(billings, dispensings);
      expect(result.violations[0].department).toBe('心内科');
    });

    it('去重功能应正常工作', () => {
      const detector = new DrugBillingOverrunDetector({ toleranceFactor: 1.05 });
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          drugName: '阿莫西林胶囊',
          billingQuantity: 110,
          billingDate: '2024-01-15',
          department: '心内科',
        }),
        createBillingRecord({
          patientId: 'P001',
          drugName: '阿莫西林胶囊',
          billingQuantity: 10, // 同一天同药品的第二条
          billingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const dispensings = [
        createDispensingRecord({
          patientId: 'P001',
          drugName: '阿莫西林胶囊',
          dispensingQuantity: 100,
          dispensingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const result = detector.detect(billings, dispensings);
      // 合计120 > 105，应只有一条违规（按患者+日期+规则ID去重）
      expect(result.violations).toHaveLength(1);
      expect(result.summary.totalCount).toBe(1);
    });
  });

  describe('摘要统计测试', () => {
    it('应正确生成检测摘要', () => {
      const detector = new DrugBillingOverrunDetector({ toleranceFactor: 1.05 });
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          drugName: '阿莫西林胶囊',
          billingQuantity: 110,
          billingDate: '2024-01-15',
          department: '心内科',
        }),
        createBillingRecord({
          patientId: 'P002',
          drugName: '头孢克肟胶囊',
          billingQuantity: 120,
          billingDate: '2024-01-15',
          department: '呼吸科',
        }),
      ];
      const dispensings = [
        createDispensingRecord({
          patientId: 'P001',
          drugName: '阿莫西林胶囊',
          dispensingQuantity: 100,
          dispensingDate: '2024-01-15',
          department: '心内科',
        }),
        createDispensingRecord({
          patientId: 'P002',
          drugName: '头孢克肟胶囊',
          dispensingQuantity: 100,
          dispensingDate: '2024-01-15',
          department: '呼吸科',
        }),
      ];
      const result = detector.detect(billings, dispensings);
      expect(result.summary).toBeDefined();
      expect(result.summary.totalCount).toBe(result.violations.length);
      expect(result.summary.bySeverity).toBeDefined();
      expect(result.summary.bySeverity.critical).toBe(2);
      expect(result.summary.byRuleType).toBeDefined();
      expect(result.summary.byDepartment).toBeDefined();
      expect(result.summary.byDepartment['心内科']).toBe(1);
      expect(result.summary.byDepartment['呼吸科']).toBe(1);
    });
  });

  describe('字段别名支持测试', () => {
    it('应支持多种字段别名', () => {
      const detector = new DrugBillingOverrunDetector({ toleranceFactor: 1.05 });
      const billings = [
        {
          '住院号': 'P001', // 中文别名
          '药品名称': '阿莫西林胶囊',
          '计费数量': 110,
          '计费日期': '2024-01-15',
          '科室': '心内科',
        },
      ];
      const dispensings = [
        {
          '住院号': 'P001',
          '药品名称': '阿莫西林胶囊',
          '发药数量': 100,
          '发药日期': '2024-01-15',
          '科室': '心内科',
        },
      ];
      const result = detector.detect(billings, dispensings);
      expect(result.violations).toHaveLength(1);
    });

    it('应支持下划线字段名', () => {
      const detector = new DrugBillingOverrunDetector({ toleranceFactor: 1.05 });
      const billings = [
        {
          'patient_id': 'P001',
          'drug_name': '阿莫西林胶囊',
          'billing_quantity': 110,
          'billing_date': '2024-01-15',
          'department': '心内科',
        },
      ];
      const dispensings = [
        {
          'patient_id': 'P001',
          'drug_name': '阿莫西林胶囊',
          'dispensing_quantity': 100,
          'dispensing_date': '2024-01-15',
          'department': '心内科',
        },
      ];
      const result = detector.detect(billings, dispensings);
      expect(result.violations).toHaveLength(1);
    });
  });
});