import { ViolationSeverity } from './violation-severity';

/**
 * 违规记录详情
 */
export interface RuleViolationRecord {
  /** 记录唯一标识 */
  id: string;
  /** 关联规则ID */
  ruleId: string;
  /** 关联规则名称 */
  ruleName: string;
  /** 患者ID */
  patientId: string;
  /** 患者姓名（可选） */
  patientName?: string;
  /** 记录日期 */
  recordDate: string;
  /** 科室 */
  department: string;
  /** 严重级别 */
  severity: ViolationSeverity;
  /** 违规详细描述 */
  detail: string;
  /** 整改建议（可选） */
  suggestion?: string;
  /** 额外元数据（可选） */
  metadata?: Record<string, unknown>;
}

/**
 * 创建违规记录
 */
export function createViolationRecord(
  params: Omit<RuleViolationRecord, 'id'>
): RuleViolationRecord {
  return {
    id: `VR-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    ...params,
  };
}
