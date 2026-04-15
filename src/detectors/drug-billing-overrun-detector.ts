import { RuleViolationRecord, createViolationRecord } from '../domain/rule-violation-record';
import { ViolationSeverity } from '../domain/violation-severity';
import { RuleModel } from '../domain/rule-model';
import { DetectionResult } from '../domain/detection-result';

/**
 * 药品计费记录（标准化格式）
 */
export interface DrugBillingRecord {
  patientId: string;
  patientName?: string;
  drugName: string;
  specification?: string;
  billingQuantity: number;
  billingDate: Date;
  department: string;
  batchNo?: string;
  unit?: string;
  rawRecord: Record<string, unknown>;
}

/**
 * 药品发药记录（标准化格式）
 */
export interface DrugDispensingRecord {
  patientId: string;
  patientName?: string;
  drugName: string;
  specification?: string;
  dispensingQuantity: number;
  dispensingDate: Date;
  department: string;
  batchNo?: string;
  unit?: string;
  rawRecord: Record<string, unknown>;
}

/**
 * 药品虚记检测配置
 */
export interface DrugBillingOverrunDetectorConfig {
  /** 容差系数（默认1.05=允许5%合理损耗） */
  toleranceFactor: number;
  /** 规则ID */
  ruleId: string;
  /** 规则名称 */
  ruleName: string;
  /** 是否启用批次维度比对 */
  enableBatchMatching: boolean;
}

/**
 * 默认配置
 */
const DEFAULT_CONFIG: DrugBillingOverrunDetectorConfig = {
  toleranceFactor: 1.05,
  ruleId: 'b03',
  ruleName: '疑似药品虚记',
  enableBatchMatching: true,
};

/**
 * 药品虚记检测引擎
 * 检测「计费数量 > 实际发药数量×容差」的异常模式
 * 典型场景：药房实际发药100盒，但计费系统计费105盒以上（超出容差范围）
 */
export class DrugBillingOverrunDetector {
  private config: DrugBillingOverrunDetectorConfig;

  constructor(config?: Partial<DrugBillingOverrunDetectorConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * 从MappedRecord提取标准化的药品计费记录
   */
  private extractBillingRecords(records: Record<string, unknown>[]): DrugBillingRecord[] {
    const billings: DrugBillingRecord[] = [];

    for (const record of records) {
      const patientId = this.getFieldValue(record, ['patientId', 'patient_id', '住院号', '患者ID', '病历号']);
      const drugName = this.getFieldValue(record, ['drugName', 'drug_name', '药品名称', '药名', 'ywmc', 'ypmc']);
      const billingQuantity = this.parseNumber(this.getFieldValue(record, ['billingQuantity', 'billing_quantity', '计费数量', 'billing_amount', '计费盒数', '西药费', '中药费']));

      if (!patientId || !drugName || billingQuantity === undefined) continue;

      const billingDate = this.parseDate(this.getFieldValue(record, ['billingDate', 'billing_date', '计费日期', '计费时间', 'charge_date']));
      if (!billingDate) continue;

      billings.push({
        patientId: String(patientId),
        patientName: this.getFieldValueAsString(record, ['patientName', 'patient_name', '患者姓名', '姓名', 'xm']),
        drugName: String(drugName),
        specification: this.getFieldValueAsString(record, ['specification', 'spec', '规格', 'gg']),
        billingQuantity,
        billingDate,
        department: this.getFieldValueAsString(record, ['department', 'dept', '科室', 'ks', '病区', 'ward']) || '',
        batchNo: this.getFieldValueAsString(record, ['batchNo', 'batch_no', 'batch', '批号', 'ph']),
        unit: this.getFieldValueAsString(record, ['unit', 'dw', '单位']),
        rawRecord: record,
      });
    }

    return billings;
  }

  /**
   * 从MappedRecord提取标准化的药品发药记录
   */
  private extractDispensingRecords(records: Record<string, unknown>[]): DrugDispensingRecord[] {
    const dispensings: DrugDispensingRecord[] = [];

    for (const record of records) {
      const patientId = this.getFieldValue(record, ['patientId', 'patient_id', '住院号', '患者ID', '病历号']);
      const drugName = this.getFieldValue(record, ['drugName', 'drug_name', '药品名称', '药名', 'ywmc', 'ypmc']);
      const dispensingQuantity = this.parseNumber(this.getFieldValue(record, ['dispensingQuantity', 'dispensing_quantity', '发药数量', '实发数量', 'fysl']));

      if (!patientId || !drugName || dispensingQuantity === undefined) continue;

      const dispensingDate = this.parseDate(this.getFieldValue(record, ['dispensingDate', 'dispensing_date', '发药日期', '发药时间', 'fy_date']));
      if (!dispensingDate) continue;

      dispensings.push({
        patientId: String(patientId),
        patientName: this.getFieldValueAsString(record, ['patientName', 'patient_name', '患者姓名', '姓名', 'xm']),
        drugName: String(drugName),
        specification: this.getFieldValueAsString(record, ['specification', 'spec', '规格', 'gg']),
        dispensingQuantity,
        dispensingDate,
        department: this.getFieldValueAsString(record, ['department', 'dept', '科室', 'ks', '病区', 'ward']) || '',
        batchNo: this.getFieldValueAsString(record, ['batchNo', 'batch_no', 'batch', '批号', 'ph']),
        unit: this.getFieldValueAsString(record, ['unit', 'dw', '单位']),
        rawRecord: record,
      });
    }

    return dispensings;
  }

  /**
   * 获取字段值（多别名支持）
   */
  private getFieldValue(record: Record<string, unknown>, aliases: string[]): unknown {
    for (const alias of aliases) {
      // 精确匹配
      if (record[alias] !== undefined && record[alias] !== null && record[alias] !== '') {
        return record[alias];
      }
      // 忽略大小写匹配
      for (const key of Object.keys(record)) {
        if (key.toLowerCase() === alias.toLowerCase()) {
          return record[key];
        }
      }
    }
    return undefined;
  }

  /**
   * 获取字段值作为字符串
   */
  private getFieldValueAsString(record: Record<string, unknown>, aliases: string[]): string | undefined {
    const value = this.getFieldValue(record, aliases);
    if (value === undefined || value === null || value === '') return undefined;
    return String(value).trim();
  }

  /**
   * 解析日期
   */
  private parseDate(value: unknown): Date | undefined {
    if (!value) return undefined;
    if (value instanceof Date) return value;

    const strValue = String(value).trim();
    if (!strValue) return undefined;

    const datePatterns: { regex: RegExp; parse: (m: RegExpMatchArray) => Date }[] = [
      { regex: /^(\d{4})-(\d{1,2})-(\d{1,2})$/, parse: (m) => new Date(parseInt(m[1]), parseInt(m[2]) - 1, parseInt(m[3])) },
      { regex: /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/, parse: (m) => new Date(parseInt(m[1]), parseInt(m[2]) - 1, parseInt(m[3])) },
      { regex: /^(\d{4})(\d{2})(\d{2})$/, parse: (m) => new Date(parseInt(m[1]), parseInt(m[2]) - 1, parseInt(m[3])) },
      { regex: /^(\d{4})年(\d{1,2})月(\d{1,2})日$/, parse: (m) => new Date(parseInt(m[1]), parseInt(m[2]) - 1, parseInt(m[3])) },
      { regex: /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, parse: (m) => new Date(parseInt(m[3]), parseInt(m[1]) - 1, parseInt(m[2])) },
      { regex: /^(\d{1,2})-(\d{1,2})-(\d{4})$/, parse: (m) => new Date(parseInt(m[3]), parseInt(m[1]) - 1, parseInt(m[2])) },
    ];

    for (const { regex, parse } of datePatterns) {
      const match = strValue.match(regex);
      if (match) {
        const date = parse(match);
        if (!isNaN(date.getTime())) return date;
      }
    }

    const date = new Date(strValue);
    return isNaN(date.getTime()) ? undefined : date;
  }

  /**
   * 解析数字
   */
  private parseNumber(value: unknown): number | undefined {
    if (typeof value === 'number') return value;
    if (!value) return undefined;
    const strValue = String(value).trim().replace(/[¥￥$,，]/g, '');
    const num = parseFloat(strValue);
    return isNaN(num) ? undefined : num;
  }

  /**
   * 标准化药品名称（去除空格、剂型后缀等）
   */
  private normalizeDrugName(name: string): string {
    return name.replace(/\s+/g, '').replace(/[（(].*[)）]/g, '').toLowerCase();
  }

  /**
   * 匹配键生成
   */
  private makeMatchKey(patientId: string, drugName: string, specification?: string, batchNo?: string): string {
    const normalizedDrug = this.normalizeDrugName(drugName);
    const spec = specification ? this.normalizeDrugName(specification) : '';
    const batch = this.config.enableBatchMatching && batchNo ? batchNo : '';
    return `${patientId}|${normalizedDrug}|${spec}|${batch}`;
  }

  /**
   * 检测药品虚记模式
   * @param billingRecords 药品计费记录列表
   * @param dispensingRecords 药品发药记录列表
   * @param rule 规则模型（用于获取配置参数）
   * @returns 检测结果
   */
  detect(billingRecords: Record<string, unknown>[], dispensingRecords: Record<string, unknown>[], rule?: RuleModel): DetectionResult {
    const startTime = Date.now();
    const violations: RuleViolationRecord[] = [];

    // 获取配置参数
    const toleranceFactor = (rule?.condition?.params?.toleranceFactor as number) || this.config.toleranceFactor;

    // 标准化记录
    const billings = this.extractBillingRecords(billingRecords);
    const dispensings = this.extractDispensingRecords(dispensingRecords);

    // 按患者+药品聚合计费数量
    const billingAgg = new Map<string, { total: number; records: DrugBillingRecord[]; department: string }>();

    for (const billing of billings) {
      const key = this.makeMatchKey(billing.patientId, billing.drugName, billing.specification, billing.batchNo);
      const existing = billingAgg.get(key) || { total: 0, records: [], department: billing.department };
      existing.total += billing.billingQuantity;
      existing.records.push(billing);
      billingAgg.set(key, existing);
    }

    // 按患者+药品聚合发药数量
    const dispensingAgg = new Map<string, { total: number; records: DrugDispensingRecord[] }>();

    for (const dispensing of dispensings) {
      const key = this.makeMatchKey(dispensing.patientId, dispensing.drugName, dispensing.specification, dispensing.batchNo);
      const existing = dispensingAgg.get(key) || { total: 0, records: [] };
      existing.total += dispensing.dispensingQuantity;
      existing.records.push(dispensing);
      dispensingAgg.set(key, existing);
    }

    // 对每个计费记录检查是否超过容差
    for (const [key, billingInfo] of billingAgg) {
      const dispensingInfo = dispensingAgg.get(key);

      // 如果没有对应的发药记录，计费数量全部可疑
      if (!dispensingInfo) {
        const sampleRecord = billingInfo.records[0];
        const violation = this.createViolation(
          sampleRecord,
          billingInfo.total,
          0,
          toleranceFactor,
          `该患者无对应发药记录`
        );
        violations.push(violation);
        continue;
      }

      // 检查是否超过容差
      const allowedQuantity = dispensingInfo.total * toleranceFactor;
      if (billingInfo.total > allowedQuantity) {
        const sampleRecord = billingInfo.records[0];
        const excessQuantity = billingInfo.total - dispensingInfo.total;
        const excessRate = ((billingInfo.total / dispensingInfo.total) - 1) * 100;
        const violation = this.createViolation(
          sampleRecord,
          billingInfo.total,
          dispensingInfo.total,
          toleranceFactor,
          `计费数量超出允许损耗范围：实际多计${excessQuantity.toFixed(2)}个（${excessRate.toFixed(1)}%），超过${toleranceFactor}倍容差`
        );
        violations.push(violation);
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
   * 创建违规记录
   */
  private createViolation(
    record: DrugBillingRecord,
    billingQuantity: number,
    dispensingQuantity: number,
    toleranceFactor: number,
    reason: string
  ): RuleViolationRecord {
    return createViolationRecord({
      ruleId: this.config.ruleId,
      ruleName: this.config.ruleName,
      patientId: record.patientId,
      patientName: record.patientName,
      recordDate: record.billingDate.toISOString().split('T')[0],
      department: record.department,
      severity: ViolationSeverity.CRITICAL,
      detail: `患者${record.patientName ? `【${record.patientName}】` : ''}${record.patientId}，药品【${record.drugName}】${record.specification ? `（${record.specification}）` : ''}：计费数量${billingQuantity.toFixed(2)}${record.unit || '个'}，实际发药${dispensingQuantity.toFixed(2)}${record.unit || '个'}，${reason}，存在"疑似药品虚记"嫌疑。`,
      suggestion: `建议核查该患者的药品计费与发药记录，核实是否存在虚假计费或药品虚记行为。若为系统数据误差，应提供药房原始发药记录作为佐证；若确存在虚记，应追回相关费用并整改。`,
      metadata: {
        drugName: record.drugName,
        specification: record.specification,
        billingQuantity,
        dispensingQuantity,
        toleranceFactor,
        excessQuantity: billingQuantity - dispensingQuantity,
        excessRate: dispensingQuantity > 0 ? ((billingQuantity / dispensingQuantity) - 1) * 100 : 0,
        batchNo: record.batchNo,
        unit: record.unit,
        department: record.department,
      },
    });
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
  getConfig(): DrugBillingOverrunDetectorConfig {
    return { ...this.config };
  }

  /**
   * 更新检测配置
   */
  updateConfig(config: Partial<DrugBillingOverrunDetectorConfig>): void {
    this.config = { ...this.config, ...config };
  }
}