import { MappedRecord } from '../data/csv-sheet-mapper';
import { RuleViolationRecord } from '../domain/rule-violation-record';
import { ViolationSeverity } from '../domain/violation-severity';
import { RuleModel } from '../domain/rule-model';
import { DetectionResult, DetectionSummary, mergeDetectionResults } from '../domain/detection-result';
import { RuleLibrary } from '../domain/rule-library';
import {
  PatientReadmissionBearHulDetector,
  HospitalizationSplitDetector,
  DrugBillingOverrunDetector,
  MaterialSwapDetector,
  DrugLimitViolationDetector,
} from './index';

/**
 * 巡查任务配置
 */
export interface InspectionTask {
  /** 数据类型 */
  dataType: 'hospitalization' | 'drug_billing' | 'material' | 'medical_order' | 'diagnosis';
  /** 记录列表 */
  records: Record<string, unknown>[];
  /** 可选的映射记录（住院数据有） */
  mappedRecords?: MappedRecord[];
}

/**
 * 巡查结果
 */
export interface InspectionResult {
  /** 巡查ID */
  id: string;
  /** 巡查时间 */
  timestamp: string;
  /** 各规则检测结果 */
  detectionResults: DetectionResult[];
  /** 所有违规记录（去重后） */
  allViolations: RuleViolationRecord[];
  /** 综合巡查摘要 */
  summary: InspectionSummary;
  /** 总耗时（毫秒） */
  totalDuration: number;
}

/**
 * 综合巡查摘要
 */
export interface InspectionSummary {
  /** 总违规数 */
  totalViolations: number;
  /** 按严重级别统计 */
  bySeverity: {
    critical: number;
    warning: number;
    info: number;
  };
  /** 按规则类型统计 */
  byRuleType: Record<string, {
    count: number;
    percentage: number;
    ruleName: string;
  }>;
  /** 按科室统计 */
  byDepartment: Record<string, number>;
  /** 各检测引擎耗时 */
  engineDurations: Record<string, number>;
}

/**
 * 检测调度器配置
 */
export interface CoordinatorConfig {
  /** 是否并行执行检测引擎 */
  parallel: boolean;
  /** 最小严重级别（过滤） */
  minSeverity?: ViolationSeverity;
  /** 是否启用所有规则 */
  enableAllRules: boolean;
  /** 规则ID列表（当 enableAllRules=false 时使用） */
  enabledRuleIds?: string[];
}

/**
 * 默认配置
 */
const DEFAULT_CONFIG: CoordinatorConfig = {
  parallel: true,
  enableAllRules: true,
};

/**
 * 检测调度器
 * 统一调度5个检测引擎，汇总各检测结果，去重，生成综合巡查摘要
 */
export class DetectionCoordinator {
  private config: CoordinatorConfig;
  private ruleLibrary: RuleLibrary;

  // 5个检测引擎实例
  private patientReadmissionDetector: PatientReadmissionBearHulDetector;
  private hospitalizationSplitDetector: HospitalizationSplitDetector;
  private drugBillingOverrunDetector: DrugBillingOverrunDetector;
  private materialSwapDetector: MaterialSwapDetector;
  private drugLimitViolationDetector: DrugLimitViolationDetector;

  constructor(config?: Partial<CoordinatorConfig>, ruleLibrary?: RuleLibrary) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.ruleLibrary = ruleLibrary || new RuleLibrary();

    // 初始化5个检测引擎
    this.patientReadmissionDetector = new PatientReadmissionBearHulDetector();
    this.hospitalizationSplitDetector = new HospitalizationSplitDetector();
    this.drugBillingOverrunDetector = new DrugBillingOverrunDetector();
    this.materialSwapDetector = new MaterialSwapDetector();
    this.drugLimitViolationDetector = new DrugLimitViolationDetector();
  }

  /**
   * 执行全面巡查
   * @param tasks 各类数据任务
   * @returns 巡查结果
   */
  async inspect(tasks: InspectionTask[]): Promise<InspectionResult> {
    const startTime = Date.now();
    const inspectionId = `INS-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

    // 分类数据
    const hospitalizationRecords: MappedRecord[] = [];
    const drugBillingRecords: Record<string, unknown>[] = [];
    const drugDispensingRecords: Record<string, unknown>[] = [];
    const materialBillingRecords: Record<string, unknown>[] = [];
    const materialDispensingRecords: Record<string, unknown>[] = [];
    const medicalOrderRecords: Record<string, unknown>[] = [];
    const diagnosisRecords: Record<string, unknown>[] = [];

    for (const task of tasks) {
      switch (task.dataType) {
        case 'hospitalization':
          if (task.mappedRecords) {
            hospitalizationRecords.push(...task.mappedRecords);
          } else if (task.records.length > 0 && 'rawRecord' in task.records[0]) {
            hospitalizationRecords.push(...(task.records as unknown as MappedRecord[]));
          }
          break;
        case 'drug_billing':
          drugBillingRecords.push(...task.records);
          break;
        case 'material':
          // 耗材数据需要区分计费和领用，这里简化处理
          materialBillingRecords.push(...task.records);
          break;
        case 'medical_order':
          medicalOrderRecords.push(...task.records);
          break;
        case 'diagnosis':
          diagnosisRecords.push(...task.records);
          break;
      }
    }

    // 准备检测任务
    const detectionPromises: Promise<DetectionResult>[] = [];
    const engineNames: string[] = [];

    // 获取启用的规则
    const enabledRules = this.config.enableAllRules
      ? this.ruleLibrary.getEnabledRules()
      : this.ruleLibrary.listRules().filter(r => this.config.enabledRuleIds?.includes(r.id));

    // 创建规则Map便于查找
    const ruleMap = new Map<string, RuleModel>();
    for (const rule of enabledRules) {
      ruleMap.set(rule.id, rule);
    }

    // 挂床检测 (b01) - 需要住院数据
    if (hospitalizationRecords.length > 0 && this.shouldRunRule('b01')) {
      const rule = ruleMap.get('b01');
      if (this.config.parallel) {
        detectionPromises.push(
          this.runPatientReadmissionDetection(hospitalizationRecords, rule)
        );
        engineNames.push('patientReadmission');
      } else {
        const result = await this.runPatientReadmissionDetection(hospitalizationRecords, rule);
        detectionPromises.push(Promise.resolve(result));
        engineNames.push('patientReadmission');
      }
    }

    // 分解住院检测 (b02) - 需要住院数据
    if (hospitalizationRecords.length > 0 && this.shouldRunRule('b02')) {
      const rule = ruleMap.get('b02');
      if (this.config.parallel) {
        detectionPromises.push(
          this.runHospitalizationSplitDetection(hospitalizationRecords, rule)
        );
        engineNames.push('hospitalizationSplit');
      } else {
        const result = await this.runHospitalizationSplitDetection(hospitalizationRecords, rule);
        detectionPromises.push(Promise.resolve(result));
        engineNames.push('hospitalizationSplit');
      }
    }

    // 药品虚记检测 (b03) - 需要计费和发药数据
    if (drugBillingRecords.length > 0 && this.shouldRunRule('b03')) {
      const rule = ruleMap.get('b03');
      if (this.config.parallel) {
        detectionPromises.push(
          this.runDrugBillingOverrunDetection(drugBillingRecords, drugDispensingRecords, rule)
        );
        engineNames.push('drugBillingOverrun');
      } else {
        const result = await this.runDrugBillingOverrunDetection(drugBillingRecords, drugDispensingRecords, rule);
        detectionPromises.push(Promise.resolve(result));
        engineNames.push('drugBillingOverrun');
      }
    }

    // 串换项目检测 (b04) - 需要耗材计费和领用数据
    if (materialBillingRecords.length > 0 && this.shouldRunRule('b04')) {
      const rule = ruleMap.get('b04');
      if (this.config.parallel) {
        detectionPromises.push(
          this.runMaterialSwapDetection(materialBillingRecords, materialDispensingRecords, rule)
        );
        engineNames.push('materialSwap');
      } else {
        const result = await this.runMaterialSwapDetection(materialBillingRecords, materialDispensingRecords, rule);
        detectionPromises.push(Promise.resolve(result));
        engineNames.push('materialSwap');
      }
    }

    // 超限用药检测 (b05) - 需要医嘱和诊断数据
    if (medicalOrderRecords.length > 0 && this.shouldRunRule('b05')) {
      const rule = ruleMap.get('b05');
      if (this.config.parallel) {
        detectionPromises.push(
          this.runDrugLimitViolationDetection(medicalOrderRecords, diagnosisRecords, rule)
        );
        engineNames.push('drugLimitViolation');
      } else {
        const result = await this.runDrugLimitViolationDetection(medicalOrderRecords, diagnosisRecords, rule);
        detectionPromises.push(Promise.resolve(result));
        engineNames.push('drugLimitViolation');
      }
    }

    // 并行或顺序执行所有检测
    let detectionResults: DetectionResult[];
    if (this.config.parallel) {
      detectionResults = await Promise.all(detectionPromises);
    } else {
      detectionResults = [];
      for (const promise of detectionPromises) {
        detectionResults.push(await promise);
      }
    }

    // 合并结果
    const mergedResults = mergeDetectionResults(detectionResults);

    // 收集所有违规记录并去重
    const allViolations = this.deduplicateViolations(
      mergedResults.flatMap(r => r.violations)
    );

    // 按严重级别过滤
    const filteredViolations = this.filterBySeverity(allViolations);

    // 按严重级别排序（CRITICAL 优先）
    const sortedViolations = this.sortBySeverity(filteredViolations);

    // 生成综合摘要
    const summary = this.generateSummary(mergedResults, filteredViolations);

    const totalDuration = Date.now() - startTime;

    return {
      id: inspectionId,
      timestamp: new Date().toISOString(),
      detectionResults: mergedResults,
      allViolations: sortedViolations,
      summary,
      totalDuration,
    };
  }

  /**
   * 运行挂床检测
   */
  private async runPatientReadmissionDetection(
    records: MappedRecord[],
    rule?: RuleModel
  ): Promise<DetectionResult> {
    return this.patientReadmissionDetector.detect(records, rule);
  }

  /**
   * 运行分解住院检测
   */
  private async runHospitalizationSplitDetection(
    records: MappedRecord[],
    rule?: RuleModel
  ): Promise<DetectionResult> {
    return this.hospitalizationSplitDetector.detect(records, rule);
  }

  /**
   * 运行药品虚记检测
   */
  private async runDrugBillingOverrunDetection(
    billingRecords: Record<string, unknown>[],
    dispensingRecords: Record<string, unknown>[],
    rule?: RuleModel
  ): Promise<DetectionResult> {
    return this.drugBillingOverrunDetector.detect(billingRecords, dispensingRecords, rule);
  }

  /**
   * 运行串换项目检测
   */
  private async runMaterialSwapDetection(
    billingRecords: Record<string, unknown>[],
    dispensingRecords: Record<string, unknown>[],
    rule?: RuleModel
  ): Promise<DetectionResult> {
    return this.materialSwapDetector.detect(billingRecords, dispensingRecords, rule);
  }

  /**
   * 运行超限用药检测
   */
  private async runDrugLimitViolationDetection(
    orderRecords: Record<string, unknown>[],
    diagnosisRecords: Record<string, unknown>[],
    rule?: RuleModel
  ): Promise<DetectionResult> {
    return this.drugLimitViolationDetector.detect(orderRecords, diagnosisRecords, rule);
  }

  /**
   * 判断规则是否应该运行
   */
  private shouldRunRule(ruleId: string): boolean {
    if (this.config.enableAllRules) {
      return true;
    }
    return this.config.enabledRuleIds?.includes(ruleId) ?? false;
  }

  /**
   * 按严重级别过滤
   */
  private filterBySeverity(violations: RuleViolationRecord[]): RuleViolationRecord[] {
    if (!this.config.minSeverity) {
      return violations;
    }

    const severityOrder: ViolationSeverity[] = [
      ViolationSeverity.CRITICAL,
      ViolationSeverity.WARNING,
      ViolationSeverity.INFO,
    ];

    const minIndex = severityOrder.indexOf(this.config.minSeverity);

    return violations.filter(v => {
      const vIndex = severityOrder.indexOf(v.severity);
      return vIndex <= minIndex;
    });
  }

  /**
   * 按严重级别排序（CRITICAL 优先）
   */
  private sortBySeverity(violations: RuleViolationRecord[]): RuleViolationRecord[] {
    const severityOrder: ViolationSeverity[] = [
      ViolationSeverity.CRITICAL,
      ViolationSeverity.WARNING,
      ViolationSeverity.INFO,
    ];

    return [...violations].sort((a, b) => {
      const aIndex = severityOrder.indexOf(a.severity);
      const bIndex = severityOrder.indexOf(b.severity);
      // CRITICAL (index 0) should come first, so aIndex < bIndex means a comes first
      if (aIndex !== bIndex) {
        return aIndex - bIndex;
      }
      // Within the same severity, sort by record date (newest first)
      return new Date(b.recordDate).getTime() - new Date(a.recordDate).getTime();
    });
  }

  /**
   * 违规记录去重
   */
  private deduplicateViolations(violations: RuleViolationRecord[]): RuleViolationRecord[] {
    const seen = new Set<string>();
    return violations.filter(v => {
      const key = `${v.patientId}-${v.recordDate}-${v.ruleId}-${JSON.stringify(v.metadata || {})}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  /**
   * 生成综合巡查摘要
   */
  private generateSummary(
    results: DetectionResult[],
    violations: RuleViolationRecord[]
  ): InspectionSummary {
    const bySeverity = {
      critical: 0,
      warning: 0,
      info: 0,
    };

    const byRuleType: Record<string, { count: number; percentage: number; ruleName: string }> = {};
    const byDepartment: Record<string, number> = {};
    const engineDurations: Record<string, number> = {};

    // 统计各规则类型
    for (const result of results) {
      engineDurations[result.ruleId] = result.duration || 0;

      const ruleName = result.ruleName || result.ruleId;
      if (!byRuleType[result.ruleId]) {
        byRuleType[result.ruleId] = {
          count: 0,
          percentage: 0,
          ruleName,
        };
      }
      byRuleType[result.ruleId].count += result.summary.totalCount;
    }

    // 统计严重级别和科室
    for (const violation of violations) {
      switch (violation.severity) {
        case ViolationSeverity.CRITICAL:
          bySeverity.critical++;
          break;
        case ViolationSeverity.WARNING:
          bySeverity.warning++;
          break;
        case ViolationSeverity.INFO:
          bySeverity.info++;
          break;
      }

      if (violation.department) {
        byDepartment[violation.department] = (byDepartment[violation.department] || 0) + 1;
      }
    }

    // 计算百分比
    const totalViolations = violations.length;
    for (const ruleId of Object.keys(byRuleType)) {
      byRuleType[ruleId].percentage = totalViolations > 0
        ? (byRuleType[ruleId].count / totalViolations) * 100
        : 0;
    }

    return {
      totalViolations,
      bySeverity,
      byRuleType,
      byDepartment,
      engineDurations,
    };
  }

  /**
   * 获取配置
   */
  getConfig(): CoordinatorConfig {
    return { ...this.config };
  }

  /**
   * 更新配置
   */
  updateConfig(config: Partial<CoordinatorConfig>): void {
    this.config = { ...this.config, ...config };
  }

  /**
   * 设置规则库
   */
  setRuleLibrary(ruleLibrary: RuleLibrary): void {
    this.ruleLibrary = ruleLibrary;
  }
}
