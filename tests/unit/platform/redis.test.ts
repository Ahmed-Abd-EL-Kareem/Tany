import { describe, it, expect, vi } from 'vitest';
import { checkRedisHealth, createRedisClient, closeRedis } from '@/platform/redis.js';
import type { Redis } from 'ioredis';

describe('Platform / Redis Client & Health Ping', () => {
  it('creates a Redis client with configured options', async () => {
    const client = createRedisClient('redis://localhost:6379', { lazyConnect: true });
    expect(client).toBeDefined();
    expect(client.options.lazyConnect).toBe(true);
    await closeRedis(client);
  });

  it('enables TLS automatically for rediss:// Upstash URLs', async () => {
    const client = createRedisClient('rediss://default:token@just-coral-220106.upstash.io:6379', {
      lazyConnect: true,
    });
    expect(client.options.tls).toBeDefined();
    await closeRedis(client);
  });

  it('reports ok when ping query resolves PONG', async () => {
    const mockClient = {
      status: 'ready',
      ping: vi.fn().mockResolvedValue('PONG'),
      connect: vi.fn(),
      quit: vi.fn().mockResolvedValue('OK'),
      disconnect: vi.fn(),
    } as unknown as Redis;

    const result = await checkRedisHealth(mockClient);

    expect(result.status).toBe('ok');
    expect(typeof result.latencyMs).toBe('number');
    expect(result.error).toBeUndefined();
  });

  it('reports fail when ping response is unexpected', async () => {
    const mockClient = {
      status: 'ready',
      ping: vi.fn().mockResolvedValue('UNEXPECTED'),
      connect: vi.fn(),
    } as unknown as Redis;

    const result = await checkRedisHealth(mockClient);

    expect(result.status).toBe('fail');
    expect(result.error).toContain('Unexpected ping response');
  });

  it('reports fail when ping rejects with an error', async () => {
    const mockClient = {
      status: 'ready',
      ping: vi.fn().mockRejectedValue(new Error('Connection refused')),
      connect: vi.fn(),
    } as unknown as Redis;

    const result = await checkRedisHealth(mockClient);

    expect(result.status).toBe('fail');
    expect(result.error).toContain('Connection refused');
    expect(result.latencyMs).toBeUndefined();
  });

  it('attempts connection before ping if client status is wait', async () => {
    const mockClient = {
      status: 'wait',
      connect: vi.fn().mockResolvedValue(undefined),
      ping: vi.fn().mockResolvedValue('PONG'),
    } as unknown as Redis;

    const result = await checkRedisHealth(mockClient);

    expect(mockClient.connect).toHaveBeenCalledOnce();
    expect(result.status).toBe('ok');
  });
});
