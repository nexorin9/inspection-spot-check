import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DetectionCoordinator, InspectionTask } from './coordinator';
import { ViolationSeverity } from '../domain/violation-severity';
import { RuleLibrary } from '../domain/rule-library';

// Mock数据生成辅助函数
function createMockHospitalizationRecords() {
  return [
    // 正常患者 - 不会触发任何检测
    {
      patientId: 'P001',
      patientName: '张三',
      admissionDate: new Date('2024-01-01'),
      dischargeDate: new Date('2024-01-10'),
      department: '心内科',
      diagnosis: '冠心病',
      diagnosisCode: 'I25.103',
      totalCost: 15000,
    },
    // 挂床嫌疑患者 - 出院3天内以相似诊断再次入院
    {
      patientId: 'P002',
      patientName: '李四',
      admissionDate: new Date('2024-01-15'),
      dischargeDate: new Date('2024-01-20'),
      department: '呼吸科',
      diagnosis: '肺炎',
      diagnosisCode: 'J18.901',
      totalCost: 8000,
    },
    {
      patientId: 'P002',
      patientName: '李四',
      admissionDate: new Date('2024-01-22'), // 出院2天后再次入院
      dischargeDate: new Date('2024-01-28'),
      department: '呼吸科',
      diagnosis: '肺炎',
      diagnosisCode: 'J18.902', // 相似诊断（相同主分类J18）
      totalCost: 8500,
    },
    // 分解住院嫌疑患者 - 费用超标后短期内再次入院
    {
      patientId: 'P003',
      patientName: '王五',
      admissionDate: new Date('2024-02-01'),
      dischargeDate: new Date('2024-02-15'),
      department: '骨科',
      diagnosis: '骨折',
      diagnosisCode: 'S72.001',
      totalCost: 45000, // 超过科室均次费用的1.5倍
    },
    {
      patientId: 'P003',
      patientName: '王五',
      admissionDate: new Date('2024-02-18'), // 出院3天后再次入院
      dischargeDate: new Date('2024-02-25'),
      department: '骨科',
      diagnosis: '骨折术后',
      diagnosisCode: 'S72.002',
      totalCost: 12000,
    },
  ];
}

function createMockDrugBillingRecords() {
  return [
    // 正常计费
    {
      patientId: 'P001',
      patientName: '张三',
      drugName: '阿司匹林',
      specification: '100mg*30片',
      billingQuantity: 100,
      billingDate: new Date('2024-01-05'),
      department: '心内科',
    },
    // 药品虚记嫌疑 - 计费数量远大于实际发药
    {
      patientId: 'P004',
      patientName: '赵六',
      drugName: '头孢克肟',
      specification: '0.1g*6片',
      billingQuantity: 200,
      billingDate: new Date('2024-01-10'),
      department: '感染科',
    },
  ];
}

function createMockDrugDispensingRecords() {
  return [
    // 正常发药
    {
      patientId: 'P001',
      patientName: '张三',
      drugName: '阿司匹林',
      specification: '100mg*30片',
      dispensingQuantity: 100,
      dispensingDate: new Date('2024-01-05'),
      department: '心内科',
    },
    // 头孢克肟发药记录
    {
      patientId: 'P004',
      patientName: '赵六',
      drugName: '头孢克肟',
      specification: '0.1g*6片',
      dispensingQuantity: 50, // 计费200，发药50，超出容差
      dispensingDate: new Date('2024-01-10'),
      department: '感染科',
    },
  ];
}

function createMockMedicalOrderRecords() {
  return [
    // 正常医嘱
    {
      patientId: 'P001',
      patientName: '张三',
      drugName: '阿司匹林',
      dosage: 100,
      dosageUnit: 'mg',
      frequency: 1,
      frequencyUnit: '次/天',
      startDate: new Date('2024-01-05'),
      department: '心内科',
      diagnosis: '冠心病',
      diagnosisCode: 'I25.103',
    },
    // 超限用药嫌疑 - 剂量超标
    {
      patientId: 'P005',
      patientName: '孙七',
      drugName: '氯化钾缓释片',
      dosage: 2000, // 正常剂量应为1000mg以下
      dosageUnit: 'mg',
      frequency: 3, // 频次过高
      frequencyUnit: '次/天',
      startDate: new Date('2024-01-12'),
      department: '肾内科',
      diagnosis: '肾功能不全',
      diagnosisCode: 'N18.901',
    },
  ];
}

function createMockDiagnosisRecords() {
  return [
    {
      patientId: 'P001',
      patientName: '张三',
      diagnosisName: '冠心病',
      diagnosisCode: 'I25.103',
      diagnosisType: '主要诊断',
      department: '心内科',
      recordDate: new Date('2024-01-01'),
    },
    {
      patientId: 'P005',
      patientName: '孙七',
      diagnosisName: '肾功能不全',
      diagnosisCode: 'N18.901',
      diagnosisType: '主要诊断',
      department: '肾内科',
      recordDate: new Date('2024-01-10'),
    },
  ];
}

describe('DetectionCoordinator', () => {
  let coordinator: DetectionCoordinator;
  let ruleLibrary: RuleLibrary;

  beforeEach(async () => {
    // 初始化规则库
    ruleLibrary = new RuleLibrary();
    await ruleLibrary.load();

    // 创建调度器
    coordinator = new DetectionCoordinator(
      { parallel: true, enableAllRules: true },
      ruleLibrary
    );
  });

  describe('inspect', () => {
    it('应该能正确执行全面巡查并返回结果', async () => {
      const tasks: InspectionTask[] = [
        {
          dataType: 'hospitalization',
          records: createMockHospitalizationRecords() as any,
          mappedRecords: createMockHospitalizationRecords() as any,
        },
        {
          dataType: 'drug_billing',
          records: createMockDrugBillingRecords(),
        },
        {
          dataType: 'drug_billing', // 复用为发药数据
          records: createMockDrugDispensingRecords(),
        },
        {
          dataType: 'medical_order',
          records: createMockMedicalOrderRecords(),
        },
        {
          dataType: 'diagnosis',
          records: createMockDiagnosisRecords(),
        },
      ];

      const result = await coordinator.inspect(tasks);

      // 验证结果结构
      expect(result).toBeDefined();
      expect(result.id).toMatch(/^INS-/);
      expect(result.timestamp).toBeDefined();
      expect(Array.isArray(result.detectionResults)).toBe(true);
      expect(Array.isArray(result.allViolations)).toBe(true);
      expect(result.summary).toBeDefined();
      expect(typeof result.totalDuration).toBe('number');

      // 验证摘要结构
      expect(result.summary.totalViolations).toBeGreaterThanOrEqual(0);
      expect(result.summary.bySeverity).toBeDefined();
      expect(result.summary.bySeverity.critical).toBeGreaterThanOrEqual(0);
      expect(result.summary.bySeverity.warning).toBeGreaterThanOrEqual(0);
      expect(result.summary.bySeverity.info).toBeGreaterThanOrEqual(0);
      expect(typeof result.summary.byRuleType).toBe('object');
      expect(typeof result.summary.byDepartment).toBe('object');
      expect(typeof result.summary.engineDurations).toBe('object');
    });

    it('应该能检测到挂床嫌疑（并行模式）', async () => {
      const tasks: InspectionTask[] = [
        {
          dataType: 'hospitalization',
          records: createMockHospitalizationRecords() as any,
          mappedRecords: createMockHospitalizationRecords() as any,
        },
      ];

      const result = await coordinator.inspect(tasks);

      // 应该有挂床检测结果
      const b01Result = result.detectionResults.find(r => r.ruleId === 'b01');
      expect(b01Result).toBeDefined();
      expect(b01Result?.ruleId).toBe('b01');
      expect(b01Result?.ruleName).toBe('疑似挂床住院');

      // 李四应该被检测到（2次住院，间隔2天，相似诊断）
      const p002Violations = result.allViolations.filter(v => v.patientId === 'P002');
      expect(p002Violations.length).toBeGreaterThan(0);
    });

    it('应该能检测到分解住院嫌疑（并行模式）', async () => {
      const tasks: InspectionTask[] = [
        {
          dataType: 'hospitalization',
          records: createMockHospitalizationRecords() as any,
          mappedRecords: createMockHospitalizationRecords() as any,
        },
      ];

      const result = await coordinator.inspect(tasks);

      // 应该有分解住院检测结果
      const b02Result = result.detectionResults.find(r => r.ruleId === 'b02');
      expect(b02Result).toBeDefined();
      expect(b02Result?.ruleId).toBe('b02');
      expect(b02Result?.ruleName).toBe('疑似分解住院');
    });

    it('应该能正确汇总各检测引擎的结果', async () => {
      const tasks: InspectionTask[] = [
        {
          dataType: 'hospitalization',
          records: createMockHospitalizationRecords() as any,
          mappedRecords: createMockHospitalizationRecords() as any,
        },
      ];

      const result = await coordinator.inspect(tasks);

      // 各规则类型的统计应该存在
      for (const ruleId of ['b01', 'b02', 'b03', 'b04', 'b05']) {
        if (result.summary.byRuleType[ruleId]) {
          expect(result.summary.byRuleType[ruleId]).toHaveProperty('count');
          expect(result.summary.byRuleType[ruleId]).toHaveProperty('percentage');
          expect(result.summary.byRuleType[ruleId]).toHaveProperty('ruleName');
        }
      }
    });

    it('应该能按严重级别正确过滤结果（当设置minSeverity时）', async () => {
      // 创建只检测CRITICAL级别的调度器
      const criticalOnlyCoordinator = new DetectionCoordinator(
        { parallel: true, enableAllRules: true, minSeverity: ViolationSeverity.CRITICAL },
        ruleLibrary
      );

      const tasks: InspectionTask[] = [
        {
          dataType: 'hospitalization',
          records: createMockHospitalizationRecords() as any,
          mappedRecords: createMockHospitalizationRecords() as any,
        },
      ];

      const result = await criticalOnlyCoordinator.inspect(tasks);

      // 所有返回的违规都应该是CRITICAL级别
      for (const violation of result.allViolations) {
        expect(violation.severity).toBe(ViolationSeverity.CRITICAL);
      }
    });

    it('应该能处理空数据场景', async () => {
      const tasks: InspectionTask[] = [];

      const result = await coordinator.inspect(tasks);

      expect(result).toBeDefined();
      expect(result.detectionResults.length).toBe(0);
      expect(result.allViolations.length).toBe(0);
      expect(result.summary.totalViolations).toBe(0);
    });

    it('应该能处理只有部分数据类型', async () => {
      const tasks: InspectionTask[] = [
        {
          dataType: 'hospitalization',
          records: createMockHospitalizationRecords() as any,
          mappedRecords: createMockHospitalizationRecords() as any,
        },
      ];

      const result = await coordinator.inspect(tasks);

      // 应该有住院相关的检测结果
      const hospitalizationResults = result.detectionResults.filter(
        r => r.ruleId === 'b01' || r.ruleId === 'b02'
      );
      expect(hospitalizationResults.length).toBeGreaterThan(0);
    });
  });

  describe('getConfig / updateConfig', () => {
    it('应该能获取当前配置', () => {
      const config = coordinator.getConfig();
      expect(config).toBeDefined();
      expect(config.parallel).toBe(true);
      expect(config.enableAllRules).toBe(true);
    });

    it('应该能更新配置', () => {
      coordinator.updateConfig({ parallel: false });
      const config = coordinator.getConfig();
      expect(config.parallel).toBe(false);
    });
  });

  describe('setRuleLibrary', () => {
    it('应该能更换规则库', () => {
      const newRuleLibrary = new RuleLibrary();
      coordinator.setRuleLibrary(newRuleLibrary);
      // 配置不抛错即通过
    });
  });

  describe('违规记录去重', () => {
    it('应该能正确去除重复的违规记录', async () => {
      const records = createMockHospitalizationRecords();

      const tasks: InspectionTask[] = [
        {
          dataType: 'hospitalization',
          records: records as any,
          mappedRecords: records as any,
        },
      ];

      const result = await coordinator.inspect(tasks);

      // 检查是否有重复的违规记录（相同 patientId + recordDate + ruleId）
      const seen = new Set<string>();
      for (const violation of result.allViolations) {
        const key = `${violation.patientId}-${violation.recordDate}-${violation.ruleId}`;
        expect(seen.has(key)).toBe(false);
        seen.add(key);
      }
    });
  });

  describe('摘要百分比计算', () => {
    it('应该能正确计算各规则类型的百分比', async () => {
      const tasks: InspectionTask[] = [
        {
          dataType: 'hospitalization',
          records: createMockHospitalizationRecords() as any,
          mappedRecords: createMockHospitalizationRecords() as any,
        },
      ];

      const result = await coordinator.inspect(tasks);

      const total = result.summary.totalViolations;
      if (total > 0) {
        for (const [ruleId, stats] of Object.entries(result.summary.byRuleType)) {
          const percentage = (stats.count / total) * 100;
          expect(stats.percentage).toBeCloseTo(percentage, 1);
        }
      }
    });
  });
});

describe('DetectionCoordinator - 顺序执行模式', () => {
  let coordinator: DetectionCoordinator;
  let ruleLibrary: RuleLibrary;

  beforeEach(async () => {
    ruleLibrary = new RuleLibrary();
    await ruleLibrary.load();

    coordinator = new DetectionCoordinator(
      { parallel: false, enableAllRules: true },
      ruleLibrary
    );
  });

  it('应该在顺序模式下正确执行检测', async () => {
    const tasks: InspectionTask[] = [
      {
        dataType: 'hospitalization',
        records: createMockHospitalizationRecords() as any,
        mappedRecords: createMockHospitalizationRecords() as any,
      },
    ];

    const result = await coordinator.inspect(tasks);

    expect(result).toBeDefined();
    expect(result.detectionResults.length).toBeGreaterThan(0);
  });
});
