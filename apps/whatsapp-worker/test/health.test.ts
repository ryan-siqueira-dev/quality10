import { afterEach, describe, expect, it } from 'vitest';
import { startHealthServer, type HealthServerHandle } from '../src/health.js';

describe('worker health endpoint', () => {
  let server: HealthServerHandle | null = null;

  afterEach(async () => {
    await server?.close();
    server = null;
  });

  it('reports liveness independently from the simulator', async () => {
    server = await startHealthServer({ host: '127.0.0.1', port: 0 });

    const response = await fetch(`http://127.0.0.1:${server.port}/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
  });

  it('does not expose other routes', async () => {
    server = await startHealthServer({ host: '127.0.0.1', port: 0 });

    const response = await fetch(`http://127.0.0.1:${server.port}/simulate/incoming`);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'not_found' });
  });
});
