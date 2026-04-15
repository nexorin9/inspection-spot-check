import * as fs from 'fs';
import * as path from 'path';
import { ReportOverviewData } from './report-data-model';
import { RuleViolationRecord } from '../domain/rule-violation-record';
import { getSeverityLabel, getSeverityColor } from '../domain/violation-severity';

/**
 * HTML 报告生成器
 * 生成可交互的 HTML 巡查报告页面
 */
export class HtmlReportGenerator {
  private outputPath: string;

  constructor(outputPath: string = './output/report.html') {
    this.outputPath = outputPath;
  }

  /**
   * 生成完整 HTML 报告
   */
  async generateReport(
    overviewData: ReportOverviewData,
    violations: RuleViolationRecord[]
  ): Promise<string> {
    const html = this.buildHtml(overviewData, violations);
    const dir = path.dirname(this.outputPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(this.outputPath, html, 'utf-8');
    return this.outputPath;
  }

  /**
   * 构建 HTML 页面
   */
  private buildHtml(
    overviewData: ReportOverviewData,
    violations: RuleViolationRecord[]
  ): string {
    const {
      meta,
      totalViolations,
      bySeverity,
      byRuleType,
      byDepartment,
      byDate,
      timestamp,
    } = overviewData;

    // ECharts 饼图配置（各规则类型占比）
    const pieChartConfig = this.buildPieChartConfig(byRuleType);

    // ECharts 柱状图配置（科室异常分布）
    const barChartConfig = this.buildBarChartConfig(byDepartment);

    // ECharts 折线图配置（异常数量时间趋势）
    const lineChartConfig = this.buildLineChartConfig(byDate);

    // 严重级别颜色
    const criticalColor = getSeverityColor(1); // CRITICAL
    const warningColor = getSeverityColor(2); // WARNING
    const infoColor = getSeverityColor(3); // INFO

    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>飞检异常信号巡查报告</title>
  <script src="https://cdn.jsdelivr.net/npm/echarts@5.5.0/dist/echarts.min.js"></script>
  <style>
    * {
      margin: 0;
      padding: 0;
      box-sizing: border-box;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
      background-color: #f5f7fa;
      color: #333;
      line-height: 1.6;
    }
    .container {
      max-width: 1400px;
      margin: 0 auto;
      padding: 20px;
    }
    /* 页眉 */
    .header {
      background: linear-gradient(135deg, #1a73e8 0%, #0d47a1 100%);
      color: white;
      padding: 30px;
      border-radius: 12px;
      margin-bottom: 24px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.15);
    }
    .header h1 {
      font-size: 28px;
      margin-bottom: 12px;
    }
    .header-meta {
      display: flex;
      flex-wrap: wrap;
      gap: 24px;
      font-size: 14px;
      opacity: 0.95;
    }
    .header-meta-item {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .header-meta-label {
      font-weight: 500;
      opacity: 0.85;
    }
    /* 概览卡片 */
    .overview-cards {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 16px;
      margin-bottom: 24px;
    }
    .card {
      background: white;
      border-radius: 12px;
      padding: 20px;
      box-shadow: 0 2px 8px rgba(0,0,0,0.08);
    }
    .card-title {
      font-size: 14px;
      color: #666;
      margin-bottom: 8px;
    }
    .card-value {
      font-size: 32px;
      font-weight: 700;
    }
    .card-value.critical { color: ${criticalColor}; }
    .card-value.warning { color: ${warningColor}; }
    .card-value.info { color: ${infoColor}; }
    .card-value.total { color: #1a73e8; }
    /* 图表网格 */
    .charts-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 20px;
      margin-bottom: 24px;
    }
    .chart-container {
      background: white;
      border-radius: 12px;
      padding: 20px;
      box-shadow: 0 2px 8px rgba(0,0,0,0.08);
    }
    .chart-title {
      font-size: 16px;
      font-weight: 600;
      margin-bottom: 16px;
      color: #333;
    }
    .chart {
      height: 320px;
    }
    .chart-full {
      grid-column: 1 / -1;
    }
    .chart-full .chart {
      height: 280px;
    }
    /* 明细表格 */
    .detail-section {
      background: white;
      border-radius: 12px;
      padding: 20px;
      box-shadow: 0 2px 8px rgba(0,0,0,0.08);
      margin-bottom: 24px;
    }
    .detail-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 16px;
    }
    .detail-title {
      font-size: 18px;
      font-weight: 600;
    }
    .detail-actions {
      display: flex;
      gap: 12px;
    }
    .filter-group {
      display: flex;
      gap: 8px;
    }
    .filter-btn {
      padding: 6px 14px;
      border: 1px solid #ddd;
      border-radius: 6px;
      background: white;
      cursor: pointer;
      font-size: 13px;
      transition: all 0.2s;
    }
    .filter-btn:hover {
      background: #f0f0f0;
    }
    .filter-btn.active {
      background: #1a73e8;
      color: white;
      border-color: #1a73e8;
    }
    .search-input {
      padding: 8px 12px;
      border: 1px solid #ddd;
      border-radius: 6px;
      font-size: 13px;
      width: 200px;
    }
    .table-container {
      overflow-x: auto;
    }
    table {
      width: 100%;
      border-collapse: collapse;
    }
    th, td {
      padding: 12px;
      text-align: left;
      border-bottom: 1px solid #eee;
    }
    th {
      background: #f8f9fa;
      font-weight: 600;
      font-size: 13px;
      color: #555;
      cursor: pointer;
      user-select: none;
    }
    th:hover {
      background: #e9ecef;
    }
    td {
      font-size: 14px;
    }
    tr:hover {
      background: #f8f9fa;
    }
    .severity-badge {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 12px;
      font-size: 12px;
      font-weight: 500;
    }
    .severity-badge.critical {
      background: rgba(220, 53, 69, 0.1);
      color: ${criticalColor};
    }
    .severity-badge.warning {
      background: rgba(255, 193, 7, 0.15);
      color: #856404;
    }
    .severity-badge.info {
      background: rgba(23, 162, 184, 0.1);
      color: ${infoColor};
    }
    .rule-name {
      font-weight: 500;
      color: #333;
    }
    .patient-id {
      font-family: 'Consolas', 'Monaco', monospace;
      font-size: 13px;
      color: #666;
    }
    .suggestion {
      max-width: 300px;
      font-size: 13px;
      color: #666;
    }
    /* CRITICAL行高亮 */
    tr.row-critical {
      background: rgba(220, 53, 69, 0.08) !important;
    }
    tr.row-critical:hover {
      background: rgba(220, 53, 69, 0.15) !important;
    }
    /* 排序图标 */
    th .sort-icon {
      margin-left: 4px;
      opacity: 0.4;
      font-size: 11px;
    }
    th.sorted .sort-icon {
      opacity: 1;
    }
    th.sorted-asc .sort-icon::after {
      content: '▲';
    }
    th.sorted-desc .sort-icon::after {
      content: '▼';
    }
    /* 导出按钮 */
    .export-btn {
      padding: 6px 14px;
      border: 1px solid #28a745;
      border-radius: 6px;
      background: #28a745;
      color: white;
      cursor: pointer;
      font-size: 13px;
      transition: all 0.2s;
    }
    .export-btn:hover {
      background: #218838;
      border-color: #218838;
    }
    /* 分页 */
    .pagination {
      display: flex;
      justify-content: center;
      align-items: center;
      gap: 8px;
      margin-top: 20px;
    }
    .page-btn {
      padding: 8px 14px;
      border: 1px solid #ddd;
      border-radius: 6px;
      background: white;
      cursor: pointer;
      font-size: 14px;
      transition: all 0.2s;
    }
    .page-btn:hover:not(:disabled) {
      background: #f0f0f0;
    }
    .page-btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    .page-info {
      font-size: 14px;
      color: #666;
    }
    /* 页脚 */
    .footer {
      text-align: center;
      padding: 20px;
      color: #888;
      font-size: 13px;
    }
    /* 响应式 */
    @media (max-width: 768px) {
      .charts-grid {
        grid-template-columns: 1fr;
      }
      .header-meta {
        flex-direction: column;
        gap: 8px;
      }
    }
  </style>
</head>
<body>
  <div class="container">
    <!-- 页眉 -->
    <div class="header">
      <h1>🏥 飞检异常信号主动巡查报告</h1>
      <div class="header-meta">
        <div class="header-meta-item">
          <span class="header-meta-label">医院名称：</span>
          <span>${this.escapeHtml(meta.hospitalName)}</span>
        </div>
        <div class="header-meta-item">
          <span class="header-meta-label">自查负责人：</span>
          <span>${this.escapeHtml(meta.inspectorName)}</span>
        </div>
        <div class="header-meta-item">
          <span class="header-meta-label">巡查日期：</span>
          <span>${this.escapeHtml(meta.inspectDate)}</span>
        </div>
        <div class="header-meta-item">
          <span class="header-meta-label">报告编号：</span>
          <span>${this.escapeHtml(meta.reportNo || 'N/A')}</span>
        </div>
        <div class="header-meta-item">
          <span class="header-meta-label">巡查时间：</span>
          <span>${new Date(timestamp).toLocaleString('zh-CN')}</span>
        </div>
      </div>
    </div>

    <!-- 概览卡片 -->
    <div class="overview-cards">
      <div class="card">
        <div class="card-title">总异常数</div>
        <div class="card-value total">${totalViolations}</div>
      </div>
      <div class="card">
        <div class="card-title">严重（CRITICAL）</div>
        <div class="card-value critical">${bySeverity.critical}</div>
      </div>
      <div class="card">
        <div class="card-title">警告（WARNING）</div>
        <div class="card-value warning">${bySeverity.warning}</div>
      </div>
      <div class="card">
        <div class="card-title">提示（INFO）</div>
        <div class="card-value info">${bySeverity.info}</div>
      </div>
    </div>

    <!-- 图表区域 -->
    <div class="charts-grid">
      <!-- 饼图：各规则类型占比 -->
      <div class="chart-container">
        <div class="chart-title">📊 各规则类型异常分布</div>
        <div id="pie-chart" class="chart"></div>
      </div>

      <!-- 柱状图：科室异常分布 -->
      <div class="chart-container">
        <div class="chart-title">🏥 各科室异常分布</div>
        <div id="bar-chart" class="chart"></div>
      </div>

      <!-- 折线图：时间趋势 -->
      <div class="chart-container chart-full">
        <div class="chart-title">📈 异常数量时间趋势</div>
        <div id="line-chart" class="chart"></div>
      </div>
    </div>

    <!-- 明细表格 -->
    <div class="detail-section">
      <div class="detail-header">
        <div class="detail-title">📋 异常明细清单</div>
        <div class="detail-actions">
          <div class="filter-group">
            <button class="filter-btn active" data-filter="all">全部</button>
            <button class="filter-btn" data-filter="CRITICAL">严重</button>
            <button class="filter-btn" data-filter="WARNING">警告</button>
            <button class="filter-btn" data-filter="INFO">提示</button>
          </div>
          <input type="text" class="search-input" id="search-input" placeholder="搜索患者ID/科室/描述...">
          <button class="export-btn" id="export-csv-btn">📥 导出 CSV</button>
        </div>
      </div>
      <div class="table-container">
        <table id="violations-table">
          <thead>
            <tr>
              <th data-sort="severity" class="sorted-desc">严重级别<span class="sort-icon"></span></th>
              <th data-sort="ruleName">规则类型<span class="sort-icon"></span></th>
              <th data-sort="patientId">患者ID<span class="sort-icon"></span></th>
              <th data-sort="department">科室<span class="sort-icon"></span></th>
              <th data-sort="recordDate">日期<span class="sort-icon"></span></th>
              <th>详细描述</th>
              <th>整改建议</th>
            </tr>
          </thead>
          <tbody id="violations-tbody">
            ${this.buildTableBody(violations)}
          </tbody>
        </table>
      </div>
      <div class="pagination" id="pagination"></div>
    </div>

    <!-- 页脚 -->
    <div class="footer">
      <p>本报告由飞检异常信号主动巡查台账系统自动生成 | 巡查耗时：${(overviewData.duration / 1000).toFixed(2)}秒</p>
    </div>
  </div>

  <script>
    // 初始化图表
    document.addEventListener('DOMContentLoaded', function() {
      // 饼图
      const pieChart = echarts.init(document.getElementById('pie-chart'));
      pieChart.setOption(${pieChartConfig});

      // 柱状图
      const barChart = echarts.init(document.getElementById('bar-chart'));
      barChart.setOption(${barChartConfig});

      // 折线图
      const lineChart = echarts.init(document.getElementById('line-chart'));
      lineChart.setOption(${lineChartConfig});

      // 响应式
      window.addEventListener('resize', function() {
        pieChart.resize();
        barChart.resize();
        lineChart.resize();
      });
    });

    // 表格数据
    const allViolations = ${JSON.stringify(violations.map(v => ({
      ...v,
      severityName: getSeverityLabel(v.severity),
      severityColor: getSeverityColor(v.severity)
    })))};
    let currentPage = 1;
    const pageSize = 50;
    let currentFilter = 'all';
    let currentSearch = '';
    let currentSortField = 'severity';
    let currentSortDir = 'desc';

    // 排序比较函数
    function compareValues(a, b, field) {
      let valA = a[field];
      let valB = b[field];

      // 严重级别排序：CRITICAL > WARNING > INFO
      if (field === 'severity') {
        const severityOrder = { 'CRITICAL': 1, 'WARNING': 2, 'INFO': 3 };
        valA = severityOrder[valA] || 99;
        valB = severityOrder[valB] || 99;
      }

      if (valA < valB) return -1;
      if (valA > valB) return 1;
      return 0;
    }

    // 过滤、排序和分页
    function filterAndPaginate() {
      let filtered = allViolations;

      // 按严重级别过滤
      if (currentFilter !== 'all') {
        filtered = filtered.filter(v => v.severityName === currentFilter);
      }

      // 按搜索词过滤
      if (currentSearch) {
        const search = currentSearch.toLowerCase();
        filtered = filtered.filter(v =>
          v.patientId.toLowerCase().includes(search) ||
          v.department.toLowerCase().includes(search) ||
          v.detail.toLowerCase().includes(search) ||
          v.ruleName.toLowerCase().includes(search)
        );
      }

      // 排序
      filtered = filtered.sort((a, b) => {
        const cmp = compareValues(a, b, currentSortField);
        return currentSortDir === 'asc' ? cmp : -cmp;
      });

      // 分页
      const totalPages = Math.ceil(filtered.length / pageSize);
      const start = (currentPage - 1) * pageSize;
      const end = start + pageSize;
      const pageData = filtered.slice(start, end);

      // 渲染表格
      const tbody = document.getElementById('violations-tbody');
      if (pageData.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:#888;padding:40px;">暂无数据</td></tr>';
      } else {
        tbody.innerHTML = pageData.map(v => \`
          <tr class="\${v.severityName === 'CRITICAL' ? 'row-critical' : ''}">
            <td><span class="severity-badge \${v.severityName.toLowerCase()}">\${v.severityName}</span></td>
            <td class="rule-name">\${escapeHtml(v.ruleName)}</td>
            <td class="patient-id">\${escapeHtml(v.patientId)}</td>
            <td>\${escapeHtml(v.department)}</td>
            <td>\${v.recordDate}</td>
            <td>\${escapeHtml(v.detail)}</td>
            <td class="suggestion">\${escapeHtml(v.suggestion || '建议及时核查处理')}</td>
          </tr>
        \`).join('');
      }

      // 渲染分页
      renderPagination(totalPages);
    }

    function renderPagination(totalPages) {
      const pagination = document.getElementById('pagination');
      if (totalPages <= 1) {
        pagination.innerHTML = '';
        return;
      }

      let html = '';
      html += \`<button class="page-btn" onclick="goToPage(\${currentPage - 1})" \${currentPage === 1 ? 'disabled' : ''}>上一页</button>\`;

      // 页码按钮
      const maxPages = 5;
      let startPage = Math.max(1, currentPage - Math.floor(maxPages / 2));
      let endPage = Math.min(totalPages, startPage + maxPages - 1);

      if (endPage - startPage < maxPages - 1) {
        startPage = Math.max(1, endPage - maxPages + 1);
      }

      if (startPage > 1) {
        html += \`<button class="page-btn" onclick="goToPage(1)">1</button>\`;
        if (startPage > 2) html += '<span style="color:#888">...</span>';
      }

      for (let i = startPage; i <= endPage; i++) {
        html += \`<button class="page-btn" onclick="goToPage(\${i})" \${i === currentPage ? 'style="background:#1a73e8;color:white;border-color:#1a73e8"' : ''}>\${i}</button>\`;
      }

      if (endPage < totalPages) {
        if (endPage < totalPages - 1) html += '<span style="color:#888">...</span>';
        html += \`<button class="page-btn" onclick="goToPage(\${totalPages})">\${totalPages}</button>\`;
      }

      html += \`<button class="page-btn" onclick="goToPage(\${currentPage + 1})" \${currentPage === totalPages ? 'disabled' : ''}>下一页</button>\`;
      html += \`<span class="page-info">第 \${currentPage}/\${totalPages} 页，共 \${allViolations.length} 条</span>\`;

      pagination.innerHTML = html;
    }

    function goToPage(page) {
      currentPage = page;
      filterAndPaginate();
    }

    // 排序事件
    document.querySelectorAll('th[data-sort]').forEach(th => {
      th.addEventListener('click', function() {
        const field = this.dataset.sort;
        if (currentSortField === field) {
          currentSortDir = currentSortDir === 'asc' ? 'desc' : 'asc';
        } else {
          currentSortField = field;
          currentSortDir = 'asc';
        }

        // 更新排序图标状态
        document.querySelectorAll('th[data-sort]').forEach(el => {
          el.classList.remove('sorted', 'sorted-asc', 'sorted-desc');
        });
        this.classList.add('sorted', currentSortDir === 'asc' ? 'sorted-asc' : 'sorted-desc');

        currentPage = 1;
        filterAndPaginate();
      });
    });

    // 过滤按钮事件
    document.querySelectorAll('.filter-btn').forEach(btn => {
      btn.addEventListener('click', function() {
        document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
        this.classList.add('active');
        currentFilter = this.dataset.filter;
        currentPage = 1;
        filterAndPaginate();
      });
    });

    // 搜索事件
    document.getElementById('search-input').addEventListener('input', function() {
      currentSearch = this.value;
      currentPage = 1;
      filterAndPaginate();
    });

    // CSV导出功能
    document.getElementById('export-csv-btn').addEventListener('click', function() {
      // 获取当前过滤后的所有数据（不分页）
      let exportData = allViolations;

      // 按当前过滤条件
      if (currentFilter !== 'all') {
        exportData = exportData.filter(v => v.severityName === currentFilter);
      }
      if (currentSearch) {
        const search = currentSearch.toLowerCase();
        exportData = exportData.filter(v =>
          v.patientId.toLowerCase().includes(search) ||
          v.department.toLowerCase().includes(search) ||
          v.detail.toLowerCase().includes(search) ||
          v.ruleName.toLowerCase().includes(search)
        );
      }

      // 按当前排序
      exportData = exportData.sort((a, b) => {
        const cmp = compareValues(a, b, currentSortField);
        return currentSortDir === 'asc' ? cmp : -cmp;
      });

      // 构建CSV内容
      const headers = ['序号', '严重级别', '规则类型', '患者ID', '科室', '日期', '详细描述', '整改建议'];
      const rows = exportData.map((v, idx) => [
        idx + 1,
        v.severityName,
        v.ruleName,
        v.patientId,
        v.department,
        v.recordDate,
        v.detail,
        v.suggestion || '建议及时核查处理'
      ]);

      // CSV转义
      function escapeCSV(val) {
        if (val == null) return '';
        const str = String(val);
        if (str.includes(',') || str.includes('"') || str.includes('\n')) {
          return '"' + str.replace(/"/g, '""') + '"';
        }
        return str;
      }

      const csvContent = [headers.join(',')]
        .concat(rows.map(r => r.map(escapeCSV).join(',')))
        .join('\n');

      // UTF-8 BOM + 下载
      const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = '飞检异常明细_' + new Date().toISOString().slice(0, 10) + '.csv';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    });

    // HTML转义
    function escapeHtml(text) {
      if (!text) return '';
      const div = document.createElement('div');
      div.textContent = text;
      return div.innerHTML;
    }
  </script>
</body>
</html>`;
  }

  /**
   * 构建表格主体
   */
  private buildTableBody(violations: RuleViolationRecord[]): string {
    if (violations.length === 0) {
      return '<tr><td colspan="7" style="text-align:center;color:#888;padding:40px;">暂无数据</td></tr>';
    }

    return violations.slice(0, 50).map(v => `
      <tr>
        <td><span class="severity-badge ${getSeverityLabel(v.severity).toLowerCase()}">${getSeverityLabel(v.severity)}</span></td>
        <td class="rule-name">${this.escapeHtml(v.ruleName)}</td>
        <td class="patient-id">${this.escapeHtml(v.patientId)}</td>
        <td>${this.escapeHtml(v.department)}</td>
        <td>${v.recordDate}</td>
        <td>${this.escapeHtml(v.detail)}</td>
        <td class="suggestion">${this.escapeHtml(v.suggestion || '建议及时核查处理')}</td>
      </tr>
    `).join('');
  }

  /**
   * 构建饼图配置
   */
  private buildPieChartConfig(
    byRuleType: Array<{ ruleId: string; ruleName: string; count: number; percentage: number }>
  ): string {
    const colors = ['#dc3545', '#ffc107', '#17a2b8', '#28a745', '#6f42c1', '#fd7e14', '#20c997', '#e83e8c'];
    const data = byRuleType.map((item, index) => ({
      name: item.ruleName,
      value: item.count,
      itemStyle: { color: colors[index % colors.length] }
    }));

    return JSON.stringify({
      tooltip: {
        trigger: 'item',
        formatter: '{b}: {c}例 ({d}%)'
      },
      legend: {
        orient: 'vertical',
        right: '5%',
        top: 'center',
        textStyle: { fontSize: 12 }
      },
      series: [{
        type: 'pie',
        radius: ['40%', '70%'],
        center: ['40%', '50%'],
        avoidLabelOverlap: true,
        itemStyle: {
          borderRadius: 6,
          borderColor: '#fff',
          borderWidth: 2
        },
        label: {
          show: false
        },
        emphasis: {
          label: {
            show: true,
            fontSize: 14,
            fontWeight: 'bold'
          }
        },
        data
      }]
    });
  }

  /**
   * 构建柱状图配置
   */
  private buildBarChartConfig(
    byDepartment: Array<{ department: string; count: number }>
  ): string {
    const top10 = byDepartment.slice(0, 10);

    return JSON.stringify({
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' }
      },
      grid: {
        left: '3%',
        right: '4%',
        bottom: '3%',
        top: '3%',
        containLabel: true
      },
      xAxis: {
        type: 'value',
        axisLabel: { fontSize: 11 }
      },
      yAxis: {
        type: 'category',
        data: top10.map(d => d.department).reverse(),
        axisLabel: {
          fontSize: 11,
          interval: 0
        }
      },
      series: [{
        type: 'bar',
        data: top10.map(d => d.count).reverse(),
        itemStyle: {
          color: {
            type: 'linear',
            x: 0, y: 0, x2: 1, y2: 0,
            colorStops: [
              { offset: 0, color: '#1a73e8' },
              { offset: 1, color: '#0d47a1' }
            ]
          },
          borderRadius: [0, 4, 4, 0]
        },
        barWidth: '60%',
        label: {
          show: true,
          position: 'right',
          fontSize: 11
        }
      }]
    });
  }

  /**
   * 构建折线图配置
   */
  private buildLineChartConfig(
    byDate: Array<{ date: string; count: number; critical: number; warning: number; info: number }>
  ): string {
    // 如果没有日期数据，生成空图
    if (byDate.length === 0) {
      return JSON.stringify({
        tooltip: { trigger: 'axis' },
        legend: {
          data: ['严重', '警告', '提示'],
          top: 0
        },
        grid: {
          left: '3%',
          right: '4%',
          bottom: '3%',
          top: '40px',
          containLabel: true
        },
        xAxis: {
          type: 'category',
          data: [],
          boundaryGap: false
        },
        yAxis: { type: 'value', minInterval: 1 },
        series: [
          { name: '严重', type: 'line', data: [], smooth: true, color: '#dc3545' },
          { name: '警告', type: 'line', data: [], smooth: true, color: '#ffc107' },
          { name: '提示', type: 'line', data: [], smooth: true, color: '#17a2b8' }
        ]
      });
    }

    const dates = byDate.map(d => d.date);

    return JSON.stringify({
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'cross' }
      },
      legend: {
        data: ['总数', '严重', '警告', '提示'],
        top: 0
      },
      grid: {
        left: '3%',
        right: '4%',
        bottom: '3%',
        top: '40px',
        containLabel: true
      },
      xAxis: {
        type: 'category',
        data: dates,
        boundaryGap: false,
        axisLabel: { fontSize: 11 }
      },
      yAxis: {
        type: 'value',
        minInterval: 1,
        axisLabel: { fontSize: 11 }
      },
      series: [
        {
          name: '总数',
          type: 'line',
          data: byDate.map(d => d.count),
          smooth: true,
          color: '#1a73e8',
          lineStyle: { width: 3 },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0, y: 0, x2: 0, y2: 1,
              colorStops: [
                { offset: 0, color: 'rgba(26,115,232,0.3)' },
                { offset: 1, color: 'rgba(26,115,232,0.05)' }
              ]
            }
          }
        },
        { name: '严重', type: 'line', data: byDate.map(d => d.critical), smooth: true, color: '#dc3545' },
        { name: '警告', type: 'line', data: byDate.map(d => d.warning), smooth: true, color: '#ffc107' },
        { name: '提示', type: 'line', data: byDate.map(d => d.info), smooth: true, color: '#17a2b8' }
      ]
    });
  }

  /**
   * HTML转义
   */
  private escapeHtml(text: string): string {
    if (!text) return '';
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  /**
   * 设置输出路径
   */
  setOutputPath(outputPath: string): void {
    this.outputPath = outputPath;
  }

  /**
   * 获取输出路径
   */
  getOutputPath(): string {
    return this.outputPath;
  }
}
