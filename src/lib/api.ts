import { auth } from './firebase';

/**
 * fetch() for protected API routes: attaches the signed-in user's Firebase
 * ID token, and retries once with a force-refreshed token if the server
 * says the session expired.
 */
export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const attempt = async (forceRefresh: boolean): Promise<Response> => {
    const user = auth.currentUser;
    if (!user) {
      throw new Error('You must be signed in to do that.');
    }
    const token = await user.getIdToken(forceRefresh);
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${token}`);
    return fetch(input, { ...init, headers });
  };

  const response = await attempt(false);
  if (response.status !== 401) return response;
  return attempt(true);
}
