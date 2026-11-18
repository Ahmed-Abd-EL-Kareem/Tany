export interface AppInfo {
  name: string;
  version: string;
  environment: string;
}

export function getAppInfo(): AppInfo {
  return {
    name: 'tany-api',
    version: '0.1.0',
    environment: process.env.NODE_ENV ?? 'development',
  };
}
