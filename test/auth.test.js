import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import {
  verifyGoogleIdToken, createKeyStore, maxAgeSeconds, AuthError, parseCookies, sessionCookie, clearCookie, sameOrigin,
  cleanDisplayName, createLimiter, hashToken, newSessionToken,
} from '../server/auth.js';
import { signJwt, makeKey, fakeFetch, CLIENT_ID, claimsFor } from './jwt-helpers.js';

const NOW = 1_800_000_000_000;
const now = () => NOW;
const key = makeKey('k1');
const other = makeKey('k1'); // same key id, different key: a forged signature

function store(extra = {}) {
  const f = fakeFetch([key.jwk], { 'cache-control': 'public, max-age=1000, must-revalidate' });
  return { f, ks: createKeyStore({ url: 'https://keys.test/certs', fetchImpl: f, now: extra.now || now }) };
}
async function refused(token, opts = {}) {
  const { ks } = store();
  try {
    await verifyGoogleIdToken(token, { clientId: CLIENT_ID, keyStore: ks, now, ...opts });
  } catch (e) {
    expect(e).toBeInstanceOf(AuthError);
    return e;
  }
  throw new Error('expected the token to be refused');
}

describe('Google ID token verification', () => {
  it('accepts a valid token and returns its claims', async () => {
    const { ks } = store();
    const c = await verifyGoogleIdToken(signJwt(claimsFor(NOW), key), { clientId: CLIENT_ID, keyStore: ks, now });
    expect(c).toMatchObject({ sub: 'g-123', email_verified: true, aud: CLIENT_ID });
  });
  it('accepts both Google issuer spellings', async () => {
    const { ks } = store();
    const c = await verifyGoogleIdToken(signJwt(claimsFor(NOW, { iss: 'accounts.google.com' }), key), { clientId: CLIENT_ID, keyStore: ks, now });
    expect(c.iss).toBe('accounts.google.com');
  });
  it('refuses the wrong audience', async () => {
    expect((await refused(signJwt(claimsFor(NOW, { aud: 'someone-else.apps.googleusercontent.com' }), key))).reason).toMatch(/different app/);
    expect((await refused(signJwt(claimsFor(NOW, { aud: [CLIENT_ID] }), key))).status).toBe(401);
  });
  it('refuses the wrong issuer', async () => {
    expect((await refused(signJwt(claimsFor(NOW, { iss: 'https://evil.example' }), key))).reason).toMatch(/not issued by Google/);
  });
  it('refuses an expired token, but allows 60 s of clock skew', async () => {
    const t = Math.floor(NOW / 1000);
    expect((await refused(signJwt(claimsFor(NOW, { exp: t - 61, iat: t - 3700 }), key))).reason).toMatch(/expired/);
    const { ks } = store();
    await expect(verifyGoogleIdToken(signJwt(claimsFor(NOW, { exp: t - 30 }), key), { clientId: CLIENT_ID, keyStore: ks, now })).resolves.toBeTruthy();
    expect((await refused(signJwt(claimsFor(NOW, { iat: t + 120 }), key))).reason).toMatch(/not valid yet/);
    expect((await refused(signJwt(claimsFor(NOW, { exp: undefined }), key))).reason).toMatch(/expired/);
  });
  it('refuses a bad signature and a tampered payload', async () => {
    expect((await refused(signJwt(claimsFor(NOW), other))).reason).toMatch(/signature/);
    const [h, , s] = signJwt(claimsFor(NOW), key).split('.');
    const forged = Buffer.from(JSON.stringify(claimsFor(NOW, { sub: 'admin' }))).toString('base64url');
    expect((await refused(`${h}.${forged}.${s}`)).reason).toMatch(/signature/);
  });
  it('refuses alg none and HS256 signed with the public key', async () => {
    const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const none = `${enc({ alg: 'none', kid: 'k1' })}.${enc(claimsFor(NOW))}.`;
    expect((await refused(none)).reason).toMatch(/algorithm/);
    const hp = `${enc({ alg: 'HS256', kid: 'k1' })}.${enc(claimsFor(NOW))}`;
    const pem = key.publicKey.export({ type: 'spki', format: 'pem' });
    const hs = `${hp}.${crypto.createHmac('sha256', pem).update(hp).digest('base64url')}`;
    expect((await refused(hs)).reason).toMatch(/algorithm/);
  });
  it('refuses an unverified email, a missing subject, an unknown key and junk', async () => {
    expect((await refused(signJwt(claimsFor(NOW, { email_verified: false }), key))).reason).toMatch(/verified email/);
    expect((await refused(signJwt(claimsFor(NOW, { sub: '' }), key))).reason).toMatch(/account id/);
    expect((await refused(signJwt(claimsFor(NOW), makeKey('k9')))).reason).toMatch(/does not list/);
    expect((await refused('not-a-jwt')).reason).toMatch(/malformed/);
    expect((await refused('a.b.c')).reason).toMatch(/malformed/);
    expect((await refused('')).status).toBe(400);
    expect((await refused('x'.repeat(5000))).status).toBe(400);
    expect((await refused(signJwt(claimsFor(NOW), key), { clientId: '' })).status).toBe(404);
  });
});

describe('Google key set cache', () => {
  it('fetches once while Cache-Control says the keys are fresh, then again after', async () => {
    let t = NOW;
    const { f, ks } = store({ now: () => t });
    const tok = signJwt(claimsFor(NOW), key);
    const v = () => verifyGoogleIdToken(tok, { clientId: CLIENT_ID, keyStore: ks, now: () => NOW });
    await v(); await v(); await v();
    expect(f.calls).toBe(1);
    t += 999_000;
    await v();
    expect(f.calls).toBe(1);
    t += 2_000; // past max-age=1000
    await v();
    expect(f.calls).toBe(2);
  });
  it('an unknown key id refetches at most once a minute (rotation)', async () => {
    let t = NOW;
    const { f, ks } = store({ now: () => t });
    expect(await ks.get('k1')).toBeTruthy();
    expect(await ks.get('nope')).toBe(null);
    expect(f.calls).toBe(1); // fetched just now: no second fetch
    t += 61_000;
    expect(await ks.get('nope')).toBe(null);
    expect(f.calls).toBe(2);
  });
  it('Google unreachable is a 503, not a refusal', async () => {
    const ks = createKeyStore({ url: 'https://keys.test/certs', fetchImpl: async () => { throw new Error('offline'); }, now });
    const e = await verifyGoogleIdToken(signJwt(claimsFor(NOW), key), { clientId: CLIENT_ID, keyStore: ks, now }).catch((x) => x);
    expect(e.status).toBe(503);
  });
  it('reads max-age and clamps it', () => {
    expect(maxAgeSeconds('public, max-age=19876, must-revalidate, no-transform')).toBe(19876);
    expect(maxAgeSeconds('')).toBe(3600);
    expect(maxAgeSeconds('max-age=5')).toBe(60);
    expect(maxAgeSeconds('max-age=999999')).toBe(86400);
  });
});

describe('session cookie and origin checks', () => {
  it('the cookie is httpOnly, Secure, SameSite=Lax, 30 days; only a sha256 of the token is stored', () => {
    const tok = newSessionToken();
    expect(Buffer.from(tok, 'base64url')).toHaveLength(32);
    const c = sessionCookie(tok);
    expect(c).toBe(`folonomy_session=${tok}; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=2592000`);
    expect(sessionCookie(tok, { secure: false })).not.toMatch(/Secure/);
    expect(clearCookie()).toMatch(/Max-Age=0/);
    expect(hashToken(tok)).toMatch(/^[a-f0-9]{64}$/);
    expect(hashToken(tok)).not.toContain(tok);
    expect(parseCookies(`a=1; folonomy_session=${tok}; b=2`).folonomy_session).toBe(tok);
  });
  it('same-origin: no Origin, or an Origin whose host is the Host / X-Forwarded-Host', () => {
    const r = (headers) => ({ headers });
    expect(sameOrigin(r({ host: 'x.test' }))).toBe(true);
    expect(sameOrigin(r({ host: 'x.test', origin: 'https://x.test' }))).toBe(true);
    expect(sameOrigin(r({ host: '127.0.0.1:8787', 'x-forwarded-host': 'game.example', origin: 'https://game.example' }))).toBe(true);
    expect(sameOrigin(r({ host: 'x.test', origin: 'https://evil.example' }))).toBe(false);
    expect(sameOrigin(r({ host: 'x.test', origin: 'null' }))).toBe(false);
  });
});

describe('display names', () => {
  it('cleans, limits to 24, allows letters in any script', () => {
    expect(cleanDisplayName('  Asha   Rao ')).toEqual({ name: 'Asha Rao' });
    expect(cleanDisplayName('आशा')).toEqual({ name: 'आशा' });
    expect(cleanDisplayName("D'Souza_99.x-y")).toEqual({ name: "D'Souza_99.x-y" });
    expect(cleanDisplayName('<Bo>')).toEqual({ name: 'Bo' });
    expect(cleanDisplayName('<b>Bo</b>').error).toMatch(/letters/);
    expect(cleanDisplayName('x'.repeat(24)).name).toHaveLength(24);
    expect(cleanDisplayName('x'.repeat(25)).error).toMatch(/24/);
    expect(cleanDisplayName('   ').error).toBeTruthy();
    expect(cleanDisplayName('a@b.com').error).toMatch(/letters/);
    expect(cleanDisplayName('...').error).toMatch(/letter or number/);
    expect(cleanDisplayName('a\u0000b')).toEqual({ name: 'ab' });
  });
});

describe('rate limiter', () => {
  it('allows max per window per key', () => {
    let t = 0;
    const l = createLimiter({ max: 2, windowMs: 1000, now: () => t });
    expect([l.take('ip'), l.take('ip'), l.take('ip'), l.take('other')]).toEqual([true, true, false, true]);
    t = 1001;
    expect(l.take('ip')).toBe(true);
  });
});
