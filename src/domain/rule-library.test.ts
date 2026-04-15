import { describe, it, expect, beforeEach } from 'vitest';
import { RuleLibrary } from './rule-library';
import { ViolationSeverity } from './violation-severity';
import * as fs from 'fs';
import * as path from 'path';

describe('RuleLibrary', () => {
  const testConfigPath = path.join(__dirname, 'test-rules.json');

  beforeEach(() => {
    // 清理测试文件
    if (fs.existsSync(testConfigPath)) {
      fs.unlinkSync(testConfigPath);
    }
  });

  describe('load()', () => {
    it('should load default rules when config file does not exist', async () => {
      const library = new RuleLibrary('/non/existent/path.json');
      await library.load();

      const rules = library.listRules();
      expect(rules.length).toBe(5);
    });

    it('should load rules from config file when it exists', async () => {
      // 先创建一个配置文件
      const testRules = {
        version: '1.0.0',
        rules: [
          {
            id: 'test01',
            name: '测试规则',
            description: '这是一个测试规则',
            condition: {
              type: 'threshold',
              description: '测试条件',
              expression: 'test > 100',
            },
            severity: ViolationSeverity.WARNING,
            enabled: true,
          },
        ],
      };
      fs.writeFileSync(testConfigPath, JSON.stringify(testRules), 'utf-8');

      const library = new RuleLibrary(testConfigPath);
      await library.load();

      const rules = library.listRules();
      expect(rules.length).toBe(1);
      expect(rules[0].id).toBe('test01');
      expect(rules[0].name).toBe('测试规则');
    });
  });

  describe('getRule()', () => {
    it('should return rule by id', async () => {
      const library = new RuleLibrary();
      await library.load();

      const rule = library.getRule('b01');
      expect(rule).toBeDefined();
      expect(rule?.name).toBe('疑似挂床住院');
    });

    it('should return undefined for non-existent rule', async () => {
      const library = new RuleLibrary();
      await library.load();

      const rule = library.getRule('non-existent');
      expect(rule).toBeUndefined();
    });
  });

  describe('listRules()', () => {
    it('should return all rules', async () => {
      const library = new RuleLibrary();
      await library.load();

      const rules = library.listRules();
      expect(rules.length).toBe(5);
    });

    it('should include all rule properties', async () => {
      const library = new RuleLibrary();
      await library.load();

      const rule = library.listRules()[0];
      expect(rule.id).toBeDefined();
      expect(rule.name).toBeDefined();
      expect(rule.description).toBeDefined();
      expect(rule.condition).toBeDefined();
      expect(rule.severity).toBeDefined();
      expect(rule.enabled).toBeDefined();
    });
  });

  describe('setRuleEnabled()', () => {
    it('should enable/disable rule', async () => {
      const library = new RuleLibrary();
      await library.load();

      const result = library.setRuleEnabled('b01', false);
      expect(result).toBe(true);

      const rule = library.getRule('b01');
      expect(rule?.enabled).toBe(false);
    });

    it('should return false for non-existent rule', async () => {
      const library = new RuleLibrary();
      await library.load();

      const result = library.setRuleEnabled('non-existent', false);
      expect(result).toBe(false);
    });
  });

  describe('addRule()', () => {
    it('should add new rule', async () => {
      const library = new RuleLibrary();
      await library.load();

      const newRule = {
        id: 'new01',
        name: '新规则',
        description: '新增加的规则',
        condition: {
          type: 'threshold',
          description: '新条件',
          expression: 'value > 50',
        },
        severity: ViolationSeverity.INFO,
        enabled: true,
      };

      library.addRule(newRule);

      const rule = library.getRule('new01');
      expect(rule).toBeDefined();
      expect(rule?.name).toBe('新规则');
    });
  });

  describe('deleteRule()', () => {
    it('should delete existing rule', async () => {
      const library = new RuleLibrary();
      await library.load();

      const result = library.deleteRule('b01');
      expect(result).toBe(true);

      const rule = library.getRule('b01');
      expect(rule).toBeUndefined();
    });

    it('should return false for non-existent rule', async () => {
      const library = new RuleLibrary();
      await library.load();

      const result = library.deleteRule('non-existent');
      expect(result).toBe(false);
    });
  });

  describe('updateRule()', () => {
    it('should update existing rule', async () => {
      const library = new RuleLibrary();
      await library.load();

      const result = library.updateRule('b01', {
        name: '更新后的名称',
        description: '更新后的描述',
      });

      expect(result).toBe(true);

      const rule = library.getRule('b01');
      expect(rule?.name).toBe('更新后的名称');
      expect(rule?.description).toBe('更新后的描述');
    });

    it('should not allow updating rule id', async () => {
      const library = new RuleLibrary();
      await library.load();

      const originalId = library.getRule('b01')?.id;

      library.updateRule('b01', { id: 'changed-id' });

      expect(library.getRule('b01')?.id).toBe(originalId);
    });

    it('should return false for non-existent rule', async () => {
      const library = new RuleLibrary();
      await library.load();

      const result = library.updateRule('non-existent', { name: 'test' });
      expect(result).toBe(false);
    });
  });

  describe('getEnabledRules()', () => {
    it('should return only enabled rules', async () => {
      const library = new RuleLibrary();
      await library.load();

      // 禁用几条规则
      library.setRuleEnabled('b01', false);
      library.setRuleEnabled('b02', false);

      const enabledRules = library.getEnabledRules();
      expect(enabledRules.length).toBe(3);
      expect(enabledRules.every(r => r.enabled)).toBe(true);
    });
  });

  describe('save() and reload', () => {
    it('should persist rules to file and reload correctly', async () => {
      const library = new RuleLibrary(testConfigPath);
      await library.load();

      // 添加新规则
      library.addRule({
        id: 'persist01',
        name: '持久化规则',
        description: '测试持久化',
        condition: {
          type: 'threshold',
          description: '条件',
          expression: 'x > 10',
        },
        severity: ViolationSeverity.WARNING,
        enabled: true,
      });

      // 保存
      await library.save();

      // 重新创建实例并加载
      const library2 = new RuleLibrary(testConfigPath);
      await library2.load();

      const rule = library2.getRule('persist01');
      expect(rule).toBeDefined();
      expect(rule?.name).toBe('持久化规则');
    });
  });

  describe('built-in rules verification', () => {
    it('should have correct 5 built-in rules', async () => {
      const library = new RuleLibrary();
      await library.load();

      const rules = library.listRules();
      const ruleIds = rules.map(r => r.id);

      expect(ruleIds).toContain('b01');
      expect(ruleIds).toContain('b02');
      expect(ruleIds).toContain('b03');
      expect(ruleIds).toContain('b04');
      expect(ruleIds).toContain('b05');
    });

    it('should have correct severity levels for built-in rules', async () => {
      const library = new RuleLibrary();
      await library.load();

      const b01 = library.getRule('b01');
      const b02 = library.getRule('b02');
      const b03 = library.getRule('b03');

      expect(b01?.severity).toBe(ViolationSeverity.CRITICAL); // 挂床 - CRITICAL
      expect(b02?.severity).toBe(ViolationSeverity.WARNING);  // 分解住院 - WARNING
      expect(b03?.severity).toBe(ViolationSeverity.CRITICAL); // 药品虚记 - CRITICAL
    });

    it('should have correct condition types for built-in rules', async () => {
      const library = new RuleLibrary();
      await library.load();

      const b01 = library.getRule('b01');
      const b02 = library.getRule('b02');
      const b03 = library.getRule('b03');
      const b04 = library.getRule('b04');
      const b05 = library.getRule('b05');

      expect(b01?.condition.type).toBe('time_window');
      expect(b02?.condition.type).toBe('time_window');
      expect(b03?.condition.type).toBe('threshold');
      expect(b04?.condition.type).toBe('comparison');
      expect(b05?.condition.type).toBe('pattern');
    });

    it('all built-in rules should be enabled by default', async () => {
      const library = new RuleLibrary();
      await library.load();

      const rules = library.listRules();
      expect(rules.every(r => r.enabled)).toBe(true);
    });
  });
});
