# Proactive Inspection Spot-Check Ledger for Flight Inspection Anomaly Signals

Using anomaly patterns distilled from years of medical insurance flight inspection cases as rule templates, this system proactively searches for similar signals in hospital daily operation data and outputs "self-inspection checklists + rectification suggestions," enabling hospitals to take action before a real flight inspection occurs.

## Core Features

- **Multi-format Data Loader**: Supports CSV, Excel, and JSON formats for inpatient records, orders, pharmaceutical/medical supply disbursements, bed records, and other key tables
- **Flight Inspection Rule Library Management**: Built-in 5 detection rules with support for rule version switching and persistence
- **5 Detection Engines**:
  - Ghost bed detection: Same patient readmitted within 3 days of discharge with similar diagnosis
  - Decomposed hospitalization detection: Patient discharged mid-stay and readmitted shortly after
  - False medication billing detection: Billed quantity > actual dispensing quantity × tolerance factor
  - Item substitution detection: Billed medical supply brand does not match the requisitioned brand
  - Out-of-limit medication detection: Medication use exceeds insurance-covered indications or dosages
- **HTML Visualized Reports**: Overview dashboard + detail tables with search, sort, and pagination support
- **CLI Interactive Tool**: Subcommands including inspect / rules / export / serve
- **Web API**: Express + REST API supporting result queries and triggering detections

## Tech Stack

- Node.js / TypeScript
- TypeScript + tsx (runtime compilation)
- Vitest (unit testing)
- Commander (CLI)
- Inquirer (interactive prompts)
- Express (web service)
- ECharts (visualization charts)
- csv-parse / xlsx (data parsing)

## Installation

```bash
npm install
npm run build
```

## Usage

### CLI Inspection

```bash
# Load data and execute detection
./bin/inspect.js inspect --data-path ./data/sample

# Interactive mode
./bin/inspect.js inspect --interactive

# View rule library
./bin/inspect.js rules list

# Export results
./bin/inspect.js export --format csv --output ./output
```

### Web Service

```bash
# Start web service
./bin/inspect.js serve --port 3000
```

## Project Structure

```
inspection-spot-check/
├── bin/                    # CLI entry scripts
├── config/
│   └── rules/             # Rule library configuration
├── data/
│   └── sample/            # Sample data
├── src/
│   ├── cli/               # CLI modules
│   ├── data/              # Data loaders
│   ├── detectors/         # 5 detection engines
│   ├── domain/            # Domain models
│   ├── output/            # Report generators
│   └── web/               # Web service
├── .gitignore
├── .env.example
├── package.json
├── tsconfig.json
└── README.md
```

## Rule Descriptions

| Rule ID | Name | Severity | Detection Condition |
|---------|------|----------|---------------------|
| b01 | Suspected Ghost Bed Hospitalization | CRITICAL | Same patient readmitted within 3 days of discharge with similar diagnosis |
| b02 | Suspected Decomposed Hospitalization | WARNING | Patient discharged mid-stay and readmitted shortly after |
| b03 | Suspected False Medication Billing | CRITICAL | Billed quantity > actual dispensing quantity × tolerance factor |
| b04 | Suspected Item Substitution | WARNING | Billed medical supply brand does not match requisitioned brand |
| b05 | Suspected Out-of-limit Medication | WARNING | Medication use exceeds insurance-covered indications or dosages |

## Output Files

- **HTML Report**: Interactive overview dashboard + detail tables
- **CSV List**: Detail data export, directly openable in Excel
- **JSON Data**: Structured output for integration with other systems

## Configuration

### Rule Library Configuration Format

The rule library is located in the `config/rules/` directory, stored in JSON format, supporting dynamic rule addition and enable/disable.

**Rule JSON Schema Example:**

```json
{
  "version": "1.0.0",
  "updatedAt": "2026-04-13T00:00:00.000Z",
  "rules": [
    {
      "id": "b01",
      "name": "Suspected Ghost Bed Hospitalization",
      "description": "Same patient readmitted within 3 days of discharge with similar diagnosis, suspected ghost bed hospitalization",
      "condition": {
        "type": "time_window",
        "description": "Same patient readmitted within 3 days of discharge with similar diagnosis",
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

**Field Descriptions:**

| Field | Type | Description |
|-------|------|-------------|
| id | string | Unique rule identifier, e.g., b01, b02 |
| name | string | Rule name in Chinese |
| description | string | Detailed rule description |
| condition.type | string | Detection type: time_window / threshold / comparison / pattern |
| condition.expression | string | Detection expression (for human reading) |
| condition.params | object | Detection parameters (days, similarityThreshold, toleranceFactor, etc.) |
| severity | number | Severity level: 1=CRITICAL, 2=WARNING, 3=INFO |
| enabled | boolean | Whether the rule is enabled |
| version | string | Rule version number |

### Environment Variables

Environment variables reference `.env.example`:

```bash
PORT=3000              # Web service port
DATA_PATH=./data       # Data file directory
RULES_CONFIG=./config/rules  # Rule configuration file directory
LOG_LEVEL=info         # Log level
```

## Output File Descriptions

### HTML Report Fields

| Field | Description |
|-------|-------------|
| Anomaly ID | System-generated unique ID, format: b{ruleID}-{sequence} |
| Rule Name | Name of the rule that triggered the anomaly |
| Severity | CRITICAL (red) / WARNING (orange) / INFO (blue) |
| Patient ID | Associated patient unique identifier |
| Department | Department where the anomaly occurred |
| Occurrence Date | Date when the anomaly occurred |
| Detail Description | Specific explanation of the anomaly |
| Rectification Suggestion | Handling suggestion for this type of anomaly |

### CSV Export Fields

| Field | Description |
|-------|-------------|
| Sequence | Anomaly record sequence number |
| Anomaly Type | Rule name |
| Severity | CRITICAL/WARNING/INFO |
| Patient ID | Patient unique identifier |
| Department | Department where the anomaly occurred |
| Date | Occurrence date |
| Detail Description | Anomaly description |
| Rectification Suggestion | Handling suggestion |

### JSON Output Format

```json
{
  "metadata": {
    "hospitalName": "Sample Hospital",
    "inspector": "Zhang San",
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
      "ruleName": "Suspected Ghost Bed Hospitalization",
      "severity": "CRITICAL",
      "patientId": "P001",
      "department": "Cardiology",
      "recordDate": "2026-04-10",
      "detail": "Patient xxx readmitted within 3 days of discharge with similar diagnosis",
      "suggestion": "Verify patient hospitalization necessity; if indeed ghost bed, rectify immediately"
    }
  ]
}
```

---

## Support the Author

If you find this project helpful, feel free to buy me a coffee! ☕

![Buy Me a Coffee](buymeacoffee.png)

**Buy me a coffee (crypto)**

| Chain | Address |
|-------|---------|
| BTC | `bc1qc0f5tv577z7yt59tw8sqaq3tey98xehy32frzd` |
| ETH / USDT | `0x3b7b6c47491e4778157f0756102f134d05070704` |
| SOL | `6Xuk373zc6x6XWcAAuqvbWW92zabJdCmN3CSwpsVM6sd` |
