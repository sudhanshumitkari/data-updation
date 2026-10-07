/**
 * Application feature flags.
 * Keep new or experimental modules isolated behind flags.
 */

// Master feature flag for Flow Forecast (default false / off)
// Can be toggled on via VITE_FLOW_FORECAST_ENABLED=true or localStorage 'flow_forecast_enabled'
export const FLOW_FORECAST_ENABLED: boolean = (() => {
  if (typeof window !== 'undefined') {
    const localOverride = localStorage.getItem('flow_forecast_enabled');
    if (localOverride !== null) {
      return localOverride === 'true' || localOverride === '1';
    }
  }
  return (import.meta as any).env?.VITE_FLOW_FORECAST_ENABLED === 'true' || false;
})();

