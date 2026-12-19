// Issuer keys for the static demo.
// DEMO ONLY: the private key is public in this repository so the demo can sign in the browser.
// In production the private key lives in a server-side HSM and only the public key ships to clients.
export const ISSUER = { name: 'TrueLuxe AI (demo issuer)', kid: 'demo-2026-12' };
export const PUBLIC_JWK = {"kty":"EC","crv":"P-256","x":"2w70v1Js0Ryh0gFu_4VA-oP1DESU23RUTcOEJK-pgqI","y":"bkypKurZD2XReNEFa3ttT5ZtJDTQpPkZnf-ps9D4yKw"};
export const DEMO_PRIVATE_JWK = {"kty":"EC","crv":"P-256","x":"2w70v1Js0Ryh0gFu_4VA-oP1DESU23RUTcOEJK-pgqI","y":"bkypKurZD2XReNEFa3ttT5ZtJDTQpPkZnf-ps9D4yKw","d":"tsdj_Axk-PpNxgncpdO7YB_6zIR3ONszKL2uNFLi_Fk"};
