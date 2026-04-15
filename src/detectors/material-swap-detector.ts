import { RuleViolationRecord, createViolationRecord } from '../domain/rule-violation-record';
import { ViolationSeverity } from '../domain/violation-severity';
import { RuleModel } from '../domain/rule-model';
import { DetectionResult } from '../domain/detection-result';

/**
 * 耗材计费记录（标准化格式）
 */
export interface MaterialBillingRecord {
  patientId: string;
  patientName?: string;
  materialName: string;
  specification?: string;
  brand: string;
  billingQuantity: number;
  billingDate: Date;
  department: string;
  unit?: string;
  rawRecord: Record<string, unknown>;
}

/**
 * 耗材领用记录（标准化格式）
 */
export interface MaterialDispensingRecord {
  patientId: string;
  patientName?: string;
  materialName: string;
  specification?: string;
  brand: string;
  dispensingQuantity: number;
  dispensingDate: Date;
  department: string;
  unit?: string;
  rawRecord: Record<string, unknown>;
}

/**
 * 品牌映射配置（用于模糊匹配）
 */
export interface BrandMapping {
  /** 计费品牌 */
  billingBrand: string;
  /** 实际领用品牌 */
  dispensingBrand: string;
  /** 是否允许互换 */
  swappable: boolean;
}

/**
 * 串换项目检测配置
 */
export interface MaterialSwapDetectorConfig {
  /** 是否启用模糊匹配 */
  fuzzyMatch: boolean;
  /** 品牌映射表（用于已知替代关系） */
  brandMappings: BrandMapping[];
  /** 规则ID */
  ruleId: string;
  /** 规则名称 */
  ruleName: string;
}

/**
 * 默认配置
 */
const DEFAULT_CONFIG: MaterialSwapDetectorConfig = {
  fuzzyMatch: true,
  brandMappings: [],
  ruleId: 'b04',
  ruleName: '疑似串换项目',
};

/**
 * 串换项目检测引擎
 * 检测「计费A品牌实际领用B品牌」的串换模式
 * 典型场景：耗材计费系统记录某患者使用A品牌耗材，但实际领用记录显示使用的是B品牌
 */
export class MaterialSwapDetector {
  private config: MaterialSwapDetectorConfig;

  constructor(config?: Partial<MaterialSwapDetectorConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * 从MappedRecord提取标准化的耗材计费记录
   */
  private extractBillingRecords(records: Record<string, unknown>[]): MaterialBillingRecord[] {
    const billings: MaterialBillingRecord[] = [];

    for (const record of records) {
      const patientId = this.getFieldValue(record, ['patientId', 'patient_id', '住院号', '患者ID', '病历号']);
      const materialName = this.getFieldValue(record, ['materialName', 'material_name', 'material', '耗材名称', '耗材名', 'hcname', 'hcmc', '材料名称']);
      const brand = this.getFieldValue(record, ['brand', '品牌', 'pp', 'pinpai', 'bname']);
      const billingQuantity = this.parseNumber(this.getFieldValue(record, ['billingQuantity', 'billing_quantity', '计费数量', 'billing_amount', '计费盒数', 'sl']));

      if (!patientId || !materialName || billingQuantity === undefined) continue;

      const billingDate = this.parseDate(this.getFieldValue(record, ['billingDate', 'billing_date', '计费日期', '计费时间', 'charge_date']));
      if (!billingDate) continue;

      billings.push({
        patientId: String(patientId),
        patientName: this.getFieldValueAsString(record, ['patientName', 'patient_name', '患者姓名', '姓名', 'xm']),
        materialName: String(materialName),
        specification: this.getFieldValueAsString(record, ['specification', 'spec', '规格', 'gg']),
        brand: this.getFieldValueAsString(record, ['brand', '品牌', 'pp', 'pinpai', 'bname']) || '',
        billingQuantity,
        billingDate,
        department: this.getFieldValueAsString(record, ['department', 'dept', '科室', 'ks', '病区', 'ward']) || '',
        unit: this.getFieldValueAsString(record, ['unit', 'dw', '单位']),
        rawRecord: record,
      });
    }

    return billings;
  }

  /**
   * 从MappedRecord提取标准化的耗材领用记录
   */
  private extractDispensingRecords(records: Record<string, unknown>[]): MaterialDispensingRecord[] {
    const dispensings: MaterialDispensingRecord[] = [];

    for (const record of records) {
      const patientId = this.getFieldValue(record, ['patientId', 'patient_id', '住院号', '患者ID', '病历号']);
      const materialName = this.getFieldValue(record, ['materialName', 'material_name', 'material', '耗材名称', '耗材名', 'hcname', 'hcmc', '材料名称']);
      const brand = this.getFieldValue(record, ['brand', '品牌', 'pp', 'pinpai', 'bname', '实际品牌']);
      const dispensingQuantity = this.parseNumber(this.getFieldValue(record, ['dispensingQuantity', 'dispensing_quantity', '领用数量', '实发数量', 'lysl', 'fysl']));

      if (!patientId || !materialName || dispensingQuantity === undefined) continue;

      const dispensingDate = this.parseDate(this.getFieldValue(record, ['dispensingDate', 'dispensing_date', '领用日期', '发放日期', 'ly_date', 'fy_date']));
      if (!dispensingDate) continue;

      dispensings.push({
        patientId: String(patientId),
        patientName: this.getFieldValueAsString(record, ['patientName', 'patient_name', '患者姓名', '姓名', 'xm']),
        materialName: String(materialName),
        specification: this.getFieldValueAsString(record, ['specification', 'spec', '规格', 'gg']),
        brand: this.getFieldValueAsString(record, ['brand', '品牌', 'pp', 'pinpai', 'bname', '实际品牌']) || '',
        dispensingQuantity,
        dispensingDate,
        department: this.getFieldValueAsString(record, ['department', 'dept', '科室', 'ks', '病区', 'ward']) || '',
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
   * 标准化耗材名称（去除空格、型号后缀等）
   */
  private normalizeMaterialName(name: string): string {
    return name.replace(/\s+/g, '').replace(/[（(].*[)）]/g, '').toLowerCase();
  }

  /**
   * 标准化品牌名称
   */
  private normalizeBrand(brand: string): string {
    return brand.replace(/\s+/g, '').toLowerCase();
  }

  /**
   * 匹配键生成
   */
  private makeMatchKey(patientId: string, materialName: string, date: Date): string {
    const normalizedMaterial = this.normalizeMaterialName(materialName);
    const dateStr = date.toISOString().split('T')[0];
    return `${patientId}|${normalizedMaterial}|${dateStr}`;
  }

  /**
   * 检测品牌是否匹配
   */
  private brandsMatch(billingBrand: string, dispensingBrand: string): boolean {
    const normalizedBilling = this.normalizeBrand(billingBrand);
    const normalizedDispensing = this.normalizeBrand(dispensingBrand);

    // 精确匹配
    if (normalizedBilling === normalizedDispensing) return true;

    // 空品牌不参与比对
    if (!normalizedBilling || !normalizedDispensing) return true;

    // 模糊匹配模式
    if (this.config.fuzzyMatch) {
      // 检查是否是已知映射关系（可互换品牌）
      for (const mapping of this.config.brandMappings) {
        const normalizedMappingBilling = this.normalizeBrand(mapping.billingBrand);
        const normalizedMappingDispensing = this.normalizeBrand(mapping.dispensingBrand);
        if (mapping.swappable) {
          // 允许互换的品牌对，只要 billing 和 dispensing 都是映射中的品牌即匹配
          const billingInMapping = (normalizedBilling === normalizedMappingBilling);
          const dispensingInMapping = (normalizedDispensing === normalizedMappingDispensing);
          if (billingInMapping && dispensingInMapping) return true;
        }
      }

      // 模糊匹配：包含关系检测
      if (normalizedBilling.includes(normalizedDispensing) ||
          normalizedDispensing.includes(normalizedBilling)) {
        return true;
      }

      // 品牌名称相似度检测（简单编辑距离）
      const similarity = this.calculateSimilarity(normalizedBilling, normalizedDispensing);
      if (similarity >= 0.8) return true;
    }

    return false;
  }

  /**
   * 简单相似度计算（编辑距离归一化）
   */
  private calculateSimilarity(s1: string, s2: string): number {
    if (s1 === s2) return 1;
    if (!s1 || !s2) return 0;

    const len1 = s1.length;
    const len2 = s2.length;
    const maxLen = Math.max(len1, len2);
    if (maxLen === 0) return 1;

    const distance = this.levenshteinDistance(s1, s2);
    return 1 - distance / maxLen;
  }

  /**
   * 编辑距离算法
   */
  private levenshteinDistance(s1: string, s2: string): number {
    const m = s1.length;
    const n = s2.length;
    const dp: number[][] = Array(m + 1).fill(null).map(() => Array(n + 1).fill(0));

    for (let i = 0; i <= m; i++) dp[i][0] = i;
    for (let j = 0; j <= n; j++) dp[0][j] = j;

    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        if (s1[i - 1] === s2[j - 1]) {
          dp[i][j] = dp[i - 1][j - 1];
        } else {
          dp[i][j] = Math.min(
            dp[i - 1][j] + 1,
            dp[i][j - 1] + 1,
            dp[i - 1][j - 1] + 1
          );
        }
      }
    }

    return dp[m][n];
  }

  /**
   * 检测串换项目模式
   * @param billingRecords 耗材计费记录列表
   * @param dispensingRecords 耗材领用记录列表
   * @param rule 规则模型（用于获取配置参数）
   * @returns 检测结果
   */
  detect(billingRecords: Record<string, unknown>[], dispensingRecords: Record<string, unknown>[], rule?: RuleModel): DetectionResult {
    const startTime = Date.now();
    const violations: RuleViolationRecord[] = [];

    // 获取配置参数
    const fuzzyMatch = (rule?.condition?.params?.fuzzyMatch as boolean) ?? this.config.fuzzyMatch;

    // 标准化记录
    const billings = this.extractBillingRecords(billingRecords);
    const dispensings = this.extractDispensingRecords(dispensingRecords);

    // 按患者+耗材名称+日期聚合计费数量
    const billingAgg = new Map<string, {
      total: number;
      records: MaterialBillingRecord[];
      department: string;
      brands: Set<string>;
    }>();

    for (const billing of billings) {
      const key = this.makeMatchKey(billing.patientId, billing.materialName, billing.billingDate);
      const existing = billingAgg.get(key) || { total: 0, records: [], department: billing.department, brands: new Set() };
      existing.total += billing.billingQuantity;
      existing.records.push(billing);
      existing.department = billing.department;
      if (billing.brand) existing.brands.add(billing.brand);
      billingAgg.set(key, existing);
    }

    // 按患者+耗材名称+日期聚合领用数量
    const dispensingAgg = new Map<string, {
      total: number;
      records: MaterialDispensingRecord[];
      brands: Set<string>;
    }>();

    for (const dispensing of dispensings) {
      const key = this.makeMatchKey(dispensing.patientId, dispensing.materialName, dispensing.dispensingDate);
      const existing = dispensingAgg.get(key) || { total: 0, records: [], brands: new Set() };
      existing.total += dispensing.dispensingQuantity;
      existing.records.push(dispensing);
      if (dispensing.brand) existing.brands.add(dispensing.brand);
      dispensingAgg.set(key, existing);
    }

    // 对每个计费记录检查品牌是否匹配
    for (const [key, billingInfo] of billingAgg) {
      // 获取该患者+耗材+日期的领用记录
      const dispensingInfo = dispensingAgg.get(key);

      if (!dispensingInfo) {
        // 没有对应的领用记录，检查计费品牌是否存在问题（已领用但领用记录不存在的情况）
        continue;
      }

      // 比对计费品牌与领用品牌
      const billingBrands = Array.from(billingInfo.brands);
      const dispensingBrands = Array.from(dispensingInfo.brands);

      for (const billingBrand of billingBrands) {
        for (const dispensingBrand of dispensingBrands) {
          if (!this.brandsMatch(billingBrand, dispensingBrand)) {
            // 品牌不匹配，检测到串换
            const sampleRecord = billingInfo.records[0];
            const violation = this.createViolation(
              sampleRecord,
              billingBrand,
              dispensingBrand,
              `计费品牌【${billingBrand}】与实际领用品牌【${dispensingBrand}】不符`
            );
            violations.push(violation);
          }
        }
      }

      // 如果领用记录为空但有计费记录，且计费品牌与领用品牌都为空，也可能是问题
      if (billingBrands.length > 0 && dispensingBrands.length === 0) {
        // 领用品牌缺失但计费有品牌，这种情况需要人工核查
        const sampleRecord = billingInfo.records[0];
        const violation = this.createViolation(
          sampleRecord,
          billingBrands[0],
          '(未记录)',
          `计费品牌【${billingBrands[0]}】但领用记录无品牌信息，可能存在串换嫌疑`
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
    record: MaterialBillingRecord,
    billingBrand: string,
    dispensingBrand: string,
    reason: string
  ): RuleViolationRecord {
    return createViolationRecord({
      ruleId: this.config.ruleId,
      ruleName: this.config.ruleName,
      patientId: record.patientId,
      patientName: record.patientName,
      recordDate: record.billingDate.toISOString().split('T')[0],
      department: record.department,
      severity: ViolationSeverity.WARNING,
      detail: `患者${record.patientName ? `【${record.patientName}】` : ''}${record.patientId}，耗材【${record.materialName}】${record.specification ? `（${record.specification}）` : ''}：${reason}，存在"疑似串换项目"嫌疑。建议核查该患者的耗材计费与领用记录，核实是否存在串换计费行为。`,
      suggestion: `建议核查该患者的耗材计费与领用原始记录，核实耗材品牌是否与计费记录一致。若确存在串换，应追回相关费用并整改。同时检查耗材管理系统与计费系统的数据同步情况。`,
      metadata: {
        materialName: record.materialName,
        specification: record.specification,
        billingBrand,
        dispensingBrand,
        billingQuantity: record.billingQuantity,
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
      const key = `${v.patientId}-${v.recordDate}-${v.ruleId}-${JSON.stringify(v.metadata || {})}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  /**
   * 获取检测配置
   */
  getConfig(): MaterialSwapDetectorConfig {
    return { ...this.config };
  }

  /**
   * 更新检测配置
   */
  updateConfig(config: Partial<MaterialSwapDetectorConfig>): void {
    this.config = { ...this.config, ...config };
  }
}