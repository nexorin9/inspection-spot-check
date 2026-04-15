/**
 * JSON 导出器
 * 将检测结果导出为结构化 JSON 格式
 */

import * as fs from 'fs';
import * as path from 'path';
import { RuleViolationRecord } from '../domain/rule-violation-record';
import { ViolationSeverity } from '../domain/violation-severity';

/**
 * JSON 导出配置
 */
export interface JsonExporterOptions {
  /** 输出文件路径 */
  outputPath: string;
  /** 是否格式化输出（pretty print） */
  pretty?: boolean;
  /** 缩进空格数（pretty 为 true 时有效） */
  indent?: number;
}

/**
 * JSON 导出元数据
 */
export interface JsonExportMetadata {
  /** 报告ID */
  reportId: string;
  /** 生成时间 */
  generatedAt: string;
  /** 医院名称 */
  hospitalName: string;
  /** 自查负责人 */
  inspectorName: string;
  /** 报告编号 */
  reportNo: string;
  /** 版本 */
  version: string;
}

/**
 * JSON 导出摘要
 */
export interface JsonExportSummary {
  /** 总违规数 */
  totalCount: number;
  /** 按严重级别统计 */
  bySeverity: {
    critical: number;
    warning: number;
    info: number;
  };
  /** 按规则类型统计 */
  byRuleType: {
    ruleId: string;
    ruleName: string;
    count: number;
    percentage: number;
  }[];
  /** 按科室统计 */
  byDepartment: Record<string, number>;
}

/**
 * JSON 导出格式
 */
export interface JsonExportResult {
  /** 元数据 */
  metadata: JsonExportMetadata;
  /** 摘要统计 */
  summary: JsonExportSummary;
  /** 违规记录列表 */
  violations: {
    index: number;
    ruleId: string;
    ruleName: string;
    severity: string;
    patientId: string;
    patientName?: string;
    department: string;
    recordDate: string;
    detail: string;
    suggestion: string;
    metadata?: Record<string, unknown>;
  }[];
}

/**
 * JSON 导出器
 * 将检测结果导出为结构化 JSON 格式，便于其他系统对接
 */
export class JsonExporter {
  private options: Required<JsonExporterOptions>;

  constructor(options: JsonExporterOptions) {
    this.options = {
      outputPath: options.outputPath,
      pretty: options.pretty ?? true,
      indent: options.indent ?? 2,
    };
  }

  /**
   * 生成整改建议
   */
  private generateSuggestion(record: RuleViolationRecord): string {
    const sevText = record.severity === ViolationSeverity.CRITICAL ? '严重' : '警告';
    switch (record.ruleId) {
      case 'b01': // 挂床
        return `此为${sevText}异常，建议立即核查患者住院真实性，完善护理记录和查房制度`;
      case 'b02': // 分解住院
        return `此为${sevText}异常，建议核查科室均次费用指标，加强住院计费审核`;
      case 'b03': // 药品虚记
        return `此为${sevText}异常，建议核查药房发药记录与计费记录，确保账物相符`;
      case 'b04': // 串换项目
        return `此为${sevText}异常，建议核查耗材采购和使用记录，规范耗材管理`;
      case 'b05': // 超限用药
        return `此为${sevText}异常，建议核查医嘱与医保药品限制条件，加强合理用药审核`;
      default:
        return `此为${sevText}异常，建议进一步核查并采取相应整改措施`;
    }
  }

  /**
   * 构建 JSON 导出结构
   */
  private buildExportStructure(
    violations: RuleViolationRecord[],
    metadata?: Partial<JsonExportMetadata>
  ): JsonExportResult {
    // 统计各严重级别数量
    const bySeverity = {
      critical: 0,
      warning: 0,
      info: 0,
    };

    // 按规则类型统计
    const ruleTypeMap = new Map<string, { count: number; ruleName: string }>();
    // 按科室统计
    const departmentMap = new Map<string, number>();

    for (const v of violations) {
      // 统计严重级别
      switch (v.severity) {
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

      // 统计规则类型
      const existing = ruleTypeMap.get(v.ruleId);
      if (existing) {
        existing.count++;
      } else {
        ruleTypeMap.set(v.ruleId, { count: 1, ruleName: v.ruleName || v.ruleId });
      }

      // 统计科室
      if (v.department) {
        const count = departmentMap.get(v.department) || 0;
        departmentMap.set(v.department, count + 1);
      }
    }

    const totalCount = violations.length;

    // 构建按规则类型统计数组
    const byRuleType = Array.from(ruleTypeMap.entries()).map(([ruleId, stats]) => ({
      ruleId,
      ruleName: stats.ruleName,
      count: stats.count,
      percentage: totalCount > 0 ? Math.round((stats.count / totalCount) * 10000) / 100 : 0,
    }));

    // 构建按科室统计对象
    const byDepartment: Record<string, number> = {};
    for (const [dept, count] of departmentMap.entries()) {
      byDepartment[dept] = count;
    }

    // 构建违规记录数组
    const violationsOutput = violations.map((v, index) => ({
      index: index + 1,
      ruleId: v.ruleId,
      ruleName: v.ruleName || v.ruleId,
      severity: ViolationSeverity[v.severity],
      patientId: v.patientId,
      patientName: v.patientName,
      department: v.department || '',
      recordDate: v.recordDate,
      detail: v.detail,
      suggestion: v.suggestion || this.generateSuggestion(v),
      metadata: v.metadata,
    }));

    return {
      metadata: {
        reportId: metadata?.reportId || `RPT-${Date.now()}`,
        generatedAt: metadata?.generatedAt || new Date().toISOString(),
        hospitalName: metadata?.hospitalName || '示例医院',
        inspectorName: metadata?.inspectorName || '系统管理员',
        reportNo: metadata?.reportNo || '',
        version: metadata?.version || '1.0.0',
      },
      summary: {
        totalCount,
        bySeverity,
        byRuleType,
        byDepartment,
      },
      violations: violationsOutput,
    };
  }

  /**
   * 导出违规记录到 JSON 文件
   * @param violations 违规记录列表
   * @param metadata 可选的元数据
   * @returns 导出的文件路径
   */
  async export(
    violations: RuleViolationRecord[],
    metadata?: Partial<JsonExportMetadata>
  ): Promise<string> {
    const dir = path.dirname(this.options.outputPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const exportData = this.buildExportStructure(violations, metadata);
    const jsonString = this.options.pretty
      ? JSON.stringify(exportData, null, this.options.indent)
      : JSON.stringify(exportData);

    return new Promise((resolve, reject) => {
      fs.writeFile(this.options.outputPath, jsonString, 'utf-8', (err) => {
        if (err) {
          reject(err);
        } else {
          resolve(this.options.outputPath);
        }
      });
    });
  }

  /**
   * 导出违规记录到 JSON 字符串
   * @param violations 违规记录列表
   * @param metadata 可选的元数据
   * @returns JSON 格式字符串
   */
  exportToString(
    violations: RuleViolationRecord[],
    metadata?: Partial<JsonExportMetadata>
  ): string {
    const exportData = this.buildExportStructure(violations, metadata);
    return this.options.pretty
      ? JSON.stringify(exportData, null, this.options.indent)
      : JSON.stringify(exportData);
  }
}