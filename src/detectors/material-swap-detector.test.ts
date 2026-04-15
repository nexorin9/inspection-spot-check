import { describe, it, expect } from 'vitest';
import { MaterialSwapDetector } from './material-swap-detector';
import { ViolationSeverity } from '../domain/violation-severity';

/**
 * 创建模拟耗材计费记录
 */
function createBillingRecord(overrides: Record<string, unknown> & { patientId: string; materialName: string; billingQuantity: number }): Record<string, unknown> {
  return {
    patientId: '',
    patientName: '',
    materialName: '',
    specification: '',
    brand: '',
    department: '',
    rawRecord: {},
    ...overrides,
  };
}

/**
 * 创建模拟耗材领用记录
 */
function createDispensingRecord(overrides: Record<string, unknown> & { patientId: string; materialName: string; dispensingQuantity: number }): Record<string, unknown> {
  return {
    patientId: '',
    patientName: '',
    materialName: '',
    specification: '',
    brand: '',
    department: '',
    rawRecord: {},
    ...overrides,
  };
}

describe('MaterialSwapDetector', () => {
  describe('基本功能测试', () => {
    it('应正确实例化检测器', () => {
      const detector = new MaterialSwapDetector();
      expect(detector).toBeDefined();
      expect(detector.getConfig().ruleId).toBe('b04');
      expect(detector.getConfig().ruleName).toBe('疑似串换项目');
    });

    it('应使用自定义配置', () => {
      const detector = new MaterialSwapDetector({
        fuzzyMatch: false,
        brandMappings: [{ billingBrand: 'A', dispensingBrand: 'B', swappable: true }],
      });
      const config = detector.getConfig();
      expect(config.fuzzyMatch).toBe(false);
      expect(config.brandMappings).toHaveLength(1);
    });
  });

  describe('正常数据测试（无串换项目）', () => {
    it('空数据应返回空结果', () => {
      const detector = new MaterialSwapDetector();
      const result = detector.detect([], []);
      expect(result.violations).toHaveLength(0);
      expect(result.summary.totalCount).toBe(0);
    });

    it('计费品牌与领用品牌一致应返回空结果', () => {
      const detector = new MaterialSwapDetector();
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          patientName: '张三',
          materialName: '一次性注射器',
          brand: '强生牌',
          billingQuantity: 100,
          billingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const dispensings = [
        createDispensingRecord({
          patientId: 'P001',
          materialName: '一次性注射器',
          brand: '强生牌',
          dispensingQuantity: 100,
          dispensingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const result = detector.detect(billings, dispensings);
      expect(result.violations).toHaveLength(0);
    });

    it('不同患者的耗材记录不应触发检测', () => {
      const detector = new MaterialSwapDetector();
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          materialName: '一次性注射器',
          brand: '强生牌',
          billingQuantity: 100,
          billingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const dispensings = [
        createDispensingRecord({
          patientId: 'P002', // 不同患者
          materialName: '一次性注射器',
          brand: '强生牌',
          dispensingQuantity: 100,
          dispensingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const result = detector.detect(billings, dispensings);
      // 无匹配记录但也不会触发品牌串换
      expect(result.violations).toHaveLength(0);
    });

    it('不同耗材名称不应触发检测', () => {
      const detector = new MaterialSwapDetector();
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          materialName: '一次性注射器',
          brand: '强生牌',
          billingQuantity: 100,
          billingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const dispensings = [
        createDispensingRecord({
          patientId: 'P001',
          materialName: '一次性输液器', // 不同耗材
          brand: '强生牌',
          dispensingQuantity: 100,
          dispensingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const result = detector.detect(billings, dispensings);
      // 耗材不匹配
      expect(result.violations).toHaveLength(0);
    });

    it('无品牌记录不应触发检测', () => {
      const detector = new MaterialSwapDetector();
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          materialName: '一次性注射器',
          billingQuantity: 100,
          billingDate: '2024-01-15',
          department: '心内科',
          // 无品牌
        }),
      ];
      const dispensings = [
        createDispensingRecord({
          patientId: 'P001',
          materialName: '一次性注射器',
          dispensingQuantity: 100,
          dispensingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const result = detector.detect(billings, dispensings);
      expect(result.violations).toHaveLength(0);
    });
  });

  describe('异常数据测试（串换项目检测）', () => {
    it('应检测到计费品牌与领用品牌不符的串换模式', () => {
      const detector = new MaterialSwapDetector({ fuzzyMatch: false });
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          patientName: '李四',
          materialName: '冠脉支架',
          brand: 'A品牌',
          billingQuantity: 1,
          billingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const dispensings = [
        createDispensingRecord({
          patientId: 'P001',
          materialName: '冠脉支架',
          brand: 'B品牌', // 与计费品牌不符
          dispensingQuantity: 1,
          dispensingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const result = detector.detect(billings, dispensings);
      expect(result.violations).toHaveLength(1);
      expect(result.violations[0].patientId).toBe('P001');
      expect(result.violations[0].severity).toBe(ViolationSeverity.WARNING);
      expect(result.violations[0].detail).toContain('疑似串换项目');
      expect(result.violations[0].metadata?.billingBrand).toBe('A品牌');
      expect(result.violations[0].metadata?.dispensingBrand).toBe('B品牌');
    });

    it('应检测到计费品牌与领用品牌缺失的不匹配', () => {
      const detector = new MaterialSwapDetector({ fuzzyMatch: false });
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          materialName: '冠脉支架',
          brand: 'A品牌',
          billingQuantity: 1,
          billingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const dispensings = [
        createDispensingRecord({
          patientId: 'P001',
          materialName: '冠脉支架',
          dispensingQuantity: 1,
          dispensingDate: '2024-01-15',
          department: '心内科',
          // 无品牌记录
        }),
      ];
      const result = detector.detect(billings, dispensings);
      expect(result.violations).toHaveLength(1);
      expect(result.violations[0].detail).toContain('领用记录无品牌信息');
    });

    it('应支持品牌映射表中的可互换品牌', () => {
      const detector = new MaterialSwapDetector({
        fuzzyMatch: true,
        brandMappings: [{ billingBrand: 'A品牌', dispensingBrand: 'B品牌', swappable: true }],
      });
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          materialName: '冠脉支架',
          brand: 'A品牌',
          billingQuantity: 1,
          billingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const dispensings = [
        createDispensingRecord({
          patientId: 'P001',
          materialName: '冠脉支架',
          brand: 'B品牌',
          dispensingQuantity: 1,
          dispensingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const result = detector.detect(billings, dispensings);
      // A品牌和B品牌在映射表中配置为可互换，不应触发
      expect(result.violations).toHaveLength(0);
    });

    it('应支持模糊匹配（包含关系）', () => {
      const detector = new MaterialSwapDetector({ fuzzyMatch: true });
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          materialName: '冠脉支架',
          brand: '强生（中国）医疗器材有限公司',
          billingQuantity: 1,
          billingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const dispensings = [
        createDispensingRecord({
          patientId: 'P001',
          materialName: '冠脉支架',
          brand: '强生',
          dispensingQuantity: 1,
          dispensingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const result = detector.detect(billings, dispensings);
      // 强生包含强生，应匹配成功
      expect(result.violations).toHaveLength(0);
    });

    it('应支持模糊匹配（相似度匹配）', () => {
      const detector = new MaterialSwapDetector({ fuzzyMatch: true });
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          materialName: '冠脉支架',
          brand: '强生牌',
          billingQuantity: 1,
          billingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const dispensings = [
        createDispensingRecord({
          patientId: 'P001',
          materialName: '冠脉支架',
          brand: '强生',
          dispensingQuantity: 1,
          dispensingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const result = detector.detect(billings, dispensings);
      // 相似度>=0.8，应匹配成功
      expect(result.violations).toHaveLength(0);
    });

    it('禁用模糊匹配后应精确比对', () => {
      const detector = new MaterialSwapDetector({ fuzzyMatch: false });
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          materialName: '冠脉支架',
          brand: '强生牌',
          billingQuantity: 1,
          billingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const dispensings = [
        createDispensingRecord({
          patientId: 'P001',
          materialName: '冠脉支架',
          brand: '强生', // 轻微差异
          dispensingQuantity: 1,
          dispensingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const result = detector.detect(billings, dispensings);
      // 禁用模糊匹配，精确比对失败
      expect(result.violations).toHaveLength(1);
    });
  });

  describe('边界条件测试', () => {
    it('应处理没有规格的耗材记录', () => {
      const detector = new MaterialSwapDetector({ fuzzyMatch: false });
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          materialName: '冠脉支架',
          brand: 'A品牌',
          billingQuantity: 1,
          billingDate: '2024-01-15',
          department: '心内科',
          // 没有规格
        }),
      ];
      const dispensings = [
        createDispensingRecord({
          patientId: 'P001',
          materialName: '冠脉支架',
          brand: 'B品牌',
          dispensingQuantity: 1,
          dispensingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const result = detector.detect(billings, dispensings);
      expect(result.violations).toHaveLength(1);
    });

    it('应正确处理科室信息', () => {
      const detector = new MaterialSwapDetector({ fuzzyMatch: false });
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          materialName: '冠脉支架',
          brand: 'A品牌',
          billingQuantity: 1,
          billingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const dispensings = [
        createDispensingRecord({
          patientId: 'P001',
          materialName: '冠脉支架',
          brand: 'B品牌',
          dispensingQuantity: 1,
          dispensingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const result = detector.detect(billings, dispensings);
      expect(result.violations[0].department).toBe('心内科');
    });

    it('去重功能应正常工作', () => {
      const detector = new MaterialSwapDetector({ fuzzyMatch: false });
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          materialName: '冠脉支架',
          brand: 'A品牌',
          billingQuantity: 1,
          billingDate: '2024-01-15',
          department: '心内科',
        }),
        createBillingRecord({
          patientId: 'P001',
          materialName: '冠脉支架',
          brand: 'A品牌', // 同一天同品牌第二条
          billingQuantity: 1,
          billingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const dispensings = [
        createDispensingRecord({
          patientId: 'P001',
          materialName: '冠脉支架',
          brand: 'B品牌',
          dispensingQuantity: 2,
          dispensingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const result = detector.detect(billings, dispensings);
      // 两条计费都触发但应去重为一条
      expect(result.violations).toHaveLength(1);
      expect(result.summary.totalCount).toBe(1);
    });

    it('应正确处理品牌大小写差异', () => {
      const detector = new MaterialSwapDetector({ fuzzyMatch: false });
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          materialName: '冠脉支架',
          brand: 'Johnson',
          billingQuantity: 1,
          billingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const dispensings = [
        createDispensingRecord({
          patientId: 'P001',
          materialName: '冠脉支架',
          brand: 'JOHNSON',
          dispensingQuantity: 1,
          dispensingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const result = detector.detect(billings, dispensings);
      // 标准化后一致，应匹配成功
      expect(result.violations).toHaveLength(0);
    });
  });

  describe('摘要统计测试', () => {
    it('应正确生成检测摘要', () => {
      const detector = new MaterialSwapDetector({ fuzzyMatch: false });
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          materialName: '冠脉支架',
          brand: 'A品牌',
          billingQuantity: 1,
          billingDate: '2024-01-15',
          department: '心内科',
        }),
        createBillingRecord({
          patientId: 'P002',
          materialName: '起搏器',
          brand: 'X品牌',
          billingQuantity: 1,
          billingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const dispensings = [
        createDispensingRecord({
          patientId: 'P001',
          materialName: '冠脉支架',
          brand: 'B品牌',
          dispensingQuantity: 1,
          dispensingDate: '2024-01-15',
          department: '心内科',
        }),
        createDispensingRecord({
          patientId: 'P002',
          materialName: '起搏器',
          brand: 'Y品牌',
          dispensingQuantity: 1,
          dispensingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const result = detector.detect(billings, dispensings);
      expect(result.summary).toBeDefined();
      expect(result.summary.totalCount).toBe(result.violations.length);
      expect(result.summary.totalCount).toBe(2);
      expect(result.summary.bySeverity).toBeDefined();
      expect(result.summary.bySeverity.warning).toBe(2);
      expect(result.summary.byRuleType).toBeDefined();
      expect(result.summary.byRuleType['b04']).toBe(2);
      expect(result.summary.byDepartment).toBeDefined();
    });
  });

  describe('字段别名支持测试', () => {
    it('应支持多种字段别名', () => {
      const detector = new MaterialSwapDetector({ fuzzyMatch: false });
      const billings = [
        {
          'patientId': 'P001',
          'materialName': '冠脉支架',
          'brand': 'A品牌',
          'billingQuantity': 1,
          'billingDate': '2024-01-15',
          'department': '心内科',
        },
      ];
      const dispensings = [
        {
          'patientId': 'P001',
          'materialName': '冠脉支架',
          'brand': 'B品牌',
          'dispensingQuantity': 1,
          'dispensingDate': '2024-01-15',
          'department': '心内科',
        },
      ];
      const result = detector.detect(billings, dispensings);
      expect(result.violations).toHaveLength(1);
    });

    it('应支持下划线字段名', () => {
      const detector = new MaterialSwapDetector({ fuzzyMatch: false });
      const billings = [
        {
          'patient_id': 'P001',
          'material_name': '冠脉支架',
          'brand': 'A品牌',
          'billing_quantity': 1,
          'billing_date': '2024-01-15',
          'department': '心内科',
        },
      ];
      const dispensings = [
        {
          'patient_id': 'P001',
          'material_name': '冠脉支架',
          'brand': 'B品牌',
          'dispensing_quantity': 1,
          'dispensing_date': '2024-01-15',
          'department': '心内科',
        },
      ];
      const result = detector.detect(billings, dispensings);
      expect(result.violations).toHaveLength(1);
    });

    it('应支持中文别名', () => {
      const detector = new MaterialSwapDetector({ fuzzyMatch: false });
      const billings = [
        {
          '住院号': 'P001',
          '耗材名称': '冠脉支架',
          '品牌': 'A品牌',
          '计费数量': 1,
          '计费日期': '2024-01-15',
          '科室': '心内科',
        },
      ];
      const dispensings = [
        {
          '住院号': 'P001',
          '耗材名称': '冠脉支架',
          '品牌': 'B品牌',
          '领用数量': 1,
          '领用日期': '2024-01-15',
          '科室': '心内科',
        },
      ];
      const result = detector.detect(billings, dispensings);
      expect(result.violations).toHaveLength(1);
    });
  });

  describe('编辑距离算法测试', () => {
    it('应正确计算相同字符串的相似度', () => {
      const detector = new MaterialSwapDetector();
      // 直接调用内部方法的公开替代：相同品牌应该匹配
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          materialName: '支架',
          brand: 'ABC',
          billingQuantity: 1,
          billingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const dispensings = [
        createDispensingRecord({
          patientId: 'P001',
          materialName: '支架',
          brand: 'ABC',
          dispensingQuantity: 1,
          dispensingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const result = detector.detect(billings, dispensings);
      expect(result.violations).toHaveLength(0);
    });

    it('完全不同的字符串相似度应较低', () => {
      const detector = new MaterialSwapDetector({ fuzzyMatch: false });
      const billings = [
        createBillingRecord({
          patientId: 'P001',
          materialName: '支架',
          brand: 'AAAA',
          billingQuantity: 1,
          billingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const dispensings = [
        createDispensingRecord({
          patientId: 'P001',
          materialName: '支架',
          brand: 'BBBB',
          dispensingQuantity: 1,
          dispensingDate: '2024-01-15',
          department: '心内科',
        }),
      ];
      const result = detector.detect(billings, dispensings);
      expect(result.violations).toHaveLength(1);
    });
  });
});