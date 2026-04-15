import { ViolationSeverity } from './violation-severity';

/**
 * 规则条件配置
 */
export interface RuleCondition {
  /** 条件类型：time_window, threshold, comparison, pattern */
  type: 'time_window' | 'threshold' | 'comparison' | 'pattern';
  /** 条件描述（人类可读） */
  description: string;
  /** 条件表达式（程序化） */
  expression: string;
  /** 条件参数 */
  params?: Record<string, unknown>;
}

/**
 * 规则模型定义
 */
export interface RuleModel {
  /** 规则唯一标识 */
  id: string;
  /** 规则名称 */
  name: string;
  /** 规则描述 */
  description: string;
  /** 检测条件 */
  condition: RuleCondition;
  /** 阈值（可选） */
  threshold?: number;
  /** 严重级别 */
  severity: ViolationSeverity;
  /** 是否启用 */
  enabled: boolean;
  /** 规则版本 */
  version?: string;
  /** 创建时间 */
  createdAt?: string;
  /** 更新时间 */
  updatedAt?: string;
}

/**
 * 创建规则模型
 */
export function createRuleModel(
  params: Omit<RuleModel, 'id' | 'createdAt' | 'updatedAt'>
): RuleModel {
  const now = new Date().toISOString();
  return {
    id: `RULE-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    createdAt: now,
    updatedAt: now,
    ...params,
  };
}
