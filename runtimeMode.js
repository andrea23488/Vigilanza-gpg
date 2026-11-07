// Official runtime: no offline/private identity; preserve existing Watch bridge.
export const OFFLINE_TEST = false;
export const WATCH_SERVICES_AVAILABLE = true;
export function shouldStartWatchSync({ platform, offlineTest, watchServicesAvailable }) { return platform === 'ios' && !offlineTest && watchServicesAvailable; }
