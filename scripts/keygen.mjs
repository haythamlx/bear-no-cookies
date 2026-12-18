// Creates the Ed25519 key pair that signs rule packs.
//   node scripts/keygen.mjs [keys/rule-pack-signing.pem]
// Prints the public key to paste into src/shared/config.js (RULE_PACK_PUBLIC_KEY).
// Keep the private key out of git (keys/ is in .gitignore) and back it up somewhere safe:
// without it you cannot ship rule updates to installed copies.
import { generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const file = process.argv[2] || 'keys/rule-pack-signing.pem';
if (existsSync(file)) {
  console.error(`${file} already exists; refusing to overwrite it.`);
  process.exit(1);
}
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
const raw = Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url').toString('base64');
console.log(`Private key written to ${file}`);
console.log(`Public key (RULE_PACK_PUBLIC_KEY): ${raw}`);
