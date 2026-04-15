/**
 * 违规严重级别枚举
 * CRITICAL: 严重违规，需立即整改
 * WARNING: 警告级别，需关注
 * INFO: 提示级别，仅供参考
 */
export enum ViolationSeverity {
  CRITICAL = 1,
  WARNING = 2,
  INFO = 3,
}

/**
 * 获取严重级别显示文本
 */
export function getSeverityLabel(severity: ViolationSeverity): string {
  switch (severity) {
    case ViolationSeverity.CRITICAL:
      return '严重';
    case ViolationSeverity.WARNING:
      return '警告';
    case ViolationSeverity.INFO:
      return '提示';
    default:
      return '未知';
  }
}

/**
 * 获取严重级别颜色（用于前端显示）
 */
export function getSeverityColor(severity: ViolationSeverity): string {
  switch (severity) {
    case ViolationSeverity.CRITICAL:
      return '#dc3545'; // 红色
    case ViolationSeverity.WARNING:
      return '#ffc107'; // 黄色
    case ViolationSeverity.INFO:
      return '#17a2b8'; // 蓝色
    default:
      return '#6c757d'; // 灰色
  }
}
