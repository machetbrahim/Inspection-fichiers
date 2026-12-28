import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';

export interface AuthenticatedUser {
  uid: string;
  email: string;
}

export type AuthenticatedRequest = Request & { user?: AuthenticatedUser };

type TokenVerifier = (token: string) => Promise<JWTPayload>;

const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

// jose caches the remote key set and refreshes it when Google rotates keys.
const firebaseJwks = createRemoteJWKSet(new URL(FIREBASE_JWKS_URL));

/**
 * Verify a Firebase Authentication ID token without needing a service
 * account: Google publishes the signing keys, and the token must be issued
 * for this exact Firebase project.
 */
export function createFirebaseTokenVerifier(projectId: string): TokenVerifier {
  return async (token: string) => {
    const { payload } = await jwtVerify(token, firebaseJwks, {
      algorithms: ['RS256'],
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
    });
    return payload;
  };
}

/**
 * Express middleware that only lets verified, signed-in Firebase users
 * through. Fails closed: if no project id is configured, protected routes
 * return 503 instead of silently becoming public.
 */
export function createRequireAuth(options: {
  projectId: string | null;
  verifyToken?: TokenVerifier;
}): RequestHandler {
  const verifyToken =
    options.verifyToken ??
    (options.projectId ? createFirebaseTokenVerifier(options.projectId) : null);

  return async (req: Request, res: Response, next: NextFunction) => {
    if (!verifyToken) {
      return res.status(503).json({
        error: 'Authentication is not configured on the server. Set FIREBASE_PROJECT_ID.',
        code: 'AUTH_NOT_CONFIGURED',
      });
    }

    const header = req.get('authorization') ?? '';
    const match = /^Bearer\s+(.+)$/i.exec(header.trim());
    if (!match) {
      return res.status(401).json({
        error: 'Sign in to use this endpoint.',
        code: 'AUTH_REQUIRED',
      });
    }

    let payload: JWTPayload;
    try {
      payload = await verifyToken(match[1]);
    } catch {
      return res.status(401).json({
        error: 'Your session has expired. Sign in again.',
        code: 'AUTH_INVALID',
      });
    }

    const uid = typeof payload.sub === 'string' ? payload.sub : '';
    const email = typeof payload.email === 'string' ? payload.email : '';
    if (!uid || payload.email_verified !== true) {
      return res.status(403).json({
        error: 'A verified email address is required.',
        code: 'EMAIL_NOT_VERIFIED',
      });
    }

    (req as AuthenticatedRequest).user = { uid, email };
    return next();
  };
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

/**
 * Small in-memory, per-user fixed-window rate limiter. It protects the
 * Gemini quota on a single instance; if the app ever runs on several
 * instances, move the counters to a shared store (Firestore/Redis).
 */
export function createRateLimiter(options: {
  bucket: string;
  limit: number;
  windowMs: number;
  now?: () => number;
}): RequestHandler {
  const buckets = new Map<string, RateLimitBucket>();
  const now = options.now ?? Date.now;

  return (req: Request, res: Response, next: NextFunction) => {
    const uid = (req as AuthenticatedRequest).user?.uid ?? req.ip ?? 'anonymous';
    const key = `${options.bucket}:${uid}`;
    const currentTime = now();

    let entry = buckets.get(key);
    if (!entry || entry.resetAt <= currentTime) {
      entry = { count: 0, resetAt: currentTime + options.windowMs };
      buckets.set(key, entry);
    }

    // Opportunistic cleanup so the map cannot grow without bound.
    if (buckets.size > 10_000) {
      for (const [bucketKey, value] of buckets) {
        if (value.resetAt <= currentTime) buckets.delete(bucketKey);
      }
    }

    entry.count += 1;
    const remaining = Math.max(0, options.limit - entry.count);
    res.setHeader('X-RateLimit-Limit', String(options.limit));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(entry.resetAt / 1000)));

    if (entry.count > options.limit) {
      const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - currentTime) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({
        error: 'Too many requests. Please wait before trying again.',
        code: 'RATE_LIMITED',
        retryAfterSeconds,
      });
    }

    return next();
  };
}
