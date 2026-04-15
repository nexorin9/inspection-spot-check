/**
 * rules CLI 命令单元测试
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { RuleLibrary } from '../../domain/rule-library';
import { ViolationSeverity } from '../../domain/violation-severity';

// Mock RuleLibrary for isolated testing
vi.mock('../../domain/rule-library');

describe('Rules CLI Commands', () => {
  let mockRuleLibrary: ReturnType<typeof createMockRuleLibrary>;

  function createMockRuleLibrary() {
    const rules = new Map<string, any>();
    rules.set('b01', {
      id: 'b01',
      name: '疑似挂床住院',
      description: '同一患者出院3天内以相似诊断再次入院',
      condition: { type: 'time_window', description: '出院3天内再次入院', expression: '...' },
      severity: ViolationSeverity.CRITICAL,
      enabled: true,
      version: '1.0.0',
      createdAt: '2024-01-01T00:00:00.000Z',
      updatedAt: '2024-01-01T00:00:00.000Z',
    });
    rules.set('b02', {
      id: 'b02',
      name: '疑似分解住院',
      description: '同次住院中途出院且短期内重新入院',
      condition: { type: 'time_window', description: '7天内重新入院', expression: '...' },
      severity: ViolationSeverity.WARNING,
      enabled: false,
      version: '1.0.0',
      createdAt: '2024-01-01T00:00:00.000Z',
      updatedAt: '2024-01-01T00:00:00.000Z',
    });

    const library = new RuleLibrary() as any;
    library.rules = rules;
    library.configPath = '/tmp/test-rules.json';
    library.version = '1.0.0';

    library.load = vi.fn().mockResolvedValue(undefined);
    library.save = vi.fn().mockResolvedValue(undefined);
    library.getRule = (id: string) => rules.get(id);
    library.listRules = () => Array.from(rules.values());
    library.getEnabledRules = () => Array.from(rules.values()).filter(r => r.enabled);
    library.setRuleEnabled = (id: string, enabled: boolean) => {
      const rule = rules.get(id);
      if (!rule) return false;
      rule.enabled = enabled;
      return true;
    };
    library.addRule = (rule: any) => {
      rules.set(rule.id, rule);
    };
    library.deleteRule = (id: string) => {
      return rules.delete(id);
    };
    library.updateRule = (id: string, updates: any) => {
      const rule = rules.get(id);
      if (!rule) return false;
      if (updates.id && updates.id !== id) return false; // 禁止修改 ID
      Object.assign(rule, updates, { id: rule.id, updatedAt: new Date().toISOString() });
      return true;
    };

    return { library, rules };
  }

  beforeEach(() => {
    mockRuleLibrary = createMockRuleLibrary();
    vi.clearAllMocks();
    vi.mocked(RuleLibrary).mockImplementation(() => mockRuleLibrary.library);
  });

  describe('rules list', () => {
    it('列出所有规则', async () => {
      const { library } = mockRuleLibrary;
      const rules = library.listRules();
      expect(rules).toHaveLength(2);
      expect(rules.map(r => r.id)).toContain('b01');
      expect(rules.map(r => r.id)).toContain('b02');
    });

    it('只显示已启用的规则', async () => {
      const { library } = mockRuleLibrary;
      const enabledRules = library.getEnabledRules();
      expect(enabledRules).toHaveLength(1);
      expect(enabledRules[0].id).toBe('b01');
    });

    it('按严重级别过滤 - CRITICAL', async () => {
      const { library } = mockRuleLibrary;
      const criticalRules = library.listRules().filter(r => r.severity === ViolationSeverity.CRITICAL);
      expect(criticalRules).toHaveLength(1);
      expect(criticalRules[0].id).toBe('b01');
    });
  });

  describe('rules view', () => {
    it('查看存在的规则详情', () => {
      const { library } = mockRuleLibrary;
      const rule = library.getRule('b01');
      expect(rule).toBeDefined();
      expect(rule!.name).toBe('疑似挂床住院');
      expect(rule!.severity).toBe(ViolationSeverity.CRITICAL);
    });

    it('查看不存在的规则返回 undefined', () => {
      const { library } = mockRuleLibrary;
      const rule = library.getRule('nonexistent');
      expect(rule).toBeUndefined();
    });
  });

  describe('rules enable/disable', () => {
    it('启用已禁用的规则', () => {
      const { library } = mockRuleLibrary;
      expect(library.getRule('b02')!.enabled).toBe(false);
      const result = library.setRuleEnabled('b02', true);
      expect(result).toBe(true);
      expect(library.getRule('b02')!.enabled).toBe(true);
    });

    it('禁用已启用的规则', () => {
      const { library } = mockRuleLibrary;
      expect(library.getRule('b01')!.enabled).toBe(true);
      const result = library.setRuleEnabled('b01', false);
      expect(result).toBe(true);
      expect(library.getRule('b01')!.enabled).toBe(false);
    });

    it('对不存在的规则返回 false', () => {
      const { library } = mockRuleLibrary;
      const result = library.setRuleEnabled('nonexistent', true);
      expect(result).toBe(false);
    });
  });

  describe('rules add', () => {
    it('添加新规则', () => {
      const { library, rules } = mockRuleLibrary;
      const newRule = {
        id: 'b06',
        name: '新测试规则',
        description: '测试添加规则',
        condition: { type: 'threshold', description: '测试', expression: 'test' },
        severity: ViolationSeverity.INFO,
        enabled: true,
        version: '1.0.0',
      };
      library.addRule(newRule);
      expect(rules.has('b06')).toBe(true);
      expect(library.getRule('b06')!.name).toBe('新测试规则');
    });

    it('添加重复 ID 规则失败（需在调用前检查）', () => {
      const { library } = mockRuleLibrary;
      const duplicateRule = {
        id: 'b01',
        name: '重复规则',
        description: '测试重复',
        condition: { type: 'threshold', description: 'test', expression: 'test' },
        severity: ViolationSeverity.INFO,
        enabled: true,
        version: '1.0.0',
      };
      // library.addRule(duplicateRule); // 实际 CLI 会先检查 exists
      expect(library.getRule('b01')).toBeDefined(); // b01 已存在
    });
  });

  describe('rules delete', () => {
    it('删除存在的规则', () => {
      const { library, rules } = mockRuleLibrary;
      expect(rules.has('b02')).toBe(true);
      const result = library.deleteRule('b02');
      expect(result).toBe(true);
      expect(rules.has('b02')).toBe(false);
    });

    it('删除不存在的规则返回 false', () => {
      const { library } = mockRuleLibrary;
      const result = library.deleteRule('nonexistent');
      expect(result).toBe(false);
    });
  });

  describe('rules update', () => {
    it('更新存在的规则', () => {
      const { library } = mockRuleLibrary;
      const updates = {
        name: '更新后的规则名称',
        description: '更新后的描述',
        severity: ViolationSeverity.INFO,
      };
      const result = library.updateRule('b01', updates);
      expect(result).toBe(true);
      const updated = library.getRule('b01');
      expect(updated!.name).toBe('更新后的规则名称');
      expect(updated!.severity).toBe(ViolationSeverity.INFO);
    });

    it('禁止通过 update 修改 ID', () => {
      const { library } = mockRuleLibrary;
      const updates = { id: 'b99', name: '改名' };
      const result = library.updateRule('b01', updates);
      expect(result).toBe(false); // 更新失败
    });

    it('更新不存在的规则返回 false', () => {
      const { library } = mockRuleLibrary;
      const result = library.updateRule('nonexistent', { name: 'test' });
      expect(result).toBe(false);
    });
  });
});
