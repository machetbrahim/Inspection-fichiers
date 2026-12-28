import { describe, expect, test } from 'bun:test';
import type { Request, Response } from 'express';
import { createRateLimiter, createRequireAuth, type AuthenticatedRequest } from './apiAuth';

function mockExchange(authorization?: string) {
  const req = {
    ip: '127.0.0.1',
    get: (name: string) => (name.toLowerCase() === 'authorization' ? authorization : undefined),
  } as unknown as AuthenticatedRequest;

  const state: { status: number; body: unknown; headers: Record<string, string> } = {
    status: 200,
    body: null,
    headers: {},
  };
  const res = {
    status(code: number) {
      state.status = code;
      return this;
    },
    json(body: unknown) {
      state.body = body;
      return this;
    },
    setHeader(name: string, value: string) {
      state.headers[name] = value;
      return this;
    },
  } as unknown as Response;

  return { req: req as Request, authReq: req, res, state };
}

describe('createRequireAuth', () => {
  test('rejects requests without a bearer token', async () => {
    const requireAuth = createRequireAuth({
      projectId: 'demo',
      verifyToken: async () => ({ sub: 'u1', email: 'a@example.com', email_verified: true }),
    });
    const { req, res, state } = mockExchange();
    let nextCalled = false;
    await requireAuth(req, res, () => {
      nextCalled = true;
    });
    expect(state.status).toBe(401);
    expect(nextCalled).toBe(false);
  });

  test('rejects invalid tokens', async () => {
    const requireAuth = createRequireAuth({
      projectId: 'demo',
      verifyToken: async () => {
        throw new Error('bad token');
      },
    });
    const { req, res, state } = mockExchange('Bearer nope');
    await requireAuth(req, res, () => {
      throw new Error('next must not be called');
    });
    expect(state.status).toBe(401);
  });

  test('rejects unverified emails', async () => {
    const requireAuth = createRequireAuth({
      projectId: 'demo',
      verifyToken: async () => ({ sub: 'u1', email: 'a@example.com', email_verified: false }),
    });
    const { req, res, state } = mockExchange('Bearer token');
    await requireAuth(req, res, () => {
      throw new Error('next must not be called');
    });
    expect(state.status).toBe(403);
  });

  test('accepts a verified user and attaches it to the request', async () => {
    const requireAuth = createRequireAuth({
      projectId: 'demo',
      verifyToken: async () => ({ sub: 'u1', email: 'a@example.com', email_verified: true }),
    });
    const { req, authReq, res } = mockExchange('Bearer token');
    let nextCalled = false;
    await requireAuth(req, res, () => {
      nextCalled = true;
    });
    expect(nextCalled).toBe(true);
    expect(authReq.user).toEqual({ uid: 'u1', email: 'a@example.com' });
  });

  test('fails closed when no project id is configured', async () => {
    const requireAuth = createRequireAuth({ projectId: null });
    const { req, res, state } = mockExchange('Bearer token');
    await requireAuth(req, res, () => {
      throw new Error('next must not be called');
    });
    expect(state.status).toBe(503);
  });
});

describe('createRateLimiter', () => {
  test('allows up to the limit, then returns 429 with Retry-After', async () => {
    let currentTime = 1_000_000;
    const limiter = createRateLimiter({
      bucket: 'test',
      limit: 2,
      windowMs: 60_000,
      now: () => currentTime,
    });

    for (let i = 0; i < 2; i += 1) {
      const { req, authReq, res } = mockExchange();
      authReq.user = { uid: 'u1', email: 'a@example.com' };
      let nextCalled = false;
      await limiter(req, res, () => {
        nextCalled = true;
      });
      expect(nextCalled).toBe(true);
    }

    const blocked = mockExchange();
    blocked.authReq.user = { uid: 'u1', email: 'a@example.com' };
    await limiter(blocked.req, blocked.res, () => {
      throw new Error('next must not be called');
    });
    expect(blocked.state.status).toBe(429);
    expect(blocked.state.headers['Retry-After']).toBe('60');

    // A different user has their own bucket.
    const other = mockExchange();
    other.authReq.user = { uid: 'u2', email: 'b@example.com' };
    let otherNext = false;
    await limiter(other.req, other.res, () => {
      otherNext = true;
    });
    expect(otherNext).toBe(true);

    // After the window passes, the first user can call again.
    currentTime += 60_001;
    const later = mockExchange();
    later.authReq.user = { uid: 'u1', email: 'a@example.com' };
    let laterNext = false;
    await limiter(later.req, later.res, () => {
      laterNext = true;
    });
    expect(laterNext).toBe(true);
  });
});
