import { afterEach, describe, expect, it, vi } from 'vitest';
import { startVehicleRefresh } from './vehicle-refresh';

afterEach(() => vi.useRealTimers());

describe('atualização automática de veículos', () => {
  it('atualiza periodicamente apenas enquanto a aba está visível e encerra ao desmontar', () => {
    vi.useFakeTimers();
    const refresh = vi.fn();
    let visible = true;
    const stop = startVehicleRefresh(refresh, () => visible);
    vi.advanceTimersByTime(10_000);
    expect(refresh).toHaveBeenCalledTimes(1);
    visible = false;
    vi.advanceTimersByTime(20_000);
    expect(refresh).toHaveBeenCalledTimes(1);
    visible = true;
    vi.advanceTimersByTime(10_000);
    expect(refresh).toHaveBeenCalledTimes(2);
    stop();
    vi.advanceTimersByTime(20_000);
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});
