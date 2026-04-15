import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { DetectionCoordinator, InspectionTask } from '../detectors/coordinator';
import { RuleLibrary } from '../domain/rule-library';
import { HtmlReportGenerator } from './html-report-generator';
import { CsvExporter } from './csv-exporter';
import { JsonExporter } from './json-exporter';
import { createOverviewData } from './report-data-model';
import { ViolationSeverity } from '../domain/violation-severity';
import { createViolationRecord } from '../domain/rule-violation-record';

const testOutputDir = path.join(__dirname, '../../test-output/integration');

// ============================================================
// 辅助函数：创建模拟数据
// ============================================================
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

function createMockMaterialBillingRecords() {
  return [
    // 正常计费
    {
      patientId: 'P001',
      patientName: '张三',
      materialName: '一次性注射器',
      specification: '5ml',
      brand: '强生',
      billingQuantity: 100,
      billingDate: new Date('2024-01-05'),
      department: '内科',
    },
    // 串换项目嫌疑 - 计费品牌与领用品牌不符
    {
      patientId: 'P005',
      patientName: '孙七',
      materialName: '冠脉支架',
      specification: '3.0mm',
      brand: '微创',
      billingQuantity: 2,
      billingDate: new Date('2024-01-15'),
      department: '心内科',
    },
  ];
}

function createMockMaterialDispensingRecords() {
  return [
    // 正常领用
    {
      patientId: 'P001',
      patientName: '张三',
      materialName: '一次性注射器',
      specification: '5ml',
      brand: '强生',
      dispensingQuantity: 100,
      dispensingDate: new Date('2024-01-05'),
      department: '内科',
    },
    // 串换项目嫌疑 - 品牌不符
    {
      patientId: 'P005',
      patientName: '孙七',
      materialName: '冠脉支架',
      specification: '3.0mm',
      brand: '雅培', // 与计费品牌"微创"不一致
      dispensingQuantity: 2,
      dispensingDate: new Date('2024-01-15'),
      department: '心内科',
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
      patientId: 'P006',
      patientName: '周八',
      drugName: '氯化钾缓释片',
      dosage: 2000, // 正常剂量应为1000mg以下
      dosageUnit: 'mg',
      frequency: 1,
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
      patientId: 'P006',
      patientName: '周八',
      diagnosisName: '肾功能不全',
      diagnosisCode: 'N18.901',
      diagnosisType: '主要诊断',
      department: '肾内科',
      recordDate: new Date('2024-01-10'),
    },
  ];
}

// ============================================================
// 端到端集成测试
// ============================================================
describe('DetectionCoordinator + Report Generators - 端到端集成测试', () => {
  let coordinator: DetectionCoordinator;
  let ruleLibrary: RuleLibrary;
  const htmlOutputPath = path.join(testOutputDir, 'e2e-report.html');
  const csvOutputPath = path.join(testOutputDir, 'e2e-report.csv');
  const jsonOutputPath = path.join(testOutputDir, 'e2e-report.json');

  beforeEach(async () => {
    // 确保测试输出目录存在
    if (!fs.existsSync(testOutputDir)) {
      fs.mkdirSync(testOutputDir, { recursive: true });
    }

    // 初始化规则库
    ruleLibrary = new RuleLibrary();
    await ruleLibrary.load();

    // 创建调度器
    coordinator = new DetectionCoordinator(
      { parallel: true, enableAllRules: true },
      ruleLibrary
    );
  });

  afterEach(() => {
    // 清理测试文件
    for (const p of [htmlOutputPath, csvOutputPath, jsonOutputPath]) {
      if (fs.existsSync(p)) {
        fs.unlinkSync(p);
      }
    }
  });

  describe('完整检测流程（5引擎协同）', () => {
    it('应能执行完整检测流程并收集所有引擎结果', async () => {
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
          dataType: 'material',
          records: createMockMaterialBillingRecords(),
        },
        {
          dataType: 'material', // 复用为领用数据
          records: createMockMaterialDispensingRecords(),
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

      // 验证结果结构完整性
      expect(result.id).toMatch(/^INS-/);
      expect(result.timestamp).toBeDefined();
      expect(result.detectionResults).toBeDefined();
      expect(result.allViolations).toBeDefined();
      expect(result.summary).toBeDefined();
      expect(result.totalDuration).toBeGreaterThanOrEqual(0);

      // 验证摘要统计
      expect(result.summary.totalViolations).toBeGreaterThanOrEqual(0);
      expect(result.summary.bySeverity.critical).toBeGreaterThanOrEqual(0);
      expect(result.summary.bySeverity.warning).toBeGreaterThanOrEqual(0);
      expect(result.summary.bySeverity.info).toBeGreaterThanOrEqual(0);

      // 验证规则类型统计
      expect(Object.keys(result.summary.byRuleType).length).toBeGreaterThan(0);

      // 验证科室分布
      expect(Object.keys(result.summary.byDepartment).length).toBeGreaterThanOrEqual(0);

      // 验证引擎耗时
      expect(Object.keys(result.summary.engineDurations).length).toBeGreaterThan(0);
    });

    it('应能检测到植入的所有异常类型', async () => {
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
          dataType: 'drug_billing',
          records: createMockDrugDispensingRecords(),
        },
        {
          dataType: 'material',
          records: createMockMaterialBillingRecords(),
        },
        {
          dataType: 'material',
          records: createMockMaterialDispensingRecords(),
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

      // 至少应该检测到以下异常：
      // 1. 挂床 - P002 (李四)
      // 2. 分解住院 - P003 (王五)
      // 3. 药品虚记 - P004 (赵六)
      // 4. 串换项目 - P005 (孙七)
      // 5. 超限用药 - P006 (周八)

      // 验证至少检测到5个以上异常（每种类型至少1个）
      expect(result.summary.totalViolations).toBeGreaterThanOrEqual(5);

      // 验证各规则类型都有检测结果
      for (const ruleId of ['b01', 'b02', 'b03', 'b04', 'b05']) {
        const ruleResult = result.detectionResults.find(r => r.ruleId === ruleId);
        expect(ruleResult).toBeDefined();
        expect(ruleResult?.ruleId).toBe(ruleId);
      }
    });

    it('顺序执行模式应产生相同结果', async () => {
      // 创建顺序模式调度器
      const sequentialCoordinator = new DetectionCoordinator(
        { parallel: false, enableAllRules: true },
        ruleLibrary
      );

      const tasks: InspectionTask[] = [
        {
          dataType: 'hospitalization',
          records: createMockHospitalizationRecords() as any,
          mappedRecords: createMockHospitalizationRecords() as any,
        },
      ];

      const parallelResult = await coordinator.inspect(tasks);
      const sequentialResult = await sequentialCoordinator.inspect(tasks);

      // 结果数量应该相同（顺序和并行产生相同检测结果）
      expect(parallelResult.summary.totalViolations).toBe(sequentialResult.summary.totalViolations);

      // 检测到的异常患者ID集合应该相同
      const parallelPatientIds = new Set(parallelResult.allViolations.map(v => v.patientId));
      const sequentialPatientIds = new Set(sequentialResult.allViolations.map(v => v.patientId));
      expect(parallelPatientIds).toEqual(sequentialPatientIds);
    });
  });

  describe('DetectionCoordinator → HtmlReportGenerator 集成', () => {
    it('应能生成包含完整检测结果的HTML报告', async () => {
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
          dataType: 'drug_billing',
          records: createMockDrugDispensingRecords(),
        },
      ];

      const inspectionResult = await coordinator.inspect(tasks);

      // 创建概览数据
      const overviewData = createOverviewData(
        inspectionResult.summary,
        {
          hospitalName: '集成测试医院',
          inspectorName: '集成测试员',
          inspectDate: '2024-01-15',
          reportNo: 'INT-2024-001',
        },
        inspectionResult.timestamp,
        inspectionResult.totalDuration
      );

      // 生成HTML报告
      const generator = new HtmlReportGenerator(htmlOutputPath);
      const outputPath = await generator.generateReport(
        overviewData,
        inspectionResult.allViolations
      );

      // 验证文件生成
      expect(fs.existsSync(outputPath)).toBe(true);

      const content = fs.readFileSync(outputPath, 'utf-8');

      // 验证元数据
      expect(content).toContain('集成测试医院');
      expect(content).toContain('集成测试员');
      expect(content).toContain('INT-2024-001');

      // 验证统计概览
      expect(content).toContain(String(inspectionResult.summary.totalViolations));

      // 验证ECharts图表容器
      expect(content).toContain('pie-chart');
      expect(content).toContain('bar-chart');
      expect(content).toContain('line-chart');

      // 验证表格
      expect(content).toContain('violations-table');

      // 验证搜索和过滤功能
      expect(content).toContain('search-input');
      expect(content).toContain('filter-btn');
    });

    it('应能处理空结果生成空报告', async () => {
      // 创建不会产生任何异常的极简数据
      const tasks: InspectionTask[] = [
        {
          dataType: 'hospitalization',
          records: [
            {
              patientId: 'P_EMPTY',
              patientName: '测试',
              admissionDate: new Date('2024-01-01'),
              dischargeDate: new Date('2024-01-10'),
              department: '内科',
              diagnosis: '感冒',
              diagnosisCode: 'J06.901',
              totalCost: 5000,
            },
          ] as any,
          mappedRecords: [
            {
              patientId: 'P_EMPTY',
              patientName: '测试',
              admissionDate: new Date('2024-01-01'),
              dischargeDate: new Date('2024-01-10'),
              department: '内科',
              diagnosis: '感冒',
              diagnosisCode: 'J06.901',
              totalCost: 5000,
            },
          ] as any,
        },
      ];

      const inspectionResult = await coordinator.inspect(tasks);
      const overviewData = createOverviewData(
        inspectionResult.summary,
        {
          hospitalName: '空结果测试医院',
          inspectorName: '测试员',
          inspectDate: '2024-01-15',
        },
        inspectionResult.timestamp,
        inspectionResult.totalDuration
      );

      const generator = new HtmlReportGenerator(htmlOutputPath);
      const outputPath = await generator.generateReport(
        overviewData,
        inspectionResult.allViolations
      );

      expect(fs.existsSync(outputPath)).toBe(true);
      const content = fs.readFileSync(outputPath, 'utf-8');
      expect(content).toContain('空结果测试医院');
      expect(content).toContain('暂无数据');
    });
  });

  describe('DetectionCoordinator → CsvExporter 集成', () => {
    it('应能导出完整检测结果为CSV', async () => {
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
          dataType: 'drug_billing',
          records: createMockDrugDispensingRecords(),
        },
      ];

      const inspectionResult = await coordinator.inspect(tasks);

      // 导出CSV
      const exporter = new CsvExporter({ outputPath: csvOutputPath });
      const outputPath = await exporter.export(inspectionResult.allViolations);

      // 验证文件生成
      expect(fs.existsSync(outputPath)).toBe(true);

      const content = fs.readFileSync(outputPath, 'utf-8');

      // 验证UTF-8 BOM
      expect(content.charCodeAt(0)).toBe(0xFEFF);

      // 验证表头
      expect(content).toContain('序号');
      expect(content).toContain('异常类型');
      expect(content).toContain('规则ID');
      expect(content).toContain('严重级别');
      expect(content).toContain('患者ID');
      expect(content).toContain('科室');
      expect(content).toContain('日期');
      expect(content).toContain('详细描述');
      expect(content).toContain('建议整改措施');

      // 验证有数据行
      const lines = content.split('\n').filter(line => line.trim());
      expect(lines.length).toBeGreaterThan(1); // 至少1条数据 + 表头
    });

    it('CSV导出应包含正确的严重级别标识', async () => {
      const tasks: InspectionTask[] = [
        {
          dataType: 'hospitalization',
          records: createMockHospitalizationRecords() as any,
          mappedRecords: createMockHospitalizationRecords() as any,
        },
      ];

      const inspectionResult = await coordinator.inspect(tasks);

      // 过滤出CRITICAL级别的异常
      const criticalViolations = inspectionResult.allViolations.filter(
        v => v.severity === ViolationSeverity.CRITICAL
      );

      if (criticalViolations.length > 0) {
        const exporter = new CsvExporter({ outputPath: csvOutputPath });
        await exporter.export(criticalViolations);

        const content = fs.readFileSync(csvOutputPath, 'utf-8');
        expect(content).toContain('CRITICAL');
      }
    });
  });

  describe('DetectionCoordinator → JsonExporter 集成', () => {
    it('应能导出完整检测结果为JSON', async () => {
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
          dataType: 'drug_billing',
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

      const inspectionResult = await coordinator.inspect(tasks);

      // 导出JSON
      const exporter = new JsonExporter({
        outputPath: jsonOutputPath,
        pretty: true,
        indent: 2,
      });
      const outputPath = await exporter.export(inspectionResult.allViolations, {
        hospitalName: 'JSON集成测试医院',
        inspectorName: 'JSON测试员',
        reportNo: 'JSON-2024-001',
      });

      // 验证文件生成
      expect(fs.existsSync(outputPath)).toBe(true);

      const content = fs.readFileSync(outputPath, 'utf-8');
      const parsed = JSON.parse(content);

      // 验证结构
      expect(parsed).toHaveProperty('metadata');
      expect(parsed).toHaveProperty('summary');
      expect(parsed).toHaveProperty('violations');

      // 验证元数据
      expect(parsed.metadata.hospitalName).toBe('JSON集成测试医院');
      expect(parsed.metadata.inspectorName).toBe('JSON测试员');
      expect(parsed.metadata.reportNo).toBe('JSON-2024-001');
      expect(parsed.metadata.version).toBe('1.0.0');

      // 验证摘要
      expect(parsed.summary.totalCount).toBe(inspectionResult.summary.totalViolations);
      expect(parsed.summary.bySeverity).toBeDefined();
      expect(parsed.summary.byRuleType).toBeDefined();
      expect(parsed.summary.byDepartment).toBeDefined();

      // 验证违规记录
      expect(Array.isArray(parsed.violations)).toBe(true);
      if (parsed.violations.length > 0) {
        const firstViolation = parsed.violations[0];
        expect(firstViolation).toHaveProperty('index');
        expect(firstViolation).toHaveProperty('ruleId');
        expect(firstViolation).toHaveProperty('ruleName');
        expect(firstViolation).toHaveProperty('severity');
        expect(firstViolation).toHaveProperty('patientId');
        expect(firstViolation).toHaveProperty('department');
        expect(firstViolation).toHaveProperty('recordDate');
        expect(firstViolation).toHaveProperty('detail');
        expect(firstViolation).toHaveProperty('suggestion');
      }
    });

    it('JSON导出应正确统计各维度数据', async () => {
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
          dataType: 'drug_billing',
          records: createMockDrugDispensingRecords(),
        },
        {
          dataType: 'material',
          records: createMockMaterialBillingRecords(),
        },
        {
          dataType: 'material',
          records: createMockMaterialDispensingRecords(),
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

      const inspectionResult = await coordinator.inspect(tasks);

      const exporter = new JsonExporter({
        outputPath: jsonOutputPath,
        pretty: true,
      });
      await exporter.export(inspectionResult.allViolations);

      const content = fs.readFileSync(jsonOutputPath, 'utf-8');
      const parsed = JSON.parse(content);

      // 验证总数匹配
      expect(parsed.summary.totalCount).toBe(inspectionResult.summary.totalViolations);

      // 验证按严重级别统计
      expect(parsed.summary.bySeverity.critical).toBe(inspectionResult.summary.bySeverity.critical);
      expect(parsed.summary.bySeverity.warning).toBe(inspectionResult.summary.bySeverity.warning);
      expect(parsed.summary.bySeverity.info).toBe(inspectionResult.summary.bySeverity.info);

      // 验证违规记录数量与summary一致
      expect(parsed.violations.length).toBe(inspectionResult.summary.totalViolations);
    });
  });

  describe('全流程端到端测试', () => {
    it('完整流程：数据 → 检测 → HTML/CSV/JSON 全套输出', async () => {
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
          dataType: 'drug_billing',
          records: createMockDrugDispensingRecords(),
        },
        {
          dataType: 'material',
          records: createMockMaterialBillingRecords(),
        },
        {
          dataType: 'material',
          records: createMockMaterialDispensingRecords(),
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

      // 1. 执行检测
      const inspectionResult = await coordinator.inspect(tasks);
      expect(inspectionResult.summary.totalViolations).toBeGreaterThan(0);

      // 2. 生成概览数据
      const overviewData = createOverviewData(
        inspectionResult.summary,
        {
          hospitalName: '全流程测试医院',
          inspectorName: '全流程测试员',
          inspectDate: '2024-01-15',
          reportNo: 'E2E-2024-001',
        },
        inspectionResult.timestamp,
        inspectionResult.totalDuration
      );

      // 3. 生成HTML报告
      const htmlPath = path.join(testOutputDir, 'full-e2e.html');
      const htmlGenerator = new HtmlReportGenerator(htmlPath);
      const htmlOutput = await htmlGenerator.generateReport(overviewData, inspectionResult.allViolations);
      expect(fs.existsSync(htmlOutput)).toBe(true);

      // 4. 导出CSV
      const csvPath = path.join(testOutputDir, 'full-e2e.csv');
      const csvExporter = new CsvExporter({ outputPath: csvPath });
      const csvOutput = await csvExporter.export(inspectionResult.allViolations);
      expect(fs.existsSync(csvOutput)).toBe(true);

      // 5. 导出JSON
      const jsonPath = path.join(testOutputDir, 'full-e2e.json');
      const jsonExporter = new JsonExporter({ outputPath: jsonPath, pretty: true });
      const jsonOutput = await jsonExporter.export(inspectionResult.allViolations, {
        hospitalName: '全流程测试医院',
        inspectorName: '全流程测试员',
        reportNo: 'E2E-2024-001',
      });
      expect(fs.existsSync(jsonOutput)).toBe(true);

      // 6. 验证各输出内容一致性
      const csvContent = fs.readFileSync(csvPath, 'utf-8');
      const jsonContent = fs.readFileSync(jsonPath, 'utf-8');
      const jsonParsed = JSON.parse(jsonContent);

      // CSV行数（减去表头）应等于JSON的violations数量
      const csvDataLines = csvContent.split('\n').filter(line => line.trim()).length - 1;
      expect(csvDataLines).toBe(jsonParsed.summary.totalCount);

      // 清理
      fs.unlinkSync(htmlPath);
      fs.unlinkSync(csvPath);
      fs.unlinkSync(jsonPath);
    });

    it('多规则启用/禁用场景测试', async () => {
      // 只启用部分规则
      const partialCoordinator = new DetectionCoordinator(
        { parallel: true, enableAllRules: false, enabledRuleIds: ['b01', 'b03'] },
        ruleLibrary
      );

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
          dataType: 'drug_billing',
          records: createMockDrugDispensingRecords(),
        },
      ];

      const result = await partialCoordinator.inspect(tasks);

      // 只应该运行 b01 和 b03
      const ruleIds = result.detectionResults.map(r => r.ruleId);
      expect(ruleIds).toContain('b01');
      expect(ruleIds).toContain('b03');
      expect(ruleIds).not.toContain('b02');
      expect(ruleIds).not.toContain('b04');
      expect(ruleIds).not.toContain('b05');

      // 引擎耗时应该只包含启用的规则
      expect(result.summary.engineDurations['b01']).toBeDefined();
      expect(result.summary.engineDurations['b03']).toBeDefined();
      expect(result.summary.engineDurations['b02']).toBeUndefined();
    });
  });

  describe('边界场景测试', () => {
    it('应能处理极大的数据集', async () => {
      // 生成大量模拟数据
      const largeHospitalizationRecords: any[] = [];
      for (let i = 0; i < 500; i++) {
        largeHospitalizationRecords.push({
          patientId: `P_LARGE_${i}`,
          patientName: `患者${i}`,
          admissionDate: new Date(`2024-01-${String((i % 28) + 1).padStart(2, '0')}`),
          dischargeDate: new Date(`2024-01-${String((i % 28) + 3).padStart(2, '0')}`),
          department: ['心内科', '神经科', '呼吸科'][i % 3],
          diagnosis: '肺炎',
          diagnosisCode: 'J18.901',
          totalCost: 10000 + (i * 100),
        });
      }

      const tasks: InspectionTask[] = [
        {
          dataType: 'hospitalization',
          records: largeHospitalizationRecords,
          mappedRecords: largeHospitalizationRecords,
        },
      ];

      const startTime = Date.now();
      const result = await coordinator.inspect(tasks);
      const duration = Date.now() - startTime;

      // 应该快速完成（500条记录应在5秒内）
      expect(duration).toBeLessThan(5000);
      expect(result).toBeDefined();
      expect(result.summary.totalViolations).toBeGreaterThanOrEqual(0);
    });

    it('应能处理只有一个数据类型的场景', async () => {
      const tasks: InspectionTask[] = [
        {
          dataType: 'hospitalization',
          records: createMockHospitalizationRecords() as any,
          mappedRecords: createMockHospitalizationRecords() as any,
        },
      ];

      const result = await coordinator.inspect(tasks);

      expect(result.detectionResults.length).toBeGreaterThan(0);
      expect(result.allViolations.length).toBeGreaterThanOrEqual(0);
    });

    it('严重级别过滤应正确工作', async () => {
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
        {
          dataType: 'drug_billing',
          records: createMockDrugBillingRecords(),
        },
        {
          dataType: 'drug_billing',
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

      const result = await criticalOnlyCoordinator.inspect(tasks);

      // 所有返回的违规都应该是CRITICAL级别
      for (const violation of result.allViolations) {
        expect(violation.severity).toBe(ViolationSeverity.CRITICAL);
      }

      // WARNING和INFO不应出现在结果中
      expect(result.summary.bySeverity.warning).toBe(0);
      expect(result.summary.bySeverity.info).toBe(0);
    });
  });
});

// ============================================================
// 违规记录去重集成测试
// ============================================================
describe('违规记录去重 - 集成测试', () => {
  it('相同患者、日期、规则的多次检测结果应被去重', async () => {
    const ruleLibrary = new RuleLibrary();
    await ruleLibrary.load();

    const coordinator = new DetectionCoordinator(
      { parallel: true, enableAllRules: true },
      ruleLibrary
    );

    // 创建会产生重复的测试数据
    const hospitalizationRecords = [
      // 挂床患者 - 会在b01和b02中同时出现
      {
        patientId: 'P_DUP_TEST',
        patientName: '重复测试',
        admissionDate: new Date('2024-01-01'),
        dischargeDate: new Date('2024-01-05'),
        department: '呼吸科',
        diagnosis: '肺炎',
        diagnosisCode: 'J18.901',
        totalCost: 50000, // 高费用会触发分解住院
      },
      {
        patientId: 'P_DUP_TEST',
        patientName: '重复测试',
        admissionDate: new Date('2024-01-08'), // 3天内再次入院
        department: '呼吸科',
        diagnosis: '肺炎',
        diagnosisCode: 'J18.101',
        totalCost: 8000,
      },
    ];

    const tasks: InspectionTask[] = [
      {
        dataType: 'hospitalization',
        records: hospitalizationRecords as any,
        mappedRecords: hospitalizationRecords as any,
      },
    ];

    const result = await coordinator.inspect(tasks);

    // 检查是否有重复的违规记录
    const seen = new Set<string>();
    const duplicates: string[] = [];

    for (const violation of result.allViolations) {
      const key = `${violation.patientId}-${violation.recordDate}-${violation.ruleId}`;
      if (seen.has(key)) {
        duplicates.push(key);
      }
      seen.add(key);
    }

    // 不应有重复
    expect(duplicates).toHaveLength(0);
  });
});

// ============================================================
// 摘要百分比计算集成测试
// ============================================================
describe('摘要百分比计算 - 集成测试', () => {
  it('各规则类型百分比的和应约为100%', async () => {
    const ruleLibrary = new RuleLibrary();
    await ruleLibrary.load();

    const coordinator = new DetectionCoordinator(
      { parallel: true, enableAllRules: true },
      ruleLibrary
    );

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
        dataType: 'drug_billing',
        records: createMockDrugDispensingRecords(),
      },
      {
        dataType: 'material',
        records: createMockMaterialBillingRecords(),
      },
      {
        dataType: 'material',
        records: createMockMaterialDispensingRecords(),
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

    if (result.summary.totalViolations > 0) {
      // 计算百分比总和
      let totalPercentage = 0;
      for (const [ruleId, stats] of Object.entries(result.summary.byRuleType)) {
        totalPercentage += stats.percentage;
      }

      // 百分比总和应该约为100%（允许舍入误差）
      expect(totalPercentage).toBeGreaterThan(99);
      expect(totalPercentage).toBeLessThan(101);
    }
  });

  it('科室分布统计应正确', async () => {
    const ruleLibrary = new RuleLibrary();
    await ruleLibrary.load();

    const coordinator = new DetectionCoordinator(
      { parallel: true, enableAllRules: true },
      ruleLibrary
    );

    const tasks: InspectionTask[] = [
      {
        dataType: 'hospitalization',
        records: createMockHospitalizationRecords() as any,
        mappedRecords: createMockHospitalizationRecords() as any,
      },
    ];

    const result = await coordinator.inspect(tasks);

    // 计算科室分布总和
    let deptTotal = 0;
    for (const [dept, count] of Object.entries(result.summary.byDepartment)) {
      deptTotal += count;
    }

    // 科室分布总和应该等于总违规数
    expect(deptTotal).toBe(result.summary.totalViolations);
  });
});

// ============================================================
// 辅助函数定义（在其他测试之前定义）
// ============================================================
function createMockHospitalizationRecordsForTest() {
  return [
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
      admissionDate: new Date('2024-01-22'),
      dischargeDate: new Date('2024-01-28'),
      department: '呼吸科',
      diagnosis: '肺炎',
      diagnosisCode: 'J18.902',
      totalCost: 8500,
    },
  ];
}

function createMockDrugBillingRecordsForTest() {
  return [
    {
      patientId: 'P001',
      patientName: '张三',
      drugName: '阿司匹林',
      specification: '100mg*30片',
      billingQuantity: 100,
      billingDate: new Date('2024-01-05'),
      department: '心内科',
    },
  ];
}

function createMockDrugDispensingRecordsForTest() {
  return [
    {
      patientId: 'P001',
      patientName: '张三',
      drugName: '阿司匹林',
      specification: '100mg*30片',
      dispensingQuantity: 100,
      dispensingDate: new Date('2024-01-05'),
      department: '心内科',
    },
  ];
}

function createMockMaterialBillingRecordsForTest() {
  return [
    {
      patientId: 'P001',
      patientName: '张三',
      materialName: '一次性注射器',
      specification: '5ml',
      brand: '强生',
      billingQuantity: 100,
      billingDate: new Date('2024-01-05'),
      department: '内科',
    },
  ];
}

function createMockMaterialDispensingRecordsForTest() {
  return [
    {
      patientId: 'P001',
      patientName: '张三',
      materialName: '一次性注射器',
      specification: '5ml',
      brand: '强生',
      dispensingQuantity: 100,
      dispensingDate: new Date('2024-01-05'),
      department: '内科',
    },
  ];
}

function createMockMedicalOrderRecordsForTest() {
  return [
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
  ];
}

function createMockDiagnosisRecordsForTest() {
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
  ];
}