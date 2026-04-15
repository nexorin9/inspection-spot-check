import * as fs from 'fs';
import * as path from 'path';
import { RuleViolationRecord } from '../domain/rule-violation-record';
import { ViolationSeverity } from '../domain/violation-severity';

/**
 * CSV 导出配置
 */
export interface CsvExporterOptions {
  /** 输出文件路径 */
  outputPath: string;
  /** 是否使用 UTF-8 BOM（用于 Excel 正确识别中文） */
  bom?: boolean;
  /** 每批次写入的行数（用于大文件流式写入） */
  batchSize?: number;
}

/**
 * CSV 导出器
 * 将检测结果导出为 CSV 格式（明细清单）
 */
export class CsvExporter {
  private options: Required<CsvExporterOptions>;
  private writeStream?: fs.WriteStream;
  private headerWritten = false;

  // 中文表头映射
  private static readonly HEADERS = [
    { field: 'index', label: '序号' },
    { field: 'ruleName', label: '异常类型' },
    { field: 'ruleId', label: '规则ID' },
    { field: 'severity', label: '严重级别' },
    { field: 'patientId', label: '患者ID' },
    { field: 'patientName', label: '患者姓名' },
    { field: 'department', label: '科室' },
    { field: 'recordDate', label: '日期' },
    { field: 'detail', label: '详细描述' },
    { field: 'suggestion', label: '建议整改措施' },
  ];

  constructor(options: CsvExporterOptions) {
    this.options = {
      outputPath: options.outputPath,
      bom: options.bom ?? true,
      batchSize: options.batchSize ?? 100,
    };
  }

  /**
   * 初始化写入流
   */
  private initStream(): void {
    const dir = path.dirname(this.options.outputPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    this.writeStream = fs.createWriteStream(this.options.outputPath, {
      encoding: 'utf-8',
      highWaterMark: this.options.batchSize * 100,
    });

    // 写入 UTF-8 BOM（用于 Excel 正确识别中文）
    if (this.options.bom) {
      this.writeStream.write('\ufeff');
    }

    this.headerWritten = false;
  }

  /**
   * 写入表头
   */
  private writeHeader(): void {
    if (!this.writeStream || this.headerWritten) return;

    const headers = CsvExporter.HEADERS.map(h => h.label);
    this.writeStream.write(headers.join(',') + '\n');
    this.headerWritten = true;
  }

  /**
   * 将违规记录转换为 CSV 行
   */
  private recordToRow(record: RuleViolationRecord, index: number): string {
    const row = [
      String(index),
      record.ruleName || record.ruleId,
      record.ruleId,
      ViolationSeverity[record.severity],
      record.patientId,
      record.patientName || '',
      record.department || '',
      record.recordDate,
      this.escapeCsvField(record.detail || ''),
      this.escapeCsvField(record.suggestion || this.generateSuggestion(record)),
    ];
    return row.join(',');
  }

  /**
   * 转义 CSV 字段
   * 处理包含逗号、引号、换行符的字段
   */
  private escapeCsvField(field: string): string {
    if (field.includes(',') || field.includes('"') || field.includes('\n') || field.includes('\r')) {
      return `"${field.replace(/"/g, '""')}"`;
    }
    return field;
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
   * 导出违规记录到 CSV 文件（流式写入，支持大文件）
   * @param violations 违规记录列表
   * @returns 导出的文件路径
   */
  async export(violations: RuleViolationRecord[]): Promise<string> {
    this.initStream();

    return new Promise((resolve, reject) => {
      if (!this.writeStream) {
        reject(new Error('Write stream not initialized'));
        return;
      }

      // 写入表头
      this.writeHeader();

      let index = 1;
      let pendingLines = 0;

      const writeNext = (): void => {
        if (index > violations.length) {
          // 写入完成，关闭流
          this.writeStream!.end(() => {
            resolve(this.options.outputPath);
          });
          return;
        }

        const record = violations[index - 1];
        const row = this.recordToRow(record, index);
        const canContinue = this.writeStream!.write(row + '\n');

        index++;
        pendingLines++;

        if (canContinue) {
          // 水位未满，继续写入
          writeNext();
        } else {
          // 水位已满，等待 drain 事件
          this.writeStream!.once('drain', () => {
            pendingLines = 0;
            writeNext();
          });
        }
      };

      writeNext();

      this.writeStream.on('error', (err) => {
        reject(err);
      });
    });
  }

  /**
   * 导出违规记录到 CSV 字符串（内存模式，适合小数据量）
   * @param violations 违规记录列表
   * @returns CSV 格式字符串
   */
  exportToString(violations: RuleViolationRecord[]): string {
    const lines: string[] = [];

    // 写入表头
    const headers = CsvExporter.HEADERS.map(h => h.label);
    lines.push(headers.join(','));

    // 写入数据行
    violations.forEach((record, index) => {
      lines.push(this.recordToRow(record, index + 1));
    });

    return lines.join('\n');
  }

  /**
   * 关闭写入流
   */
  close(): void {
    if (this.writeStream) {
      this.writeStream.end();
      this.writeStream = undefined;
      this.headerWritten = false;
    }
  }
}
