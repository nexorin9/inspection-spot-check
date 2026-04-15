import { InspectionSummary } from '../detectors/coordinator';
import { ReportMetaData } from '../domain/report-metadata';

/**
 * 概览仪表盘数据模型
 */
export interface ReportOverviewData {
  /** 报告元数据 */
  meta: ReportMetaData;
  /** 总异常数 */
  totalViolations: number;
  /** 按严重级别统计 */
  bySeverity: {
    critical: number;
    warning: number;
    info: number;
  };
  /** 按规则类型统计（用于饼图） */
  byRuleType: Array<{
    ruleId: string;
    ruleName: string;
    count: number;
    percentage: number;
  }>;
  /** 按科室统计（用于柱状图） */
  byDepartment: Array<{
    department: string;
    count: number;
  }>;
  /** 按日期统计（用于折线图） */
  byDate: Array<{
    date: string;
    count: number;
    critical: number;
    warning: number;
    info: number;
  }>;
  /** 巡查耗时 */
  duration: number;
  /** 巡查时间 */
  timestamp: string;
}

/**
 * 从检测结果汇总创建概览数据
 */
export function createOverviewData(
  summary: InspectionSummary,
  meta: ReportMetaData,
  timestamp: string,
  duration: number
): ReportOverviewData {
  // 按规则类型排序（降序）
  const ruleTypeEntries = Object.entries(summary.byRuleType)
    .map(([ruleId, data]) => ({
      ruleId,
      ruleName: data.ruleName,
      count: data.count,
      percentage: data.percentage,
    }))
    .sort((a, b) => b.count - a.count);

  // 按科室排序（降序）
  const departmentEntries = Object.entries(summary.byDepartment)
    .map(([department, count]) => ({ department, count }))
    .sort((a, b) => b.count - a.count);

  return {
    meta,
    totalViolations: summary.totalViolations,
    bySeverity: { ...summary.bySeverity },
    byRuleType: ruleTypeEntries,
    byDepartment: departmentEntries,
    byDate: [], // 时间序列数据需要从违规记录中提取
    duration,
    timestamp,
  };
}
