// Signed, offline-verifiable certificates (ECDSA P-256 over the canonical JSON payload).
// The QR code carries the whole certificate, so verification needs no server and no blockchain:
// anyone can check the signature against the issuer's public key.
import { ISSUER, PUBLIC_JWK, DEMO_PRIVATE_JWK } from './keys.js?v=20261224a';

const ALG = { name: 'ECDSA', namedCurve: 'P-256' };
const SIG = { name: 'ECDSA', hash: 'SHA-256' };
const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const utf8b64u = (str) => b64u(enc.encode(str));
const b64uUtf8 = (s) => new TextDecoder().decode(unb64u(s));

function canonical(o) {
  if (Array.isArray(o)) return '[' + o.map(canonical).join(',') + ']';
  if (o && typeof o === 'object') return '{' + Object.keys(o).sort().map((k) => JSON.stringify(k) + ':' + canonical(o[k])).join(',') + '}';
  return JSON.stringify(o);
}

export async function sha256hex(str) {
  const h = await crypto.subtle.digest('SHA-256', enc.encode(str));
  return Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function issue(fields) {
  const payload = { v: 1, iss: ISSUER.name, kid: ISSUER.kid, issued: new Date().toISOString(), ...fields };
  const key = await crypto.subtle.importKey('jwk', DEMO_PRIVATE_JWK, ALG, false, ['sign']);
  const body = canonical(payload);
  const sig = await crypto.subtle.sign(SIG, key, enc.encode(body));
  return { payload, token: utf8b64u(body) + '.' + b64u(sig) };
}

export async function verify(token) {
  try {
    const [p, s] = token.trim().split('.');
    const body = b64uUtf8(p);
    const payload = JSON.parse(body);
    const key = await crypto.subtle.importKey('jwk', PUBLIC_JWK, ALG, false, ['verify']);
    const ok = await crypto.subtle.verify(SIG, key, unb64u(s), enc.encode(canonical(payload)));
    return { ok, payload };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

// Re-encode a payload with the original signature: used by the "tamper" demo button.
export function tamper(token, edit) {
  const [p, s] = token.split('.');
  const payload = JSON.parse(b64uUtf8(p));
  edit(payload);
  return utf8b64u(canonical(payload)) + '.' + s;
}
