/**
 * GET /api/rules - 获取规则库列表
 */

import { Router, Request, Response } from 'express';
import { RuleLibrary } from '../../domain/rule-library';

export const rulesRouter = Router();

// 规则库单例
let ruleLibrary: RuleLibrary | null = null;

/**
 * 获取规则库实例
 */
function getRuleLibrary(): RuleLibrary {
  if (!ruleLibrary) {
    ruleLibrary = new RuleLibrary();
  }
  return ruleLibrary;
}

/**
 * 初始化规则库
 */
async function initRuleLibrary(): Promise<void> {
  const library = getRuleLibrary();
  await library.load();
}

/**
 * GET /api/rules
 * 返回规则库列表
 */
rulesRouter.get('/', async (_req: Request, res: Response) => {
  try {
    await initRuleLibrary();
    const library = getRuleLibrary();
    const rules = library.listRules();

    return res.json({
      success: true,
      data: {
        version: library.getVersion(),
        total: rules.length,
        rules: rules.map(rule => ({
          id: rule.id,
          name: rule.name,
          description: rule.description,
          severity: rule.severity,
          enabled: rule.enabled,
          version: rule.version,
        })),
      },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: `获取规则库失败: ${(error as Error).message}`,
    });
  }
});

/**
 * GET /api/rules/:id
 * 返回指定规则详情
 */
rulesRouter.get('/:id', async (req: Request, res: Response) => {
  try {
    await initRuleLibrary();
    const library = getRuleLibrary();
    const rule = library.getRule(req.params.id);

    if (!rule) {
      return res.status(404).json({
        success: false,
        error: `规则 ${req.params.id} 不存在`,
      });
    }

    return res.json({
      success: true,
      data: rule,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: `获取规则详情失败: ${(error as Error).message}`,
    });
  }
});

/**
 * GET /api/rules-enabled
 * 返回已启用的规则列表
 */
rulesRouter.get('/status/enabled', async (_req: Request, res: Response) => {
  try {
    await initRuleLibrary();
    const library = getRuleLibrary();
    const rules = library.getEnabledRules();

    return res.json({
      success: true,
      data: {
        total: rules.length,
        rules: rules.map(rule => ({
          id: rule.id,
          name: rule.name,
          severity: rule.severity,
        })),
      },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: `获取启用规则失败: ${(error as Error).message}`,
    });
  }
});
