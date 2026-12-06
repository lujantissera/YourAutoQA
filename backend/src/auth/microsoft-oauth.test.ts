import { describe, expect, it, vi } from 'vitest';
import { createMicrosoftOAuth, mapMicrosoftProfile } from './microsoft-oauth.js';

const config = {
  clientId: 'client-id',
  clientSecret: 'client-secret',
  redirectUri: 'https://yourautoqa.app/api/auth/microsoft/callback',
  tenant: 'common',
};

const tokenUrl = (tenant: string) =>
  `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`;
const USERINFO_URL = 'https://graph.microsoft.com/oidc/userinfo';

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// Un `fetch` falso que responde según la URL: estos tests NUNCA hablan con Microsoft de verdad.
const fakeFetch = (handlers: Record<string, () => Response>) =>
  vi.fn(async (url: string | URL | Request) => {
    const handler = handlers[String(url)];
    if (!handler) throw new Error(`unexpected request to ${String(url)}`);
    return handler();
  });

describe('createMicrosoftOAuth', () => {
  it('authorizeUrl usa el tenant configurado y pide solo identidad', () => {
    const url = new URL(createMicrosoftOAuth(config, fakeFetch({})).authorizeUrl('abc'));
    expect(url.origin + url.pathname).toBe(
      'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'client-id',
      redirect_uri: config.redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state: 'abc',
      prompt: 'select_account',
    });
  });

  it('con un tenant concreto (la empresa) las direcciones lo llevan', () => {
    const tenant = 'contoso.onmicrosoft.com';
    const url = new URL(
      createMicrosoftOAuth({ ...config, tenant }, fakeFetch({})).authorizeUrl('s'),
    );
    expect(url.pathname).toBe(`/${tenant}/oauth2/v2.0/authorize`);
  });

  it('fetchProfile cambia el código por un token en el tenant y lee el perfil de Graph', async () => {
    const fetchFake = fakeFetch({
      [tokenUrl('common')]: () => json({ access_token: 'tok' }),
      [USERINFO_URL]: () => json({ sub: 'abc', name: 'Ana Pérez', email: 'ana@contoso.com' }),
    });

    const profile = await createMicrosoftOAuth(config, fetchFake).fetchProfile('the-code');

    expect(profile).toEqual({
      provider: 'microsoft',
      providerAccountId: 'abc',
      email: 'ana@contoso.com',
      emailVerified: false,
      displayName: 'Ana Pérez',
      avatarUrl: null,
    });
    const [, tokenInit] = fetchFake.mock.calls[0] as unknown as [string, RequestInit];
    expect(Object.fromEntries(new URLSearchParams(tokenInit.body as string))).toMatchObject({
      grant_type: 'authorization_code',
      code: 'the-code',
      client_secret: 'client-secret',
    });
    const [, infoInit] = fetchFake.mock.calls[1] as unknown as [string, RequestInit];
    expect((infoInit.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('un perfil sin identificador de cuenta es un fallo de login', async () => {
    const fetchFake = fakeFetch({
      [tokenUrl('common')]: () => json({ access_token: 'tok' }),
      [USERINFO_URL]: () => json({ email: 'ana@contoso.com' }),
    });
    await expect(createMicrosoftOAuth(config, fetchFake).fetchProfile('c')).rejects.toMatchObject({
      kind: 'login_failed',
    });
  });
});

// Qué hay que decidir al traducir lo que devuelve Microsoft a nuestro perfil. La parte delicada es
// el correo: Microsoft NO garantiza que el campo `email` sea de esa persona (vulnerabilidad nOAuth),
// así que NUNCA puede contar como verificado, ni siquiera si la respuesta dice lo contrario.
describe('mapMicrosoftProfile', () => {
  it('traduce una cuenta normal', () => {
    expect(
      mapMicrosoftProfile({ sub: 'abc', name: 'Ana Pérez', email: 'ana@contoso.com' }),
    ).toEqual({
      provider: 'microsoft',
      providerAccountId: 'abc',
      email: 'ana@contoso.com',
      emailVerified: false,
      displayName: 'Ana Pérez',
      avatarUrl: null,
    });
  });

  it('el correo NUNCA se da por verificado, aunque la respuesta lo afirme', () => {
    const profile = mapMicrosoftProfile({
      sub: 'abc',
      email: 'lujan@x.com',
      email_verified: true,
    });
    expect(profile?.emailVerified).toBe(false);
  });

  it('sin identificador de cuenta (sub) no hay perfil', () => {
    expect(mapMicrosoftProfile({ name: 'Ana', email: 'ana@contoso.com' })).toBeNull();
    expect(mapMicrosoftProfile({ sub: '  ', name: 'Ana' })).toBeNull();
  });

  it('sin correo el perfil se crea con correo vacío y usa el nombre', () => {
    expect(mapMicrosoftProfile({ sub: 'abc', name: 'Ana Pérez' })).toMatchObject({
      email: '',
      displayName: 'Ana Pérez',
    });
  });

  it('sin nombre usa el correo, y sin ninguno de los dos "Microsoft user"', () => {
    expect(mapMicrosoftProfile({ sub: 'abc', email: 'ana@contoso.com' })?.displayName).toBe(
      'ana@contoso.com',
    );
    expect(mapMicrosoftProfile({ sub: 'abc' })?.displayName).toBe('Microsoft user');
  });

  it('la foto no se usa: la dirección de Graph exige el token y no se puede mostrar sin él', () => {
    const profile = mapMicrosoftProfile({ sub: 'abc', picture: 'https://graph.microsoft.com/x' });
    expect(profile?.avatarUrl).toBeNull();
  });
});
