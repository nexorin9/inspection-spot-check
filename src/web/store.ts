/**
 * 巡查结果内存存储
 * 用于在 Web 服务中存储最新一次巡查结果
 */

import { InspectionResult } from '../detectors/coordinator';

let latestResult: InspectionResult | null = null;

/**
 * 设置最新巡查结果
 */
export function setLatestInspectionResult(result: InspectionResult): void {
  latestResult = result;
}

/**
 * 获取最新巡查结果
 */
export function getLatestInspectionResult(): InspectionResult | null {
  return latestResult;
}

/**
 * 清除巡查结果
 */
export function clearLatestInspectionResult(): void {
  latestResult = null;
}
