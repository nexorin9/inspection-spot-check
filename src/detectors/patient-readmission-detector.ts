import { MappedRecord } from '../data/csv-sheet-mapper';
import { RuleViolationRecord, createViolationRecord } from '../domain/rule-violation-record';
import { ViolationSeverity } from '../domain/violation-severity';
import { RuleModel } from '../domain/rule-model';
import { DetectionResult } from '../domain/detection-result';

/**
 * 挂床检测配置
 */
export interface BearHulDetectorConfig {
  /** 时间窗口（天），默认3天 */
  daysWindow: number;
  /** ICD相似度阈值（默认0.8，前3位相同即相似） */
  icdSimilarityThreshold: number;
  /** 规则ID */
  ruleId: string;
  /** 规则名称 */
  ruleName: string;
}

/**
 * 默认配置
 */
const DEFAULT_CONFIG: BearHulDetectorConfig = {
  daysWindow: 3,
  icdSimilarityThreshold: 0.8,
  ruleId: 'b01',
  ruleName: '疑似挂床住院',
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
}

/**
 * 挂床检测引擎
 * 检测同一患者出院3天内以相似诊断再次入院的可疑模式
 */
export class PatientReadmissionBearHulDetector {
  private config: BearHulDetectorConfig;

  constructor(config?: Partial<BearHulDetectorConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * 从MappedRecord提取标准化的住院记录
   */
  private extractHospitalizationRecords(records: MappedRecord[]): HospitalizationRecord[] {
    const hospitalizations: HospitalizationRecord[] = [];

    for (const record of records) {
      if (!record.patientId) continue;

      // 跳过没有入院日期的记录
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
      };

      hospitalizations.push(hospitalization);
    }

    return hospitalizations;
  }

  /**
   * 提取ICD主分类（前3位）
   */
  private extractIcdMainClass(diagnosisCode?: string): string | null {
    if (!diagnosisCode) return null;
    // 清理ICD编码，只保留字母和数字
    const cleaned = diagnosisCode.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    if (cleaned.length < 3) return cleaned;
    return cleaned.substring(0, 3);
  }

  /**
   * 判断两个ICD编码是否相似（前3位相同）
   */
  private isIcdSimilar(code1?: string, code2?: string): boolean {
    const main1 = this.extractIcdMainClass(code1);
    const main2 = this.extractIcdMainClass(code2);
    if (!main1 || !main2) return false;
    return main1 === main2;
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
   * 检测挂床模式
   * @param records 住院记录列表
   * @param rule 规则模型（用于获取配置参数）
   * @returns 检测结果
   */
  detect(records: MappedRecord[], rule?: RuleModel): DetectionResult {
    const startTime = Date.now();
    const violations: RuleViolationRecord[] = [];

    // 获取时间窗口配置
    const daysWindow = rule?.condition?.params?.days as number || this.config.daysWindow;

    // 标准化住院记录
    const hospitalizations = this.extractHospitalizationRecords(records);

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

      // 检查相邻两次住院是否符合挂床模式
      for (let i = 0; i < patientHospitalizations.length - 1; i++) {
        const current = patientHospitalizations[i];
        const next = patientHospitalizations[i + 1];

        // 必须有出院日期
        if (!current.dischargeDate) continue;

        // 计算出院与下次入院之间的天数
        const daysBetweenAdmissions = this.daysBetween(current.dischargeDate, next.admissionDate);

        // 检查是否在时间窗口内
        if (daysBetweenAdmissions < 0 || daysBetweenAdmissions > daysWindow) continue;

        // 检查诊断是否相似
        const isSimilarDiagnosis = this.isIcdSimilar(current.diagnosisCode, next.diagnosisCode);

        if (isSimilarDiagnosis) {
          // 符合挂床模式：出院N天内以相似诊断再次入院
          const violation = createViolationRecord({
            ruleId: this.config.ruleId,
            ruleName: this.config.ruleName,
            patientId: patientId,
            patientName: current.patientName,
            recordDate: next.admissionDate.toISOString().split('T')[0],
            department: next.department,
            severity: ViolationSeverity.CRITICAL,
            detail: `患者${current.patientName ? `【${current.patientName}】` : ''}${patientId}于${this.formatDate(current.dischargeDate)}出院，${daysBetweenAdmissions}天后（${this.formatDate(next.admissionDate)}）以相似诊断【${next.diagnosisCode || next.diagnosis || '未知'}】再次入院，符合"疑似挂床住院"模式。`,
            suggestion: `建议核查该患者两次住院的真实住院必要性，核实是否存在挂床行为。若确为病情反复，应提供相关病程记录和检查报告作为佐证。`,
            metadata: {
              previousAdmissionDate: current.admissionDate.toISOString().split('T')[0],
              previousDischargeDate: current.dischargeDate.toISOString().split('T')[0],
              previousDiagnosis: current.diagnosis,
              previousDiagnosisCode: current.diagnosisCode,
              previousDepartment: current.department,
              readmissionDate: next.admissionDate.toISOString().split('T')[0],
              readmissionDiagnosis: next.diagnosis,
              readmissionDiagnosisCode: next.diagnosisCode,
              readmissionDepartment: next.department,
              daysBetweenAdmissions,
              icdMainClass: this.extractIcdMainClass(next.diagnosisCode),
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
  getConfig(): BearHulDetectorConfig {
    return { ...this.config };
  }

  /**
   * 更新检测配置
   */
  updateConfig(config: Partial<BearHulDetectorConfig>): void {
    this.config = { ...this.config, ...config };
  }
}
