/**
 * GET /api/results - 获取最新巡查结果
 */

import { Router, Request, Response } from 'express';
import { getLatestInspectionResult } from '../store';
import { ViolationSeverity } from '../../domain/violation-severity';

export const resultsRouter = Router();

/**
 * GET /api/results
 * 返回最新一次巡查结果
 */
resultsRouter.get('/', (_req: Request, res: Response) => {
  const result = getLatestInspectionResult();

  if (!result) {
    return res.status(404).json({
      success: false,
      error: '暂无巡查结果，请先调用 POST /api/inspect 触发检测',
    });
  }

  return res.json({
    success: true,
    data: result,
  });
});

/**
 * GET /api/results/summary
 * 返回巡查结果摘要
 */
resultsRouter.get('/summary', (_req: Request, res: Response) => {
  const result = getLatestInspectionResult();

  if (!result) {
    return res.status(404).json({
      success: false,
      error: '暂无巡查结果',
    });
  }

  return res.json({
    success: true,
    data: {
      id: result.id,
      timestamp: result.timestamp,
      totalViolations: result.summary.totalViolations,
      bySeverity: result.summary.bySeverity,
      byRuleType: Object.entries(result.summary.byRuleType).map(([ruleId, data]) => ({
        ruleId,
        ...data,
      })),
      byDepartment: Object.entries(result.summary.byDepartment).map(([department, count]) => ({
        department,
        count,
      })),
      duration: result.totalDuration,
    },
  });
});

/**
 * GET /api/results/violations
 * 返回违规记录列表（支持分页）
 */
resultsRouter.get('/violations', (req: Request, res: Response) => {
  const result = getLatestInspectionResult();

  if (!result) {
    return res.status(404).json({
      success: false,
      error: '暂无巡查结果',
    });
  }

  const page = parseInt(req.query.page as string) || 1;
  const pageSize = parseInt(req.query.pageSize as string) || 50;
  const minSeverity = req.query.minLevel as string;

  let violations = result.allViolations;

  // 按严重级别过滤
  if (minSeverity) {
    const severityOrder: Record<string, number> = {
      CRITICAL: 1,
      WARNING: 2,
      INFO: 3,
    };
    const minOrder = severityOrder[minSeverity.toUpperCase()];
    if (minOrder) {
      violations = violations.filter(v => {
        const severityStr = ViolationSeverity[v.severity] as string;
        const vOrder = severityOrder[severityStr] || 99;
        return vOrder <= minOrder;
      });
    }
  }

  // 按严重级别排序（CRITICAL 优先）
  const severityOrder: Record<string, number> = {
    CRITICAL: 1,
    WARNING: 2,
    INFO: 3,
  };
  violations = [...violations].sort((a, b) => {
    const aOrder = severityOrder[ViolationSeverity[a.severity] as string] || 99;
    const bOrder = severityOrder[ViolationSeverity[b.severity] as string] || 99;
    if (aOrder !== bOrder) return aOrder - bOrder;
    return new Date(b.recordDate).getTime() - new Date(a.recordDate).getTime();
  });

  const total = violations.length;
  const startIndex = (page - 1) * pageSize;
  const endIndex = startIndex + pageSize;
  const paginatedViolations = violations.slice(startIndex, endIndex);

  return res.json({
    success: true,
    data: {
      items: paginatedViolations,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
    },
  });
});
