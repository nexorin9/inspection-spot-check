import { RuleViolationRecord } from './rule-violation-record';

/**
 * 检测结果摘要
 */
export interface DetectionSummary {
  /** 总违规数 */
  totalCount: number;
  /** 按严重级别统计 */
  bySeverity: {
    critical: number;
    warning: number;
    info: number;
  };
  /** 按规则类型统计 */
  byRuleType: Record<string, number>;
  /** 按科室统计 */
  byDepartment: Record<string, number>;
}

/**
 * 检测结果
 */
export interface DetectionResult {
  /** 规则ID */
  ruleId: string;
  /** 规则名称 */
  ruleName: string;
  /** 违规记录列表 */
  violations: RuleViolationRecord[];
  /** 检测摘要 */
  summary: DetectionSummary;
  /** 检测耗时（毫秒） */
  duration?: number;
  /** 检测时间 */
  timestamp: string;
}

/**
 * 合并多个检测结果
 */
export function mergeDetectionResults(results: DetectionResult[]): DetectionResult[] {
  // 按规则ID去重，保留最新的结果
  const map = new Map<string, DetectionResult>();
  for (const result of results) {
    const existing = map.get(result.ruleId);
    if (!existing || new Date(result.timestamp) > new Date(existing.timestamp)) {
      map.set(result.ruleId, result);
    }
  }
  return Array.from(map.values());
}
