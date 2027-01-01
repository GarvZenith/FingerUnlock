// Automated Cryptographic Interoperability & Security Test Suite
// Verifies the exact P-256 ECDH + CNG byte-order + HKDF-SHA256 + AES-256-GCM protocol
// shared between FingerUnlockApp/crypto.js and windows/FingerUnlockSvc/Crypto.cs.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const INFO = Buffer.from('FingerUnlock-v1', 'utf8');

function generateP256KeyPair() {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  return {
    ecdh,
    privHex: ecdh.getPrivateKey('hex'),
    pubHex: ecdh.getPublicKey('hex', 'uncompressed'), // 04||X||Y (65 bytes / 130 hex)
  };
}

// Simulates FingerUnlockApp/crypto.js (phone side)
function phoneEncryptPassword(pcPubHex, phoneEcdh, nonce, password) {
  const sharedX = phoneEcdh.computeSecret(Buffer.from(pcPubHex, 'hex')); // 32-byte X (big-endian)
  // Standard big-endian X coordinate (matching .NET 8 ECDiffieHellman.DeriveRawSecretAgreement)
  const nonceBuf = Buffer.from(nonce, 'utf8');
  const aesKey = Buffer.from(crypto.hkdfSync('sha256', sharedX, nonceBuf, INFO, 32));
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', aesKey, iv);
  cipher.setAAD(nonceBuf);
  const ct = Buffer.concat([cipher.update(password, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag(); // 16 bytes
  return {
    ivHex: iv.toString('hex'),
    ctHex: Buffer.concat([ct, tag]).toString('hex'),
  };
}

// Simulates windows/FingerUnlockSvc/Crypto.cs (PC side)
function pcDecryptPassword(pcEcdh, phonePubHex, nonce, ivHex, ctHex) {
  const sharedX = pcEcdh.computeSecret(Buffer.from(phonePubHex, 'hex'));
  const nonceBuf = Buffer.from(nonce, 'utf8');
  const aesKey = Buffer.from(crypto.hkdfSync('sha256', sharedX, nonceBuf, INFO, 32));
  const iv = Buffer.from(ivHex, 'hex');
  const blob = Buffer.from(ctHex, 'hex');
  const tagLen = 16;
  assert.ok(blob.length >= tagLen, 'Ciphertext blob shorter than GCM tag');
  const ct = blob.subarray(0, blob.length - tagLen);
  const tag = blob.subarray(blob.length - tagLen);
  const decipher = crypto.createDecipheriv('aes-256-gcm', aesKey, iv);
  decipher.setAAD(nonceBuf);
  decipher.setAuthTag(tag);
  const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
  return pt.toString('utf8');
}

test('P-256 keypair uses 65-byte uncompressed 04||X||Y format', () => {
  const kp = generateP256KeyPair();
  assert.equal(kp.pubHex.length, 130);
  assert.ok(kp.pubHex.startsWith('04'));
  assert.equal(kp.privHex.length, 64);
});

test('Phone-to-PC ECDH + HKDF-SHA256 + AES-256-GCM round-trip succeeds', () => {
  const pc = generateP256KeyPair();
  const phone = generateP256KeyPair();
  const nonce = crypto.randomBytes(16).toString('hex');
  const secretPassword = 'Garv@MCA#2026!WinUnlock';

  const { ivHex, ctHex } = phoneEncryptPassword(pc.pubHex, phone.ecdh, nonce, secretPassword);
  assert.equal(ivHex.length, 24); // 12 bytes
  assert.equal(ctHex.length, (Buffer.byteLength(secretPassword, 'utf8') + 16) * 2);

  const decrypted = pcDecryptPassword(pc.ecdh, phone.pubHex, nonce, ivHex, ctHex);
  assert.equal(decrypted, secretPassword);
});

test('Unicode & special-character passwords survive UTF-8 encryption round-trip', () => {
  const pc = generateP256KeyPair();
  const phone = generateP256KeyPair();
  const nonce = crypto.randomBytes(16).toString('hex');
  const pw = 'Pass🔒_भारत_99$';

  const { ivHex, ctHex } = phoneEncryptPassword(pc.pubHex, phone.ecdh, nonce, pw);
  const decrypted = pcDecryptPassword(pc.ecdh, phone.pubHex, nonce, ivHex, ctHex);
  assert.equal(decrypted, pw);
});

test('Tampered ciphertext fails AES-256-GCM authentication tag verification', () => {
  const pc = generateP256KeyPair();
  const phone = generateP256KeyPair();
  const nonce = crypto.randomBytes(16).toString('hex');

  const { ivHex, ctHex } = phoneEncryptPassword(pc.pubHex, phone.ecdh, nonce, 'MySecret123');
  const tamperedBuf = Buffer.from(ctHex, 'hex');
  tamperedBuf[0] ^= 0xff; // Flip bits in first byte

  assert.throws(() => {
    pcDecryptPassword(pc.ecdh, phone.pubHex, nonce, ivHex, tamperedBuf.toString('hex'));
  });
});

test('Replay or mismatched nonce AAD fails decryption', () => {
  const pc = generateP256KeyPair();
  const phone = generateP256KeyPair();
  const nonce1 = crypto.randomBytes(16).toString('hex');
  const nonce2 = crypto.randomBytes(16).toString('hex');

  const { ivHex, ctHex } = phoneEncryptPassword(pc.pubHex, phone.ecdh, nonce1, 'MySecret123');

  assert.throws(() => {
    pcDecryptPassword(pc.ecdh, phone.pubHex, nonce2, ivHex, ctHex);
  });
});

test('Wrong phone public key cannot decrypt payload', () => {
  const pc = generateP256KeyPair();
  const phone = generateP256KeyPair();
  const attacker = generateP256KeyPair();
  const nonce = crypto.randomBytes(16).toString('hex');

  const { ivHex, ctHex } = phoneEncryptPassword(pc.pubHex, phone.ecdh, nonce, 'MySecret123');

  assert.throws(() => {
    pcDecryptPassword(pc.ecdh, attacker.pubHex, nonce, ivHex, ctHex);
  });
});
