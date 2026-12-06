import { describe, expect, it, vi } from 'vitest';
import { AuthError } from './errors.js';
import { createGoogleOAuth } from './google-oauth.js';

const config = {
  clientId: 'client-id',
  clientSecret: 'client-secret',
  redirectUri: 'https://yourautoqa.app/api/auth/google/callback',
};

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// Un `fetch` falso que responde según la URL: estos tests NUNCA hablan con Google de verdad.
const fakeFetch = (handlers: Record<string, () => Response>) =>
  vi.fn(async (url: string | URL | Request) => {
    const handler = handlers[String(url)];
    if (!handler) throw new Error(`unexpected request to ${String(url)}`);
    return handler();
  });

const goodUserinfo = {
  sub: '1234567890',
  email: 'ana@gmail.com',
  email_verified: true,
  name: 'Ana Pérez',
  picture: 'https://lh3.example/a.png',
};

describe('createGoogleOAuth', () => {
  it('authorizeUrl pide solo identidad (openid, email, profile) y deja elegir cuenta', () => {
    const url = new URL(createGoogleOAuth(config, fakeFetch({})).authorizeUrl('abc'));
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'client-id',
      redirect_uri: config.redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state: 'abc',
      prompt: 'select_account',
    });
  });

  it('fetchProfile cambia el código por un token y lee el perfil', async () => {
    const fetchFake = fakeFetch({
      [TOKEN_URL]: () => json({ access_token: 'tok' }),
      [USERINFO_URL]: () => json(goodUserinfo),
    });

    const profile = await createGoogleOAuth(config, fetchFake).fetchProfile('the-code');

    expect(profile).toEqual({
      provider: 'google',
      providerAccountId: '1234567890',
      email: 'ana@gmail.com',
      emailVerified: true,
      displayName: 'Ana Pérez',
      avatarUrl: 'https://lh3.example/a.png',
    });

    // Google espera el cuerpo como formulario (no JSON). El token solo viaja en la cabecera.
    const [tokenUrl, tokenInit] = fetchFake.mock.calls[0] as unknown as [string, RequestInit];
    expect(tokenUrl).toBe(TOKEN_URL);
    expect(tokenInit.method).toBe('POST');
    expect((tokenInit.headers as Record<string, string>)['Content-Type']).toBe(
      'application/x-www-form-urlencoded',
    );
    expect(Object.fromEntries(new URLSearchParams(tokenInit.body as string))).toEqual({
      grant_type: 'authorization_code',
      code: 'the-code',
      client_id: 'client-id',
      client_secret: 'client-secret',
      redirect_uri: config.redirectUri,
    });
    const [, infoInit] = fetchFake.mock.calls[1] as unknown as [string, RequestInit];
    expect((infoInit.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('un correo que Google no ha verificado se marca como no verificado', async () => {
    const fetchFake = fakeFetch({
      [TOKEN_URL]: () => json({ access_token: 'tok' }),
      [USERINFO_URL]: () => json({ ...goodUserinfo, email_verified: false }),
    });
    const profile = await createGoogleOAuth(config, fetchFake).fetchProfile('c');
    expect(profile.emailVerified).toBe(false);
  });

  it('si Google no dice si el correo está verificado, NO se da por verificado', async () => {
    const withoutFlag: Record<string, unknown> = { ...goodUserinfo };
    delete withoutFlag.email_verified;
    const fetchFake = fakeFetch({
      [TOKEN_URL]: () => json({ access_token: 'tok' }),
      [USERINFO_URL]: () => json(withoutFlag),
    });
    const profile = await createGoogleOAuth(config, fetchFake).fetchProfile('c');
    expect(profile.emailVerified).toBe(false);
  });

  it('sin nombre usa el correo, y sin foto ni correo el perfil sigue siendo válido', async () => {
    const fetchFake = fakeFetch({
      [TOKEN_URL]: () => json({ access_token: 'tok' }),
      [USERINFO_URL]: () => json({ sub: '1', email: 'ana@gmail.com', email_verified: true }),
    });
    const profile = await createGoogleOAuth(config, fetchFake).fetchProfile('c');
    expect(profile).toMatchObject({ displayName: 'ana@gmail.com', avatarUrl: null });

    const bare = fakeFetch({
      [TOKEN_URL]: () => json({ access_token: 'tok' }),
      [USERINFO_URL]: () => json({ sub: '1' }),
    });
    expect(await createGoogleOAuth(config, bare).fetchProfile('c')).toMatchObject({
      email: '',
      emailVerified: false,
      displayName: 'Google user',
    });
  });

  it('un código rechazado por Google es un AuthError sin filtrar el secreto', async () => {
    const fetchFake = fakeFetch({
      [TOKEN_URL]: () => json({ error: 'invalid_grant' }, 400),
    });
    const attempt = createGoogleOAuth(config, fetchFake).fetchProfile('bad');
    await expect(attempt).rejects.toBeInstanceOf(AuthError);
    await expect(attempt).rejects.not.toThrow(/client-secret/);
  });

  it('un fallo de red, un perfil sin identificador o sin token también es un AuthError', async () => {
    const down = vi.fn(async () => {
      throw new Error('ECONNRESET');
    });
    await expect(createGoogleOAuth(config, down).fetchProfile('c')).rejects.toBeInstanceOf(
      AuthError,
    );

    const noSub = fakeFetch({
      [TOKEN_URL]: () => json({ access_token: 'tok' }),
      [USERINFO_URL]: () => json({ email: 'ana@gmail.com' }),
    });
    await expect(createGoogleOAuth(config, noSub).fetchProfile('c')).rejects.toBeInstanceOf(
      AuthError,
    );

    const noToken = fakeFetch({ [TOKEN_URL]: () => json({}) });
    await expect(createGoogleOAuth(config, noToken).fetchProfile('c')).rejects.toBeInstanceOf(
      AuthError,
    );
  });
});
