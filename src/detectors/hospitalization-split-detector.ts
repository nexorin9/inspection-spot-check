import { MappedRecord } from '../data/csv-sheet-mapper';
import { RuleViolationRecord, createViolationRecord } from '../domain/rule-violation-record';
import { ViolationSeverity } from '../domain/violation-severity';
import { RuleModel } from '../domain/rule-model';
import { DetectionResult } from '../domain/detection-result';

/**
 * 分解住院检测配置
 */
export interface HospitalizationSplitDetectorConfig {
  /** 时间窗口（天），默认7天内再次入院 */
  daysWindow: number;
  /** 费用阈值倍数（相对于科室均次费用），默认1.5倍 */
  costThresholdMultiplier: number;
  /** 规则ID */
  ruleId: string;
  /** 规则名称 */
  ruleName: string;
}

/**
 * 默认配置
 */
const DEFAULT_CONFIG: HospitalizationSplitDetectorConfig = {
  daysWindow: 7,
  costThresholdMultiplier: 1.5,
  ruleId: 'b02',
  ruleName: '疑似分解住院',
};

/**
 * 住院记录（标准化格式）
 */
interface HospitalizationRecord {
  patientId: string;
  patientName?: string;
  admissionDate: Date;
  dischargeDate?: Date;
  department: string;
  diagnosis?: string;
  diagnosisCode?: string;
  totalCost?: number;
  admissionId?: string;  // 住院次数/住院ID
}

/**
 * 科室费用统计
 */
interface DepartmentCostStats {
  department: string;
  averageCost: number;
  recordCount: number;
}

/**
 * 分解住院检测引擎
 * 检测同一患者同次住院期间因费用超标而中途出院、重新办理入院的分解计费模式
 * 典型场景：患者住院费用接近科室均次费用1.5倍时，中途出院再入院以规避费用限制
 */
export class HospitalizationSplitDetector {
  private config: HospitalizationSplitDetectorConfig;

  constructor(config?: Partial<HospitalizationSplitDetectorConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * 从MappedRecord提取标准化的住院记录
   */
  private extractHospitalizationRecords(records: MappedRecord[]): HospitalizationRecord[] {
    const hospitalizations: HospitalizationRecord[] = [];

    for (const record of records) {
      if (!record.patientId) continue;
      if (!record.admissionDate) continue;

      const hospitalization: HospitalizationRecord = {
        patientId: String(record.patientId),
        patientName: record.patientName ? String(record.patientName) : undefined,
        admissionDate: record.admissionDate instanceof Date ? record.admissionDate : new Date(record.admissionDate),
        dischargeDate: record.dischargeDate instanceof Date ? record.dischargeDate : (record.dischargeDate ? new Date(record.dischargeDate as unknown as string) : undefined),
        department: record.department ? String(record.department) : '',
        diagnosis: record.diagnosis ? String(record.diagnosis) : undefined,
        diagnosisCode: record.diagnosisCode ? String(record.diagnosisCode) : undefined,
        totalCost: record.totalCost,
        admissionId: record.rawRecord?.admissionId ? String(record.rawRecord.admissionId) : undefined,
      };

      hospitalizations.push(hospitalization);
    }

    return hospitalizations;
  }

  /**
   * 计算科室均次费用
   */
  private calculateDepartmentAverageCost(records: HospitalizationRecord[]): DepartmentCostStats[] {
    const departmentCosts = new Map<string, { total: number; count: number }>();

    for (const record of records) {
      if (!record.totalCost || !record.department) continue;
      const existing = departmentCosts.get(record.department) || { total: 0, count: 0 };
      existing.total += record.totalCost;
      existing.count += 1;
      departmentCosts.set(record.department, existing);
    }

    const stats: DepartmentCostStats[] = [];
    for (const [department, { total, count }] of departmentCosts) {
      stats.push({
        department,
        averageCost: total / count,
        recordCount: count,
      });
    }

    return stats;
  }

  /**
   * 获取科室均次费用
   */
  private getDepartmentAverageCost(department: string, stats: DepartmentCostStats[]): number {
    const deptStats = stats.find(s => s.department === department);
    return deptStats?.averageCost || 0;
  }

  /**
   * 计算两次住院之间的天数
   */
  private daysBetween(date1: Date, date2: Date): number {
    const oneDay = 24 * 60 * 60 * 1000;
    const diffMs = date2.getTime() - date1.getTime();
    return Math.round(diffMs / oneDay);
  }

  /**
   * 检测分解住院模式
   * @param records 住院记录列表
   * @param rule 规则模型（用于获取配置参数）
   * @returns 检测结果
   */
  detect(records: MappedRecord[], rule?: RuleModel): DetectionResult {
    const startTime = Date.now();
    const violations: RuleViolationRecord[] = [];

    // 获取配置参数
    const daysWindow = rule?.condition?.params?.daysWindow as number || this.config.daysWindow;
    const costThresholdMultiplier = rule?.condition?.params?.costThresholdMultiplier as number || this.config.costThresholdMultiplier;

    // 标准化住院记录
    const hospitalizations = this.extractHospitalizationRecords(records);

    // 计算科室均次费用
    const departmentStats = this.calculateDepartmentAverageCost(hospitalizations);

    // 按患者ID分组
    const patientRecords = new Map<string, HospitalizationRecord[]>();
    for (const record of hospitalizations) {
      const existing = patientRecords.get(record.patientId) || [];
      existing.push(record);
      patientRecords.set(record.patientId, existing);
    }

    // 对每个患者的多次住院记录进行分析
    for (const [patientId, patientHospitalizations] of patientRecords) {
      // 按入院日期排序
      patientHospitalizations.sort((a, b) => a.admissionDate.getTime() - b.admissionDate.getTime());

      // 检查相邻两次住院是否存在分解住院嫌疑
      for (let i = 0; i < patientHospitalizations.length - 1; i++) {
        const current = patientHospitalizations[i];
        const next = patientHospitalizations[i + 1];

        // 必须有出院日期
        if (!current.dischargeDate) continue;

        // 计算出院与下次入院之间的天数
        const daysBetweenAdmissions = this.daysBetween(current.dischargeDate, next.admissionDate);

        // 检查是否在时间窗口内（7天内再次入院）
        if (daysBetweenAdmissions < 0 || daysBetweenAdmissions > daysWindow) continue;

        // 获取科室均次费用和阈值
        const deptAverageCost = this.getDepartmentAverageCost(current.department, departmentStats);
        const costThreshold = deptAverageCost * costThresholdMultiplier;

        // 检查第一次住院费用是否超标
        // 如果第一次住院费用超过科室均次费用的1.5倍，且短期内再次入院，则存在分解住院嫌疑
        if (current.totalCost && deptAverageCost > 0 && current.totalCost >= costThreshold) {
          const violation = createViolationRecord({
            ruleId: this.config.ruleId,
            ruleName: this.config.ruleName,
            patientId: patientId,
            patientName: current.patientName,
            recordDate: next.admissionDate.toISOString().split('T')[0],
            department: next.department,
            severity: ViolationSeverity.WARNING,
            detail: `患者${current.patientName ? `【${current.patientName}】` : ''}${patientId}于${this.formatDate(current.admissionDate)}入院，${this.formatDate(current.dischargeDate)}出院（住院${this.daysBetween(current.admissionDate, current.dischargeDate || current.admissionDate)}天），总费用${current.totalCost?.toFixed(2)}元（科室均次费用${deptAverageCost.toFixed(2)}元的${costThresholdMultiplier}倍，已达阈值）。${daysBetweenAdmissions}天后（${this.formatDate(next.admissionDate)}）再次入院，存在"疑似分解住院"嫌疑。`,
            suggestion: `建议核查该患者两次住院的真实必要性，核实是否存在将一次住院分解为多次以规避费用控制的行为。若为病情需要，应提供相关病程记录和检查报告作为佐证。`,
            metadata: {
              previousAdmissionId: current.admissionId,
              previousAdmissionDate: current.admissionDate.toISOString().split('T')[0],
              previousDischargeDate: current.dischargeDate.toISOString().split('T')[0],
              previousDepartment: current.department,
              previousDiagnosis: current.diagnosis,
              previousDiagnosisCode: current.diagnosisCode,
              previousTotalCost: current.totalCost,
              departmentAverageCost: deptAverageCost,
              costThreshold: costThreshold,
              costThresholdMultiplier: costThresholdMultiplier,
              readmissionDate: next.admissionDate.toISOString().split('T')[0],
              readmissionDepartment: next.department,
              daysBetweenAdmissions,
            },
          });

          violations.push(violation);
        }
      }
    }

    // 按患者ID+日期+规则ID去重
    const uniqueViolations = this.deduplicateViolations(violations);

    const duration = Date.now() - startTime;

    return {
      ruleId: this.config.ruleId,
      ruleName: this.config.ruleName,
      violations: uniqueViolations,
      summary: {
        totalCount: uniqueViolations.length,
        bySeverity: {
          critical: uniqueViolations.filter(v => v.severity === ViolationSeverity.CRITICAL).length,
          warning: uniqueViolations.filter(v => v.severity === ViolationSeverity.WARNING).length,
          info: uniqueViolations.filter(v => v.severity === ViolationSeverity.INFO).length,
        },
        byRuleType: {
          [this.config.ruleId]: uniqueViolations.length,
        },
        byDepartment: this.aggregateByDepartment(uniqueViolations),
      },
      duration,
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * 格式化日期
   */
  private formatDate(date: Date): string {
    return date.toISOString().split('T')[0];
  }

  /**
   * 按科室统计
   */
  private aggregateByDepartment(violations: RuleViolationRecord[]): Record<string, number> {
    const byDepartment: Record<string, number> = {};
    for (const v of violations) {
      byDepartment[v.department] = (byDepartment[v.department] || 0) + 1;
    }
    return byDepartment;
  }

  /**
   * 违规记录去重
   */
  private deduplicateViolations(violations: RuleViolationRecord[]): RuleViolationRecord[] {
    const seen = new Set<string>();
    return violations.filter(v => {
      const key = `${v.patientId}-${v.recordDate}-${v.ruleId}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  /**
   * 获取检测配置
   */
  getConfig(): HospitalizationSplitDetectorConfig {
    return { ...this.config };
  }

  /**
   * 更新检测配置
   */
  updateConfig(config: Partial<HospitalizationSplitDetectorConfig>): void {
    this.config = { ...this.config, ...config };
  }
}