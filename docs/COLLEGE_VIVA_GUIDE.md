# FingerUnlock — College Mini Project Viva & Demonstration Guide (BMC353)

## 1. Quick Verification Commands
Run inside `e:\Project\CollegeMiniProjectWF`:

1. **Run Automated Test Suite (15 tests — Crypto, Relay, Demo, Packaging):**
   ```powershell
   npm test
   ```
2. **Launch Safe Live Viva Simulator (works on any Lab PC without Admin rights):**
   ```powershell
   npm run demo
   ```
   Open `http://127.0.0.1:5595` in Chrome/Edge to demonstrate:
   - One-time QR/ECDH P-256 pairing (`pcPub` <-> `phonePub`)
   - Workstation Lock (`Win+L`) & 128-bit Nonce generation
   - Phone `BiometricPrompt` approval -> HKDF-SHA256 + AES-256-GCM encryption
   - Tampered ciphertext rejection (MITM attack simulation -> `403 DENIED`)
   - Relay Server WebSocket command routing & acknowledgment

3. **Run Standalone Relay Server or Windows Companion:**
   ```powershell
   npm run relay
   node windows\FingerUnlockDesktop\desktop_app.js
   ```

---

## 2. Live Hardware Demo (Own Laptop + Android Phone)
1. Install `windows\installer\setup.bat` (Run as Administrator) and `windows\installer\install_boot_bridge.ps1` (for boot-time Railway & `[M]` readiness).
2. Install `FingerUnlockApp\FingerUnlock.apk` on your Android phone(s) and allow Notifications + Display over other apps.
3. Open Companion (`http://127.0.0.1:5598`), enter your Windows password in the app, and scan the QR code.
4. Press `Win + L` (or restart to cold-boot logon) -> unlock via card tap, lock notification, Quick Settings tile, or pressing `M` on the logon screen.

---

## 3. Anticipated Viva Questions & Answers

**Q1. Why can't a normal Python or Node script just type the Windows password on the lock screen?**  
Windows runs the lock and logon screens inside an isolated **Secure Desktop (`Winlogon` / `LogonUI.exe`)** where user-session `SendInput` keystroke injection is blocked by OS security policy. Therefore, `FingerUnlock` implements a Microsoft-supported **C++ COM Credential Provider (`ICredentialProvider` + `ICredentialProviderFilter`)** (`FingerUnlockCP.dll`) loaded directly by `LogonUI.exe`.

**Q2. Why do you split the Windows side into a C# Service, C++ DLL, and Node Boot Bridge?**  
Credential Provider DLLs are ephemeral COM objects loaded inside `LogonUI.exe` with restricted networking capabilities. Moving networking, push alerts, HTTP `:5599`, and ECDH cryptography into a persistent `LocalSystem` Windows Service (`FingerUnlockSvc.exe`) keeps the COM DLL minimal and stable. Meanwhile, `desktop_app.js` runs as a `SYSTEM` boot task (`FingerUnlockDesktopBridge`) on signed `node.exe` to generate offline QR codes, watch `trigger.flag`, and proxy encrypted requests (`/pair2`, `/challenge`, `/approve`) over a sleep/wake-resilient WSS bridge to Railway Cloud.

**Q3. How is the Windows password protected if someone steals the laptop?**  
The Windows password is **never stored on the PC disk** (`config.ini` password field stays empty). It lives only inside the phone's hardware-backed `SecureStore` gated by `BiometricPrompt`. On each unlock, the phone encrypts it using **P-256 ECDH + HKDF-SHA256 (salted with a one-time nonce) + AES-256-GCM**, and the PC decrypts it in RAM, hands it to `FingerUnlockCP.dll` via one-shot `LocalMachine` DPAPI (`cred.bin`) which `LogonUI` consumes and deletes immediately, and zeroes memory.

**Q4. Did you face any cross-platform cryptography endianness issues?**  
Yes. `.NET 8`'s `ECDiffieHellman.DeriveRawSecretAgreement` on Windows returns the raw P-256 shared X-coordinate in **standard big-endian NIST SP 800-56A order**, matching `@noble/curves` (`crypto.js`) and Android JCA `KeyAgreement` directly. Removing an erroneous byte-reversal from `crypto.js` resolved AES-GCM authentication tag verification across all platforms.

**Q5. How do you prevent replay and tampering attacks?**  
Every lock/challenge generates a fresh 128-bit random `nonce` (`_pendingNonce`) bound into both the **HKDF salt** and **AES-256-GCM Additional Authenticated Data (AAD)**, paired with `requestId` deduplication (`RelayClient.IsNewRequest`). Modifying even 1 bit of ciphertext, nonce, or key fails the 16-byte GCM tag, and consumed nonces are burned immediately.

**Q6. How does FingerUnlock work across different cities over Mobile Data without port forwarding?**  
A Node.js HTTP + WebSocket Relay Server (`relay/server.js`) is deployed on **Railway** (`https://relay-production-c3358010.up.railway.app`). The laptop's `FingerUnlockDesktopBridge` maintains an outbound WSS connection (`/laptop`), and the phone communicates with Railway over HTTPS. Because `/pair2`, `/challenge`, and `/approve` are end-to-end encrypted (`AES-256-GCM`), the cloud relay never sees plaintext passwords.

**Q7. How does `[M]` key press on the Windows lock screen open the Android fingerprint overlay?**  
Pressing `M` in `FingerUnlockCP.dll` writes `C:\FingerUnlock\trigger.flag`. `desktop_app.js` detects it and serves `POST /trigger-check` (and forwards to Railway `/trigger`). On Android, a native Kotlin `TriggerMonitor` background poller detects the trigger every `900ms` and launches `TransparentAuthActivity` (`BiometricPrompt`) — with an automatic `WindowManager` `TYPE_APPLICATION_OVERLAY` floating card fallback if OEM Android policies (like ColorOS `BackgroundActivityStartControllerExtImpl`) block silent background activity starts.

**Q8. Why didn't you modify `FingerUnlockCP.dll` at runtime on Windows 11 with Smart App Control enabled?**  
Windows 11 **Smart App Control** (`VerifiedAndReputablePolicyState = 1`) blocks loading newly compiled unsigned DLLs (`err=4551`) inside protected logon processes (`LogonUI.exe`). Retaining the trusted `427,520`-byte `FingerUnlockCP.dll` and placing new cloud/QR/bridge logic in signed `node.exe` (`desktop_app.js`) obeys OS security policies without bypassing them.
