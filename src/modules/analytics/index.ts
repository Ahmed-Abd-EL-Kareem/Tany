import './openapi.js';

export { analyticsRouter } from './routes.js';
export {
  analyticsService,
  AnalyticsService,
  calculateChangePercentage,
  resolvePeriodWindows,
  generateDayBuckets,
  generateWeekBuckets,
  formatDateInTimezone,
  detectStaffAnomalies,
} from './service.js';
export {
  analyticsRepository,
  AnalyticsRepository,
} from './repository.js';
export {
  createGetOverviewHandler,
  getOverviewHandler,
  createGetVisitsHandler,
  getVisitsHandler,
  createGetInactiveCustomersHandler,
  getInactiveCustomersHandler,
  createGetStaffPerformanceHandler,
  getStaffPerformanceHandler,
  createGetRewardStatisticsHandler,
  getRewardStatisticsHandler,
  createGetBranchComparisonHandler,
  getBranchComparisonHandler,
} from './controller.js';
export {
  buildAnalyticsCacheKey,
  getAnalyticsCache,
  setAnalyticsCache,
  invalidateAnalyticsCache,
  registerAnalyticsCacheSubscribers,
} from './cache.js';
export * from './schemas.js';
export * from './types.js';
