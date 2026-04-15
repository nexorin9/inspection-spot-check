/**
 * 报告元数据
 */
export interface ReportMetaData {
  /** 医院名称 */
  hospitalName: string;
  /** 自查负责人 */
  inspectorName: string;
  /** 巡查日期 */
  inspectDate: string;
  /** 报告编号 */
  reportNo?: string;
  /** 报告版本 */
  version?: string;
  /** 数据来源描述 */
  dataSource?: string;
  /** 备注 */
  remarks?: string;
}

/**
 * 创建默认报告元数据
 */
export function createDefaultReportMetaData(): ReportMetaData {
  const now = new Date();
  return {
    hospitalName: '示例医院',
    inspectorName: '系统管理员',
    inspectDate: now.toISOString().split('T')[0],
    version: '1.0.0',
  };
}
