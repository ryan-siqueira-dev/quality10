const REFRESH_INTERVAL_MS = 10_000;

export function startVehicleRefresh(refresh: () => void, isVisible: () => boolean): () => void {
  const interval = setInterval(() => {
    if (isVisible()) refresh();
  }, REFRESH_INTERVAL_MS);
  return () => clearInterval(interval);
}
