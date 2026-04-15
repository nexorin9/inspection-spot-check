# 飞检异常信号主动巡查台账

以历年医保飞检案例中提炼的异常模式为规则模板，在医院日常运营数据中主动巡查同类信号，输出「自查清单 + 整改建议」，让医院在真飞检前先动手。

## 核心功能

- **多格式数据加载器**：支持 CSV、Excel、JSON 格式的住院记录、医嘱、药品耗材出库、床位记录等关键表
- **飞检规则库管理**：内置 5 种检测规则，支持规则版本切换与持久化
- **5 种检测引擎**：
  - 挂床检测：同一患者出院 3 天内以相似诊断再次入院
  - 分解住院检测：同次住院中途出院且短期内重新入院
  - 药品虚记检测：计费数量 > 实际发药数量 × 容差系数
  - 串换项目检测：耗材计费品牌与领用品牌不符
  - 超限用药检测：药品使用超出医保限制适应症或剂量
- **HTML 可视化报告**：概览仪表盘 + 明细表格，支持搜索、排序、分页
- **CLI 交互工具**： inspect / rules / export / serve 等子命令
- **Web API**：Express + REST API，支持结果查询与触发检测

## 技术栈

- Node.js / TypeScript
- TypeScript + tsx（运行时编译）
- Vitest（单元测试）
- Commander（CLI）
- Inquirer（交互式问答）
- Express（Web 服务）
- ECharts（可视化图表）
- csv-parse / xlsx（数据解析）

## 安装

```bash
npm install
npm run build
```

## 使用方法

### CLI 巡查

```bash
# 加载数据并执行检测
./bin/inspect.js inspect --data-path ./data/sample

# 交互式模式
./bin/inspect.js inspect --interactive

# 查看规则库
./bin/inspect.js rules list

# 导出结果
./bin/inspect.js export --format csv --output ./output
```

### Web 服务

```bash
# 启动 Web 服务
./bin/inspect.js serve --port 3000
```

## 项目结构

```
inspection-spot-check/
├── bin/                    # CLI 入口脚本
├── config/
│   └── rules/             # 规则库配置
├── data/
│   └── sample/            # 示例数据
├── src/
│   ├── cli/               # CLI 模块
│   ├── data/              # 数据加载器
│   ├── detectors/         # 5 种检测引擎
│   ├── domain/            # 领域模型
│   ├── output/            # 报告生成器
│   └── web/               # Web 服务
├── .gitignore
├── .env.example
├── package.json
├── tsconfig.json
└── README.md
```

## 规则说明

| 规则ID | 名称 | 严重级别 | 检测条件 |
|--------|------|----------|----------|
| b01 | 疑似挂床住院 | CRITICAL | 同一患者出院 3 天内以相似诊断再次入院 |
| b02 | 疑似分解住院 | WARNING | 同次住院中途出院且短期内重新入院 |
| b03 | 疑似药品虚记 | CRITICAL | 计费数量 > 实际发药数量 × 容差系数 |
| b04 | 疑似串换项目 | WARNING | 耗材计费品牌与领用品牌不符 |
| b05 | 疑似超限用药 | WARNING | 药品使用超出医保限制适应症或剂量 |

## 输出文件

- **HTML 报告**：可交互的概览仪表盘 + 明细表格
- **CSV 清单**：明细数据导出，支持 Excel 直接打开
- **JSON 数据**：结构化输出，便于其他系统对接

## 配置

### 规则库配置格式

规则库位于 `config/rules/` 目录，以 JSON 格式存储，支持动态添加、启用/禁用规则。

**规则 JSON Schema 示例：**

```json
{
  "version": "1.0.0",
  "updatedAt": "2026-04-13T00:00:00.000Z",
  "rules": [
    {
      "id": "b01",
      "name": "疑似挂床住院",
      "description": "同一患者出院3天内以相似诊断再次入院，疑似挂床住院",
      "condition": {
        "type": "time_window",
        "description": "同一患者出院3天内以相似诊断再次入院",
        "expression": "discharge_date + 3days >= next_admission_date && ICD_main_class similarity",
        "params": {
          "days": 3,
          "similarityThreshold": 0.8
        }
      },
      "severity": 1,
      "enabled": true,
      "version": "1.0.0"
    }
  ]
}
```

**字段说明：**

| 字段 | 类型 | 说明 |
|------|------|------|
| id | string | 规则唯一标识，如 b01、b02 |
| name | string | 规则中文名称 |
| description | string | 规则详细描述 |
| condition.type | string | 检测类型：time_window / threshold / comparison / pattern |
| condition.expression | string | 检测表达式（供人工阅读） |
| condition.params | object | 检测参数（days、similarityThreshold、toleranceFactor 等） |
| severity | number | 严重级别：1=CRITICAL，2=WARNING，3=INFO |
| enabled | boolean | 规则是否启用 |
| version | string | 规则版本号 |

### 环境变量

环境变量参考 `.env.example`：

```bash
PORT=3000              # Web 服务端口
DATA_PATH=./data       # 数据文件目录
RULES_CONFIG=./config/rules  # 规则配置文件目录
LOG_LEVEL=info         # 日志级别
```

## 输出文件说明

### HTML 报告字段

| 字段 | 说明 |
|------|------|
| 异常编号 | 系统生成的唯一编号，格式：b{规则ID}-{序号} |
| 规则名称 | 触发异常的规则名称 |
| 严重级别 | CRITICAL（红色）/ WARNING（橙色）/ INFO（蓝色） |
| 患者ID | 关联的患者唯一标识 |
| 科室 | 发生异常的科室 |
| 发生日期 | 异常事件发生日期 |
| 详细描述 | 异常具体情况说明 |
| 整改建议 | 针对该类异常的处理建议 |

### CSV 导出字段

| 字段 | 说明 |
|------|------|
| 序号 | 异常记录序号 |
| 异常类型 | 规则名称 |
| 严重级别 | CRITICAL/WARNING/INFO |
| 患者ID | 患者唯一标识 |
| 科室 | 异常发生科室 |
| 日期 | 发生日期 |
| 详细描述 | 异常描述 |
| 整改建议 | 处理建议 |

### JSON 输出格式

```json
{
  "metadata": {
    "hospitalName": "示例医院",
    "inspector": "张三",
    "inspectDate": "2026-04-14",
    "reportNo": "ISC-2026-001",
    "totalViolations": 36,
    "criticalCount": 10,
    "warningCount": 26
  },
  "violations": [
    {
      "id": "b01-001",
      "ruleId": "b01",
      "ruleName": "疑似挂床住院",
      "severity": "CRITICAL",
      "patientId": "P001",
      "department": "心内科",
      "recordDate": "2026-04-10",
      "detail": "患者xxx出院3天内以相似诊断再次入院",
      "suggestion": "核实患者住院必要性，如确属挂床应立即整改"
    }
  ]
}
```

---

## 支持作者

如果您觉得这个项目对您有帮助，欢迎打赏支持！
Wechat:gdgdmp
![Buy Me a Coffee](buymeacoffee.png)

**Buy me a coffee (crypto)**

| 币种 | 地址 |
|------|------|
| BTC | `bc1qc0f5tv577z7yt59tw8sqaq3tey98xehy32frzd` |
| ETH / USDT | `0x3b7b6c47491e4778157f0756102f134d05070704` |
| SOL | `6Xuk373zc6x6XWcAAuqvbWW92zabJdCmN3CSwpsVM6sd` |
