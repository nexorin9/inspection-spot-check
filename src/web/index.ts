/**
 * Web 模块导出
 */

export { app } from './server';
export { resultsRouter } from './routes/results';
export { rulesRouter } from './routes/rules';
export { inspectRouter } from './routes/inspect';
export {
  errorHandler,
  ApiError,
  notFoundHandler,
  asyncHandler,
} from './middleware/error-handler';
export {
  createCorsMiddleware,
  handlePreflightRequest,
} from './middleware/cors';
export {
  setLatestInspectionResult,
  getLatestInspectionResult,
  clearLatestInspectionResult,
} from './store';
