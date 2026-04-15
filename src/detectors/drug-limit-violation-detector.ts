import { RuleViolationRecord, createViolationRecord } from '../domain/rule-violation-record';
import { ViolationSeverity } from '../domain/violation-severity';
import { RuleModel } from '../domain/rule-model';
import { DetectionResult } from '../domain/detection-result';

/**
 * 医嘱记录（标准化格式）
 */
export interface MedicalOrderRecord {
  patientId: string;
  patientName?: string;
  drugName: string;
  drugCode?: string;
  specification?: string;
  dosage: number;
  dosageUnit?: string;
  frequency: number;
  frequencyUnit?: string;
  route?: string;
  startDate: Date;
  endDate?: Date;
  department: string;
  diagnosis?: string;
  diagnosisCode?: string;
  rawRecord: Record<string, unknown>;
}

/**
 * 诊断记录（标准化格式）
 */
export interface DiagnosisRecord {
  patientId: string;
  patientName?: string;
  diagnosisName: string;
  diagnosisCode?: string;
  diagnosisType?: string;
  department: string;
  recordDate: Date;
  rawRecord: Record<string, unknown>;
}

/**
 * 药品限制规则
 */
export interface DrugLimitRule {
  drugName: string;
  drugCode?: string;
  /** 适应症限制：允许的诊断列表（为空表示不限） */
  allowedDiagnoses?: string[];
  /** 诊断代码限制（ICD-10） */
  allowedDiagnosisCodes?: string[];
  /** 日剂量上限 */
  dailyDosageLimit?: number;
  /** 单次剂量上限 */
  singleDosageLimit?: number;
  /** 频次上限（次/天） */
  frequencyLimit?: number;
  /** 限用科室 */
  restrictedDepartments?: string[];
  /** 限制说明 */
  description?: string;
}

/**
 * 超限用药检测配置
 */
export interface DrugLimitViolationDetectorConfig {
  /** 规则ID */
  ruleId: string;
  /** 规则名称 */
  ruleName: string;
  /** 是否检查适应症 */
  checkIndication: boolean;
  /** 是否检查剂量 */
  checkDosage: boolean;
  /** 药品限制规则库 */
  drugLimitRules: DrugLimitRule[];
  /** 是否启用模糊匹配 */
  fuzzyMatch: boolean;
}

/**
 * 默认配置
 */
const DEFAULT_CONFIG: DrugLimitViolationDetectorConfig = {
  ruleId: 'b05',
  ruleName: '疑似超限用药',
  checkIndication: true,
  checkDosage: true,
  drugLimitRules: [],
  fuzzyMatch: true,
};

/**
 * 超限用药检测引擎
 * 检测「药品使用超出适应症限制或剂量限制」的模式
 * 典型场景：
 * 1. 药品限用于特定诊断，但患者无相应诊断
 * 2. 药品剂量超出说明书或医保限制
 * 3. 药品使用超出允许的频次
 */
export class DrugLimitViolationDetector {
  private config: DrugLimitViolationDetectorConfig;

  constructor(config?: Partial<DrugLimitViolationDetectorConfig>) {
    this.config = {
      ...DEFAULT_CONFIG,
      ...config,
      drugLimitRules: [...(config?.drugLimitRules || DEFAULT_CONFIG.drugLimitRules)],
    };
  }

  /**
   * 从MappedRecord提取标准化的医嘱记录
   */
  private extractOrderRecords(records: Record<string, unknown>[]): MedicalOrderRecord[] {
    const orders: MedicalOrderRecord[] = [];

    for (const record of records) {
      const patientId = this.getFieldValue(record, ['patientId', 'patient_id', '住院号', '患者ID', '病历号']);
      const drugName = this.getFieldValue(record, ['drugName', 'drug_name', '药品名称', '药名', 'ywmc', 'ypmc']);
      const dosage = this.parseNumber(this.getFieldValue(record, ['dosage', 'dose', '单次剂量', '剂量', 'jl', 'djl']));
      const frequency = this.parseNumber(this.getFieldValue(record, ['frequency', 'freq', '频次', '每日次数', 'pc', 'mrcs']));

      if (!patientId || !drugName) continue;
      if (dosage === undefined && frequency === undefined) continue;

      const startDate = this.parseDate(this.getFieldValue(record, ['startDate', 'start_date', '开始日期', '开嘱日期', 'ksrq', 'kzsj']));
      if (!startDate) continue;

      orders.push({
        patientId: String(patientId),
        patientName: this.getFieldValueAsString(record, ['patientName', 'patient_name', '患者姓名', '姓名', 'xm']),
        drugName: String(drugName),
        drugCode: this.getFieldValueAsString(record, ['drugCode', 'drug_code', '药品编码', 'ypbm']),
        specification: this.getFieldValueAsString(record, ['specification', 'spec', '规格', 'gg']),
        dosage: dosage || 0,
        dosageUnit: this.getFieldValueAsString(record, ['dosageUnit', 'dosage_unit', '剂量单位', 'jldw']),
        frequency: frequency || 1,
        frequencyUnit: this.getFieldValueAsString(record, ['frequencyUnit', 'frequency_unit', '频次单位']),
        route: this.getFieldValueAsString(record, ['route', '用药途径', 'ytfl']),
        startDate,
        endDate: this.parseDate(this.getFieldValue(record, ['endDate', 'end_date', '结束日期', '停嘱日期', 'tzrq'])),
        department: this.getFieldValueAsString(record, ['department', 'dept', '科室', 'ks', '病区', 'ward']) || '',
        diagnosis: this.getFieldValueAsString(record, ['diagnosis', 'diagnose', '临床诊断', 'zdmc', 'mzzd', 'zzmc']),
        diagnosisCode: this.getFieldValueAsString(record, ['diagnosisCode', 'diagnosis_code', '诊断编码', 'zdbm', 'icd10']),
        rawRecord: record,
      });
    }

    return orders;
  }

  /**
   * 从MappedRecord提取标准化的诊断记录
   */
  private extractDiagnosisRecords(records: Record<string, unknown>[]): DiagnosisRecord[] {
    const diagnoses: DiagnosisRecord[] = [];

    for (const record of records) {
      const patientId = this.getFieldValue(record, ['patientId', 'patient_id', '住院号', '患者ID', '病历号']);
      const diagnosisName = this.getFieldValue(record, ['diagnosisName', 'diagnosis_name', '诊断名称', 'zdmc', 'mzzd', 'zzmc']);
      const diagnosisCode = this.getFieldValue(record, ['diagnosisCode', 'diagnosis_code', '诊断编码', 'zdbm', 'icd10', 'icd']);

      if (!patientId || !diagnosisName) continue;

      const recordDate = this.parseDate(this.getFieldValue(record, ['recordDate', 'record_date', '诊断日期', 'zdrq'])) || new Date();

      diagnoses.push({
        patientId: String(patientId),
        patientName: this.getFieldValueAsString(record, ['patientName', 'patient_name', '患者姓名', '姓名', 'xm']),
        diagnosisName: String(diagnosisName),
        diagnosisCode: diagnosisCode ? String(diagnosisCode) : undefined,
        diagnosisType: this.getFieldValueAsString(record, ['diagnosisType', 'diagnosis_type', '诊断类型', 'zdlx']),
        department: this.getFieldValueAsString(record, ['department', 'dept', '科室', 'ks']) || '',
        recordDate,
        rawRecord: record,
      });
    }

    return diagnoses;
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
   * 标准化药品名称
   */
  private normalizeDrugName(name: string): string {
    return name.replace(/\s+/g, '').replace(/[（(].*[)）]/g, '').toLowerCase();
  }

  /**
   * 标准化诊断名称
   */
  private normalizeDiagnosis(name: string): string {
    return name.replace(/\s+/g, '').replace(/[，,]/g, '').toLowerCase();
  }

  /**
   * 查找匹配的药品限制规则
   */
  private findMatchingRule(drugName: string, drugCode?: string): DrugLimitRule | undefined {
    const normalizedDrug = this.normalizeDrugName(drugName);

    for (const rule of this.config.drugLimitRules) {
      const ruleDrugName = this.normalizeDrugName(rule.drugName);

      // 精确匹配药品名称
      if (ruleDrugName === normalizedDrug) {
        return rule;
      }

      // 模糊匹配（包含关系）
      if (this.config.fuzzyMatch) {
        if (normalizedDrug.includes(ruleDrugName) || ruleDrugName.includes(normalizedDrug)) {
          return rule;
        }
      }

      // 药品编码匹配
      if (drugCode && rule.drugCode && drugCode === rule.drugCode) {
        return rule;
      }
    }

    return undefined;
  }

  /**
   * 检查诊断是否匹配限制规则
   */
  private checkIndicationViolation(order: MedicalOrderRecord, rule: DrugLimitRule, patientDiagnoses: DiagnosisRecord[]): boolean {
    if (!this.config.checkIndication) return false;
    if (!rule.allowedDiagnoses?.length && !rule.allowedDiagnosisCodes?.length) return false;

    // 查找患者的主要诊断（取第一条，假设是主诊断）
    const primaryDiagnosis = patientDiagnoses.find(d => d.patientId === order.patientId);
    if (!primaryDiagnosis) return true; // 无诊断记录，疑似超限

    const patientDiagnosis = primaryDiagnosis.diagnosisName || '';
    const patientDiagnosisCode = primaryDiagnosis.diagnosisCode || '';
    const normalizedPatientDiagnosis = this.normalizeDiagnosis(patientDiagnosis);

    // 检查诊断名称匹配
    for (const allowed of rule.allowedDiagnoses || []) {
      const normalizedAllowed = this.normalizeDiagnosis(allowed);
      if (normalizedPatientDiagnosis.includes(normalizedAllowed) ||
          normalizedAllowed.includes(normalizedPatientDiagnosis)) {
        return false; // 匹配成功，不违规
      }
    }

    // 检查诊断编码匹配
    if (rule.allowedDiagnosisCodes?.length) {
      if (rule.allowedDiagnosisCodes.some(code =>
        patientDiagnosisCode.includes(code) || code.includes(patientDiagnosisCode)
      )) {
        return false; // 匹配成功，不违规
      }
    }

    return true; // 未匹配，疑似超限
  }

  /**
   * 检查剂量是否超限
   */
  private checkDosageViolation(order: MedicalOrderRecord, rule: DrugLimitRule): { violated: boolean; reason?: string } {
    if (!this.config.checkDosage) return { violated: false };

    const dailyDosage = order.dosage * order.frequency;

    // 检查日剂量上限
    if (rule.dailyDosageLimit && dailyDosage > rule.dailyDosageLimit) {
      return {
        violated: true,
        reason: `日剂量${dailyDosage.toFixed(2)}${order.dosageUnit || '单位'}超过限制${rule.dailyDosageLimit}${order.dosageUnit || '单位'}`
      };
    }

    // 检查单次剂量上限
    if (rule.singleDosageLimit && order.dosage > rule.singleDosageLimit) {
      return {
        violated: true,
        reason: `单次剂量${order.dosage.toFixed(2)}${order.dosageUnit || '单位'}超过限制${rule.singleDosageLimit}${order.dosageUnit || '单位'}`
      };
    }

    // 检查频次上限
    if (rule.frequencyLimit && order.frequency > rule.frequencyLimit) {
      return {
        violated: true,
        reason: `频次${order.frequency}次/天超过限制${rule.frequencyLimit}次/天`
      };
    }

    return { violated: false };
  }

  /**
   * 检测超限用药模式
   * @param orderRecords 医嘱记录列表
   * @param diagnosisRecords 诊断记录列表
   * @param rule 规则模型（用于获取配置参数）
   * @returns 检测结果
   */
  detect(orderRecords: Record<string, unknown>[], diagnosisRecords: Record<string, unknown>[], rule?: RuleModel): DetectionResult {
    const startTime = Date.now();
    const violations: RuleViolationRecord[] = [];

    // 标准化记录
    const orders = this.extractOrderRecords(orderRecords);
    const diagnoses = this.extractDiagnosisRecords(diagnosisRecords);

    // 按患者+药品分组医嘱
    const orderGroups = new Map<string, MedicalOrderRecord[]>();
    for (const order of orders) {
      const key = `${order.patientId}|${this.normalizeDrugName(order.drugName)}`;
      const existing = orderGroups.get(key) || [];
      existing.push(order);
      orderGroups.set(key, existing);
    }

    // 获取配置中的规则
    const checkIndication = (rule?.condition?.params?.checkIndication as boolean) ?? this.config.checkIndication;
    const checkDosage = (rule?.condition?.params?.checkDosage as boolean) ?? this.config.checkDosage;

    // 对每个医嘱组检测超限
    for (const [key, orderList] of orderGroups) {
      const sampleOrder = orderList[0];
      const matchingRule = this.findMatchingRule(sampleOrder.drugName, sampleOrder.drugCode);

      if (!matchingRule) continue; // 无匹配规则，不检查

      // 聚合该组的剂量信息
      const totalDailyDosage = orderList.reduce((sum, o) => sum + o.dosage * o.frequency, 0);
      const avgDosage = orderList.reduce((sum, o) => sum + o.dosage, 0) / orderList.length;
      const maxFrequency = Math.max(...orderList.map(o => o.frequency));

      // 获取患者诊断
      const patientDiagnoses = diagnoses.filter(d => d.patientId === sampleOrder.patientId);

      // 检查适应症违规
      if (checkIndication) {
        const indicationViolation = this.checkIndicationViolation(sampleOrder, matchingRule, patientDiagnoses);
        if (indicationViolation) {
          const violation = this.createViolation(
            sampleOrder,
            'indication',
            matchingRule,
            `该药品【${sampleOrder.drugName}】仅限以下适应症使用：${matchingRule.allowedDiagnoses?.join('、') || matchingRule.allowedDiagnosisCodes?.join('、') || '特定诊断'}。患者诊断为：${patientDiagnoses[0]?.diagnosisName || '未知'}。`
          );
          violations.push(violation);
        }
      }

      // 检查剂量违规
      if (checkDosage) {
        // 临时修改配置用于检测
        const testOrder = { ...sampleOrder, dosage: avgDosage, frequency: maxFrequency };
        const dosageCheck = this.checkDosageViolation(testOrder, matchingRule);

        if (dosageCheck.violated) {
          const violation = this.createViolation(
            sampleOrder,
            'dosage',
            matchingRule,
            `患者${sampleOrder.patientName ? `【${sampleOrder.patientName}】` : ''}${sampleOrder.patientId}使用药品【${sampleOrder.drugName}】${dosageCheck.reason}，疑似超限用药。`
          );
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
   * 创建违规记录
   */
  private createViolation(
    order: MedicalOrderRecord,
    violationType: 'indication' | 'dosage',
    rule: DrugLimitRule,
    reason: string
  ): RuleViolationRecord {
    const severity = violationType === 'indication' ? ViolationSeverity.WARNING : ViolationSeverity.WARNING;

    return createViolationRecord({
      ruleId: this.config.ruleId,
      ruleName: this.config.ruleName,
      patientId: order.patientId,
      patientName: order.patientName,
      recordDate: order.startDate.toISOString().split('T')[0],
      department: order.department,
      severity,
      detail: reason,
      suggestion: `建议核查该患者的用药合理性：1）核实医嘱与患者诊断是否匹配；2）核查剂量与频次是否符合药品说明书及医保限制；3）如确为超限用药，需提供充分的临床依据，并评估是否需要调整用药方案。`,
      metadata: {
        drugName: order.drugName,
        drugCode: order.drugCode,
        specification: order.specification,
        dosage: order.dosage,
        dosageUnit: order.dosageUnit,
        frequency: order.frequency,
        frequencyUnit: order.frequencyUnit,
        route: order.route,
        diagnosis: order.diagnosis,
        diagnosisCode: order.diagnosisCode,
        violationType,
        limitRule: rule,
        department: order.department,
      },
    });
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
  getConfig(): DrugLimitViolationDetectorConfig {
    return { ...this.config };
  }

  /**
   * 更新检测配置
   */
  updateConfig(config: Partial<DrugLimitViolationDetectorConfig>): void {
    this.config = { ...this.config, ...config };
  }

  /**
   * 添加药品限制规则
   */
  addDrugLimitRule(rule: DrugLimitRule): void {
    this.config.drugLimitRules.push(rule);
  }

  /**
   * 批量添加药品限制规则
   */
  addDrugLimitRules(rules: DrugLimitRule[]): void {
    this.config.drugLimitRules.push(...rules);
  }

  /**
   * 清除所有规则
   */
  clearRules(): void {
    this.config.drugLimitRules = [];
  }
}
