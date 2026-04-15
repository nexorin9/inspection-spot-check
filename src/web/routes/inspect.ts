/**
 * POST /api/inspect - 触发新一轮检测
 */

import { Router, Request, Response } from 'express';
import { z } from 'zod';
import * as path from 'path';
import * as fs from 'fs';
import { DataLoaderService } from '../../data/data-loader-service';
import { RuleLibrary } from '../../domain/rule-library';
import { DetectionCoordinator, InspectionTask } from '../../detectors/coordinator';
import { ViolationSeverity } from '../../domain/violation-severity';
import { setLatestInspectionResult } from '../store';

export const inspectRouter = Router();

// 请求体验证 schema
const inspectRequestSchema = z.object({
  dataPath: z.string().min(1, '数据路径不能为空'),
  rulesConfig: z.string().optional(),
  minLevel: z.enum(['CRITICAL', 'WARNING', 'INFO']).optional(),
  parallel: z.boolean().optional().default(true),
  hospitalName: z.string().optional(),
  inspectorName: z.string().optional(),
  reportNo: z.string().optional(),
});

/**
 * 解析严重级别字符串
 */
function parseSeverity(level?: string): ViolationSeverity | undefined {
  if (!level) return undefined;
  switch (level.toUpperCase()) {
    case 'CRITICAL':
    case 'C':
    case '1':
      return ViolationSeverity.CRITICAL;
    case 'WARNING':
    case 'W':
    case '2':
      return ViolationSeverity.WARNING;
    case 'INFO':
    case 'I':
    case '3':
      return ViolationSeverity.INFO;
    default:
      return undefined;
  }
}

/**
 * POST /api/inspect
 * 触发新一轮检测
 */
inspectRouter.post('/', async (req: Request, res: Response) => {
  try {
    // 验证请求参数
    const validationResult = inspectRequestSchema.safeParse(req.body);
    if (!validationResult.success) {
      return res.status(400).json({
        success: false,
        error: '请求参数验证失败',
        details: validationResult.error.errors,
      });
    }

    const options = validationResult.data;

    console.log(`[${new Date().toISOString()}] POST /api/inspect - 开始检测`);
    console.log(`  数据路径: ${options.dataPath}`);

    // 解析数据路径
    const dataPath = path.isAbsolute(options.dataPath)
      ? options.dataPath
      : path.resolve(process.cwd(), options.dataPath);

    // 检查数据路径是否存在
    if (!fs.existsSync(dataPath)) {
      return res.status(400).json({
        success: false,
        error: `数据路径不存在: ${options.dataPath}`,
      });
    }

    // 加载规则库
    const rulesConfigPath = options.rulesConfig
      ? (path.isAbsolute(options.rulesConfig)
          ? options.rulesConfig
          : path.resolve(process.cwd(), options.rulesConfig))
      : path.resolve(process.cwd(), 'config', 'rules', 'rules.json');

    const ruleLibrary = new RuleLibrary(rulesConfigPath);
    await ruleLibrary.load();
    const rules = ruleLibrary.listRules();
    console.log(`  已加载 ${rules.length} 条规则`);

    // 加载数据
    const dataLoader = new DataLoaderService();
    let loadedData;

    const stat = fs.statSync(dataPath);
    if (stat.isDirectory()) {
      loadedData = await dataLoader.loadDirectory(dataPath);
      console.log(`  已加载 ${loadedData.length} 个数据文件`);
    } else {
      loadedData = [await dataLoader.load(dataPath)];
      console.log(`  已加载 1 个数据文件`);
    }

    // 打印数据概览
    for (const data of loadedData) {
      console.log(`    - ${path.basename(data.filePath)}: ${data.rowCount} 条记录`);
    }

    // 准备检测任务
    const tasks: InspectionTask[] = [];
    for (const data of loadedData) {
      const fileName = path.basename(data.filePath).toLowerCase();
      let dataType: InspectionTask['dataType'] = 'hospitalization';

      if (fileName.includes('drug') || fileName.includes('药品')) {
        dataType = 'drug_billing';
      } else if (fileName.includes('material') || fileName.includes('耗材')) {
        dataType = 'material';
      } else if (fileName.includes('order') || fileName.includes('医嘱')) {
        dataType = 'medical_order';
      } else if (fileName.includes('diagnos') || fileName.includes('诊断')) {
        dataType = 'diagnosis';
      }

      tasks.push({
        dataType,
        records: data.records,
        mappedRecords: data.mappedRecords,
      });
    }

    // 执行检测
    const minSeverity = parseSeverity(options.minLevel);
    const coordinatorConfig = {
      parallel: options.parallel ?? true,
      enableAllRules: true,
      minSeverity,
    };

    const coordinator = new DetectionCoordinator(coordinatorConfig, ruleLibrary);
    const result = await coordinator.inspect(tasks);

    console.log(`  检测完成，发现 ${result.allViolations.length} 条异常记录`);
    console.log(`  总耗时: ${result.totalDuration}ms`);

    // 存储结果
    setLatestInspectionResult(result);

    // 返回结果摘要
    return res.json({
      success: true,
      data: {
        id: result.id,
        timestamp: result.timestamp,
        totalViolations: result.summary.totalViolations,
        bySeverity: result.summary.bySeverity,
        byRuleType: Object.entries(result.summary.byRuleType).map(([ruleId, data]) => ({
          ruleId,
          ruleName: data.ruleName,
          count: data.count,
          percentage: data.percentage,
        })),
        byDepartment: Object.entries(result.summary.byDepartment).map(([department, count]) => ({
          department,
          count,
        })),
        duration: result.totalDuration,
        message: `检测完成，发现 ${result.summary.totalViolations} 条异常记录`,
      },
    });
  } catch (error) {
    console.error(`[${new Date().toISOString()}] POST /api/inspect - 检测失败:`, error);
    return res.status(500).json({
      success: false,
      error: `检测执行失败: ${(error as Error).message}`,
    });
  }
});

/**
 * POST /api/inspect/dry-run
 * 干运行 - 仅验证数据文件，不执行实际检测
 */
inspectRouter.post('/dry-run', async (req: Request, res: Response) => {
  try {
    const { dataPath } = req.body;

    if (!dataPath) {
      return res.status(400).json({
        success: false,
        error: 'dataPath 参数不能为空',
      });
    }

    const filePath = path.isAbsolute(dataPath)
      ? dataPath
      : path.resolve(process.cwd(), dataPath);

    if (!fs.existsSync(filePath)) {
      return res.status(400).json({
        success: false,
        error: `数据路径不存在: ${dataPath}`,
      });
    }

    const dataLoader = new DataLoaderService();
    const format = dataLoader.detectFormat(filePath);
    const fileInfo = dataLoader.getFileInfo(filePath);

    // 加载数据预览
    const loadedData = await dataLoader.load(filePath, { autoMap: false });

    return res.json({
      success: true,
      data: {
        filePath,
        format,
        fileInfo,
        preview: {
          rowCount: loadedData.rowCount,
          columns: loadedData.records.length > 0 ? Object.keys(loadedData.records[0]) : [],
          firstRow: loadedData.records[0] || null,
        },
      },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: `数据预览失败: ${(error as Error).message}`,
    });
  }
});
