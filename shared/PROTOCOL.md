# FingerUnlock Wire Protocol & Cryptographic Specification (`shared/PROTOCOL.md`)

## 1. Overview
FingerUnlock connects three layers without storing the Windows password on the PC hard drive:
1. **Android Biometric Vault (`FingerUnlockApp`)** — stores the Windows password encrypted under Android `SecureStore` and gates access via `BiometricPrompt`.
2. **Windows Push & Auth Service (`FingerUnlockSvc`)** — runs as `LocalSystem`, listens on HTTP port `5599` and connects outbound over WebSocket (`/laptop`) to the Relay Server.
3. **Windows C++ COM Credential Provider (`FingerUnlockCP.dll`)** — loaded by `LogonUI.exe` on the secure desktop; watches `C:\FingerUnlock\unlock.flag` and consumes one-shot DPAPI-sealed `C:\FingerUnlock\cred.bin`.

---

## 2. Cryptographic Handshake (P-256 ECDH + HKDF-SHA256 + AES-256-GCM)

### 2.1 Key Format & Pairing (`POST /pair2`)
- Curve: **NIST P-256** (`secp256r1`).
- Public key encoding: **65-byte uncompressed point** (`0x04 || X (32 bytes) || Y (32 bytes)`), hex-encoded (130 hex chars).
- On first startup, `FingerUnlockSvc` generates a static P-256 keypair and protects its PKCS#8 private key at rest using `ProtectedData.Protect(..., DataProtectionScope.LocalMachine)` in `C:\FingerUnlock\keys.ini`.
- During pairing, the phone sends `phonePub` and receives `pcPub` + `deviceId`.

### 2.2 Per-Unlock Encryption (`POST /challenge` -> `POST /approve`)
1. PC generates a fresh 128-bit random **nonce** (`Guid.NewGuid().ToString("N")`, 32 hex chars), stored in memory as `_pendingNonce`.
2. Phone performs ECDH scalar multiplication with `phonePriv` and `pcPub` to obtain the 32-byte big-endian X coordinate `sharedX`.
   - **Windows .NET 8 Interop Note:** `.NET 8`'s `ECDiffieHellman.DeriveRawSecretAgreement` returns the raw X coordinate in standard **big-endian** NIST SP 800-56A byte order on Windows, matching `@noble/curves` `shared.slice(1)` directly without byte reversal.
3. Key derivation:
   - `aesKey = HKDF-SHA256(ikm = sharedX, salt = UTF8(nonce), info = "FingerUnlock-v1", length = 32)`
4. Authenticated encryption:
   - `iv` = 12 random bytes (`crypto.getRandomBytes(12)`)
   - `aad` = `UTF8(nonce)`
   - `ciphertext || tag` = `AES-256-GCM(aesKey, iv, plaintext = UTF8(password), aad)` where `tag` is 16 bytes.
5. On `/approve`:
   - `FingerUnlockSvc` validates `token`, `nonce`, and request idempotency (`requestId`), derives `aesKey` in RAM, verifies the 16-byte GCM tag, decrypts the UTF-8 password, writes UTF-16LE DPAPI-protected `C:\FingerUnlock\cred.bin`, wipes all key/plaintext buffers (`Array.Clear`), drops `C:\FingerUnlock\unlock.flag`, and burns `_pendingNonce`.

---

## 3. HTTP Endpoints (`FingerUnlockSvc`, Port `5599`)

| Method & Path | Auth | Request Body | Response |
| :--- | :--- | :--- | :--- |
| `POST /info` | `token` | `{ token }` | `{ deviceId, machine, user, locked, paired }` |
| `POST /pair2` | `token` | `{ token, phonePub }` | `{ deviceId, pcPub }` |
| `POST /challenge` | `token` | `{ token }` | `{ nonce }` |
| `POST /approve` | `token` + `nonce` + `requestId` | `{ token, nonce, requestId, iv, ct }` | `200 OK` |
| `POST /deny` | — | `{ nonce }` | `200 OK` |
| `POST /unlock` | `token` (`X-Token` or body) | `{ token, requestId }` | `200 OK` |
| `POST /registerfcm` | `token` | `{ token, fcmToken }` | `{ fcm: true \| false }` |

---

## 4. Relay Server Protocol (`relay/server.js`, Port `5590`)

### 4.1 HTTP Endpoints
- `GET /` — Relay service metadata & active laptop count.
- `GET /health` — `{ status: "ok", activeLaptops }`.
- `GET /status/:deviceId` — `{ deviceId, online, machine, lastPing }`.
- `POST /unlock` — Requires `{ deviceId, token (or X-Token header), requestId? }`. Rejects missing/mismatched tokens with `403`, offline devices with `503`, timeouts (`4s`) with `504`.

### 4.2 WebSocket Messages (`ws://.../laptop`)
- **Laptop -> Relay (`register`):** `{ type: "register", deviceId, token, machine }`
- **Relay -> Laptop (`registered`):** `{ type: "registered", deviceId, status: "online" }`
- **Laptop <-> Relay (`ping` / `pong`):** `{ type: "ping" }` -> `{ type: "pong", timestamp }` (stale timeout: `45s`)
- **Relay -> Laptop (`unlock`):** `{ type: "unlock", deviceId, requestId, token, extra }`
- **Laptop -> Relay (`ack`):** `{ type: "ack", requestId, deviceId }` -> completes pending HTTP `POST /unlock` with `200 OK`.
