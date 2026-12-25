// Test helpers: a locally generated RSA key, a fake Google key set and signed ID tokens. Never used by the server.
import crypto from 'node:crypto';

export const CLIENT_ID = 'test-client.apps.googleusercontent.com';

export function makeKey(kid) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' };
  return { kid, publicKey, privateKey, jwk };
}

export function signJwt(claims, key, header = {}) {
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const body = `${enc({ alg: 'RS256', kid: key.kid, typ: 'JWT', ...header })}.${enc(claims)}`;
  const sig = crypto.sign('RSA-SHA256', Buffer.from(body), key.privateKey).toString('base64url');
  return `${body}.${sig}`;
}

export function claimsFor(nowMs, over = {}, sub = 'g-123', name = 'Asha Rao') {
  const t = Math.floor(nowMs / 1000);
  const base = {
    iss: 'https://accounts.google.com', aud: CLIENT_ID, sub, email: `${sub}@example.test`, email_verified: true,
    name, given_name: name.split(' ')[0], picture: `https://lh3.googleusercontent.com/a/${sub}`, iat: t - 10, exp: t + 3600,
  };
  const out = { ...base, ...over };
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out;
}

export function fakeFetch(jwks, headers = {}) {
  const f = async () => {
    f.calls += 1;
    return new Response(JSON.stringify({ keys: jwks }), { status: 200, headers: { 'content-type': 'application/json', ...headers } });
  };
  f.calls = 0;
  return f;
}
