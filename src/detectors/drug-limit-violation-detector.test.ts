import { describe, it, expect, beforeEach } from 'vitest';
import { DrugLimitViolationDetector } from './drug-limit-violation-detector';
import { ViolationSeverity } from '../domain/violation-severity';

function createOrderRecord(overrides: Record<string, unknown> & { patientId: string; drugName: string }): Record<string, unknown> {
  return {
    patientId: '',
    patientName: '',
    drugName: '',
    department: '',
    dosage: 0,
    frequency: 1,
    startDate: '2024-01-15',
    rawRecord: {},
    ...overrides,
  };
}

function createDiagnosisRecord(overrides: Record<string, unknown> & { patientId: string; diagnosisName: string }): Record<string, unknown> {
  return {
    patientId: '',
    patientName: '',
    diagnosisName: '',
    department: '',
    recordDate: '2024-01-15',
    rawRecord: {},
    ...overrides,
  };
}

describe('DrugLimitViolationDetector', () => {
  describe('基本功能测试', () => {
    it('应正确实例化检测器', () => {
      const detector = new DrugLimitViolationDetector();
      expect(detector).toBeDefined();
      expect(detector.getConfig().ruleId).toBe('b05');
      expect(detector.getConfig().ruleName).toBe('疑似超限用药');
    });

    it('应使用自定义配置', () => {
      const detector = new DrugLimitViolationDetector({
        checkIndication: false,
        checkDosage: true,
      });
      const config = detector.getConfig();
      expect(config.checkIndication).toBe(false);
      expect(config.checkDosage).toBe(true);
    });
  });

  describe('正常数据测试（无超限用药）', () => {
    it('空数据应返回空结果', () => {
      const detector = new DrugLimitViolationDetector();
      const result = detector.detect([], []);
      expect(result.violations).toHaveLength(0);
      expect(result.summary.totalCount).toBe(0);
    });

    it('无匹配规则时应返回空结果', () => {
      const detector = new DrugLimitViolationDetector();
      detector.addDrugLimitRule({ drugName: '阿莫西林胶囊', dailyDosageLimit: 3000 });
      const orders = [createOrderRecord({ patientId: 'P001', drugName: '头孢克肟' })];
      const result = detector.detect(orders, []);
      expect(result.violations).toHaveLength(0);
    });

    it('剂量在限制范围内应返回空结果', () => {
      const detector = new DrugLimitViolationDetector();
      detector.addDrugLimitRule({ drugName: '阿莫西林胶囊', dailyDosageLimit: 3000 });
      const orders = [createOrderRecord({ patientId: 'P001', drugName: '阿莫西林胶囊', dosage: 500, frequency: 3 })];
      const result = detector.detect(orders, []);
      expect(result.violations).toHaveLength(0);
    });
  });

  describe('剂量超限检测', () => {
    it('应检测到日剂量超限', () => {
      const detector = new DrugLimitViolationDetector();
      detector.addDrugLimitRule({ drugName: '测试药品', dailyDosageLimit: 1000 });
      const orders = [createOrderRecord({ patientId: 'P001', drugName: '测试药品', dosage: 500, frequency: 3 })];
      const result = detector.detect(orders, []);
      expect(result.violations).toHaveLength(1);
      expect(result.violations[0].severity).toBe(ViolationSeverity.WARNING);
      expect(result.violations[0].detail).toContain('日剂量');
    });

    it('应检测到单次剂量超限', () => {
      const detector = new DrugLimitViolationDetector();
      detector.addDrugLimitRule({ drugName: '测试药品', singleDosageLimit: 500 });
      const orders = [createOrderRecord({ patientId: 'P001', drugName: '测试药品', dosage: 1000, frequency: 1 })];
      const result = detector.detect(orders, []);
      expect(result.violations).toHaveLength(1);
      expect(result.violations[0].detail).toContain('单次剂量');
    });

    it('应检测到频次超限', () => {
      const detector = new DrugLimitViolationDetector();
      detector.addDrugLimitRule({ drugName: '测试药品', frequencyLimit: 3 });
      const orders = [createOrderRecord({ patientId: 'P001', drugName: '测试药品', dosage: 100, frequency: 5 })];
      const result = detector.detect(orders, []);
      expect(result.violations).toHaveLength(1);
      expect(result.violations[0].detail).toContain('频次');
    });
  });

  describe('适应症检测', () => {
    it('应检测到诊断不在允许列表内', () => {
      const detector = new DrugLimitViolationDetector();
      detector.addDrugLimitRule({ drugName: '测试药品', allowedDiagnoses: ['细菌感染', '肺炎'] });
      const orders = [createOrderRecord({ patientId: 'P001', drugName: '测试药品' })];
      const diagnoses = [createDiagnosisRecord({ patientId: 'P001', diagnosisName: '胃炎' })];
      const result = detector.detect(orders, diagnoses);
      expect(result.violations).toHaveLength(1);
    });

    it('无诊断记录时应检测到疑似超限', () => {
      const detector = new DrugLimitViolationDetector();
      detector.addDrugLimitRule({ drugName: '测试药品', allowedDiagnoses: ['细菌感染'] });
      const orders = [createOrderRecord({ patientId: 'P001', drugName: '测试药品' })];
      const result = detector.detect(orders, []);
      expect(result.violations).toHaveLength(1);
    });

    it('禁用适应症检查时应跳过', () => {
      const detector = new DrugLimitViolationDetector({ checkIndication: false });
      detector.addDrugLimitRule({ drugName: '测试药品', allowedDiagnoses: ['细菌感染'] });
      const orders = [createOrderRecord({ patientId: 'P001', drugName: '测试药品' })];
      const diagnoses = [createDiagnosisRecord({ patientId: 'P001', diagnosisName: '胃炎' })];
      const result = detector.detect(orders, diagnoses);
      expect(result.violations).toHaveLength(0);
    });
  });

  describe('规则管理测试', () => {
    it('应支持添加单条规则', () => {
      const detector = new DrugLimitViolationDetector();
      detector.addDrugLimitRule({ drugName: '药品A', dailyDosageLimit: 100 });
      expect(detector.getConfig().drugLimitRules).toHaveLength(1);
    });

    it('应支持清除所有规则', () => {
      const detector = new DrugLimitViolationDetector();
      detector.addDrugLimitRule({ drugName: '药品A', dailyDosageLimit: 100 });
      detector.clearRules();
      expect(detector.getConfig().drugLimitRules).toHaveLength(0);
    });
  });

  describe('字段别名支持测试', () => {
    it('应支持中文别名', () => {
      const detector = new DrugLimitViolationDetector();
      detector.addDrugLimitRule({ drugName: '测试药品', dailyDosageLimit: 1000 });
      const orders = [{ '患者ID': 'P001', '药品名称': '测试药品', '单次剂量': 1000, '频次': 3, '开始日期': '2024-01-15', '科室': '呼吸科' }];
      const result = detector.detect(orders, []);
      expect(result.violations).toHaveLength(1);
    });

    it('应支持下划线字段名', () => {
      const detector = new DrugLimitViolationDetector();
      detector.addDrugLimitRule({ drugName: '测试药品', dailyDosageLimit: 1000 });
      const orders = [{ patient_id: 'P001', drug_name: '测试药品', dosage: 1000, frequency: 3, start_date: '2024-01-15', department: '呼吸科' }];
      const result = detector.detect(orders, []);
      expect(result.violations).toHaveLength(1);
    });
  });

  describe('去重功能测试', () => {
    it('同一患者多条医嘱应只产生一条违规', () => {
      const detector = new DrugLimitViolationDetector();
      detector.addDrugLimitRule({ drugName: '测试药品', dailyDosageLimit: 1000 });
      const orders = [
        createOrderRecord({ patientId: 'P001', drugName: '测试药品', dosage: 500, frequency: 3 }),
        createOrderRecord({ patientId: 'P001', drugName: '测试药品', dosage: 500, frequency: 3 }),
      ];
      const result = detector.detect(orders, []);
      expect(result.violations).toHaveLength(1);
    });
  });

  describe('摘要统计测试', () => {
    it('应正确生成检测摘要', () => {
      const detector = new DrugLimitViolationDetector();
      detector.addDrugLimitRule({ drugName: '测试药品', dailyDosageLimit: 1000 });
      const orders = [
        createOrderRecord({ patientId: 'P001', drugName: '测试药品', dosage: 600, frequency: 3, department: '心内科' }),
        createOrderRecord({ patientId: 'P002', drugName: '测试药品', dosage: 600, frequency: 3, department: '呼吸科' }),
      ];
      const result = detector.detect(orders, []);
      expect(result.summary.totalCount).toBe(2);
      expect(result.summary.bySeverity.warning).toBe(2);
      expect(result.summary.byDepartment['心内科']).toBe(1);
    });
  });
});
