import * as fs from 'fs';
import * as path from 'path';
import { RuleModel } from './rule-model';
import { ViolationSeverity } from './violation-severity';

/**
 * 规则库配置管理类
 * 支持规则加载、保存、查询、启用/禁用
 */
export class RuleLibrary {
  private rules: Map<string, RuleModel> = new Map();
  private configPath: string;
  private version: string = '1.0.0';

  constructor(configPath?: string) {
    this.configPath = configPath || path.join(process.cwd(), 'config', 'rules', 'rules.json');
  }

  /**
   * 加载规则库（从文件或使用内置规则）
   */
  async load(): Promise<void> {
    try {
      if (fs.existsSync(this.configPath)) {
        const content = fs.readFileSync(this.configPath, 'utf-8');
        const data = JSON.parse(content);
        this.version = data.version || '1.0.0';
        const rulesArray: RuleModel[] = data.rules || [];
        this.rules.clear();
        for (const rule of rulesArray) {
          this.rules.set(rule.id, rule);
        }
        console.log(`[RuleLibrary] 已从文件加载 ${this.rules.size} 条规则`);
      } else {
        // 使用内置默认规则
        await this.loadDefaultRules();
        console.log(`[RuleLibrary] 已加载内置默认规则 ${this.rules.size} 条`);
      }
    } catch (error) {
      console.warn(`[RuleLibrary] 加载规则库失败，使用内置规则:`, error);
      await this.loadDefaultRules();
    }
  }

  /**
   * 保存规则库到文件
   */
  async save(): Promise<void> {
    try {
      const dir = path.dirname(this.configPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      const data = {
        version: this.version,
        updatedAt: new Date().toISOString(),
        rules: Array.from(this.rules.values()),
      };

      fs.writeFileSync(this.configPath, JSON.stringify(data, null, 2), 'utf-8');
      console.log(`[RuleLibrary] 已保存 ${this.rules.size} 条规则到 ${this.configPath}`);
    } catch (error) {
      console.error(`[RuleLibrary] 保存规则库失败:`, error);
      throw error;
    }
  }

  /**
   * 获取指定规则
   */
  getRule(id: string): RuleModel | undefined {
    return this.rules.get(id);
  }

  /**
   * 列出所有规则
   */
  listRules(): RuleModel[] {
    return Array.from(this.rules.values());
  }

  /**
   * 设置规则启用状态
   */
  setRuleEnabled(id: string, enabled: boolean): boolean {
    const rule = this.rules.get(id);
    if (!rule) {
      return false;
    }
    rule.enabled = enabled;
    rule.updatedAt = new Date().toISOString();
    return true;
  }

  /**
   * 添加规则
   */
  addRule(rule: RuleModel): void {
    rule.createdAt = rule.createdAt || new Date().toISOString();
    rule.updatedAt = new Date().toISOString();
    this.rules.set(rule.id, rule);
  }

  /**
   * 删除规则
   */
  deleteRule(id: string): boolean {
    return this.rules.delete(id);
  }

  /**
   * 更新规则
   */
  updateRule(id: string, updates: Partial<RuleModel>): boolean {
    const rule = this.rules.get(id);
    if (!rule) {
      return false;
    }
    const updatedRule = {
      ...rule,
      ...updates,
      id: rule.id, // 禁止修改 ID
      updatedAt: new Date().toISOString(),
    };
    this.rules.set(id, updatedRule);
    return true;
  }

  /**
   * 获取已启用的规则
   */
  getEnabledRules(): RuleModel[] {
    return Array.from(this.rules.values()).filter(rule => rule.enabled);
  }

  /**
   * 获取规则库版本
   */
  getVersion(): string {
    return this.version;
  }

  /**
   * 加载内置默认规则
   */
  private async loadDefaultRules(): Promise<void> {
    const defaultRules: RuleModel[] = [
      {
        id: 'b01',
        name: '疑似挂床住院',
        description: '同一患者出院3天内以相似诊断再次入院，疑似挂床住院',
        condition: {
          type: 'time_window',
          description: '同一患者出院3天内以相似诊断再次入院',
          expression: 'discharge_date + 3days >= next_admission_date && ICD_main_class similarity',
          params: {
            days: 3,
            similarityThreshold: 0.8,
          },
        },
        severity: ViolationSeverity.CRITICAL,
        enabled: true,
        version: '1.0.0',
      },
      {
        id: 'b02',
        name: '疑似分解住院',
        description: '同次住院中途出院且短期内重新入院，疑似分解计费',
        condition: {
          type: 'time_window',
          description: '同次住院中途出院且7天内重新入院',
          expression: 'interim_discharge && readmission_within_7days',
          params: {
            days: 7,
            costThreshold: 1.5, // 科室均次费用的1.5倍
          },
        },
        severity: ViolationSeverity.WARNING,
        enabled: true,
        version: '1.0.0',
      },
      {
        id: 'b03',
        name: '疑似药品虚记',
        description: '计费数量大于实际发药数量×容差系数，疑似药品虚记',
        condition: {
          type: 'threshold',
          description: '计费数量 > 实际发药数量 × 容差系数',
          expression: 'billing_quantity > dispensing_quantity × tolerance_factor',
          params: {
            toleranceFactor: 1.05, // 允许5%合理损耗
          },
        },
        severity: ViolationSeverity.CRITICAL,
        enabled: true,
        version: '1.0.0',
      },
      {
        id: 'b04',
        name: '疑似串换项目',
        description: '耗材计费品牌与领用品牌不符，疑似串换项目',
        condition: {
          type: 'comparison',
          description: '耗材计费品牌与实际领用品牌不匹配',
          expression: 'billing_brand != dispensing_brand',
          params: {
            fuzzyMatch: true,
          },
        },
        severity: ViolationSeverity.WARNING,
        enabled: true,
        version: '1.0.0',
      },
      {
        id: 'b05',
        name: '疑似超限用药',
        description: '药品使用超出医保限制适应症或剂量，疑似超限用药',
        condition: {
          type: 'pattern',
          description: '药品使用超出医保限制适应症或剂量限制',
          expression: 'drug_usage violates drug_limit_rules',
          params: {
            checkIndication: true,
            checkDosage: true,
          },
        },
        severity: ViolationSeverity.WARNING,
        enabled: true,
        version: '1.0.0',
      },
    ];

    this.rules.clear();
    for (const rule of defaultRules) {
      this.rules.set(rule.id, rule);
    }
  }
}

/**
 * 创建规则库实例（便捷函数）
 */
export function createRuleLibrary(configPath?: string): RuleLibrary {
  return new RuleLibrary(configPath);
}
