# FingerUnlock

Unlock a Windows laptop from an Android phone using the phone's fingerprint —
"Google-prompt" style: lock the PC and your phone gets a **Yes/No** notification;
tap Yes, scan your fingerprint, and the laptop unlocks — over LAN or, via
Tailscale, from anywhere on the internet.

---

## 🚀 Easy 1-Click Installation (For End Users)

No coding or `git clone` required!

### 💻 1. Windows Setup:
1. Go to [**GitHub Releases**](https://github.com/GarvZenith/FingerUnlock/releases) and download **`FingerUnlock-v1.0.0-Windows.zip`**.
2. Extract the zip file, right-click **`setup.bat`**, and select **Run as Administrator** (or double-click).
3. The installer will automatically:
   - Install the boot-time Windows Service and register the Credential Provider.
   - Open Chrome to download **Tailscale** (for long-distance unlock from anywhere).
   - Display your **Secret Token**, **LAN IP**, and **Tailscale IP** in the command prompt.

### 📱 2. Android Phone Setup:
1. Scan the **QR Code** below with your phone camera OR download **`FingerUnlock-v1.0.0-Android.apk`** from [**Releases**](https://github.com/GarvZenith/FingerUnlock/releases):

![Android APK Download QR Code](docs/FingerUnlock_APK_QRCode.png)

2. Install the APK on your Android phone and grant notification/overlay permissions.
3. Open the app, enter your **Laptop IP** (Tailscale IP for 5G/remote unlock), **Secret Token**, and **Windows Password** → Tap **Pair this phone** → **Done!**

---

## How it works
```
Windows locks  ─▶  C# service detects it (SessionSwitch)  ─▶  Expo push to phone
                                                                     │
   phone: "Unlock <PC>?  [Yes] [No]"  ◀───────────────────────────────┘
        │  Yes → fingerprint → POST /approve (one-time nonce)
        ▼
   service writes unlock.flag  ─▶  Credential Provider (lock screen)  ─▶  UNLOCK
```

## Repo layout
```
├─ FingerUnlock_Design.md          # architecture + roadmap
├─ docs/                           # build, test, & viva guides
├─ windows/FingerUnlockCP/         # C++ COM credential provider (unlocks Windows)
├─ windows/FingerUnlockSvc/        # C# service: lock-detect + push + approve/deny
├─ FingerUnlockApp/                # Expo / React Native app (push + fingerprint)
├─ relay/                          # Node.js HTTP + WebSocket secure relay server
├─ demo/                           # Safe browser viva simulator (ECDH + Relay UI)
├─ tests/                          # Automated Node.js test suite (15 tests)
├─ report/                         # MCA Mini Project Practical File (BMC353)
└─ shared/                         # Protocol & cryptographic specification (PROTOCOL.md)
```

## Status
- ✅ **Phase 1** — credential provider unlocks Windows (manual tile).
- ✅ **Phase 1b** — auto-unlock when the `unlock.flag` signal appears.
- ✅ **Phase 2** — C# HTTP service + Expo app; phone fingerprint unlocks over LAN.
- ✅ **Phase 3** — **push approval**: lock the PC → phone Yes/No push → fingerprint → unlock.
- ✅ **Phase 4** — **Tailscale internet range**: unlock from anywhere (mobile data / any network). ✔ tested
- ✅ **Phase 3b** — **multi-laptop manager** (one phone, many PCs) · **Settings** screen with pencil-edit + save/discard · **auto-detected PC name** (`/info`) · **tap a PC card → fingerprint → unlock** (toast feedback; skips + says "already unlocked" if the PC isn't locked, via `/info` `locked` state) · auto-updater (EAS Update, loop-safe) · encrypted saved config · Install-Tailscale button · **sticky foreground notification** ("FingerUnlock active", keeps the process alive) · **headless foreground service** (Notifee `registerForegroundService`) · **full-screen call-style prompt** (Notifee `fullScreenAction` + ringing UI + Accept/Decline). All features need a native prebuild (`eas build`).
- ✅ **Cold-boot unlock** — the push service runs as a **boot-time LocalSystem Windows service** with **WTS session detection** (`OnSessionChange`), so it's alive at the logon screen right after a **restart**: reboot → phone push / card-tap → fingerprint → the credential provider **logs you in** (`CPUS_LOGON`, no manual password). Console/dev mode still uses `SessionSwitch` unchanged. ✔ tested
- ✅ **Hardening — phone-vault ECDH**: the Windows password is **no longer stored on the PC** (`config.ini` password is blank). It lives only on the phone (fingerprint-gated), and each unlock sends it **encrypted** (P-256 ECDH → HKDF → AES-256-GCM) to the service (`/pair2`, `/challenge`, encrypted `/approve`), which decrypts in RAM and hands it to the CP via a one-shot DPAPI `cred.bin`. A stolen powered-off laptop reveals nothing. ✔ tested (see `claude/Stage2_ECDH_Design.md`). *Future: ephemeral-ECDH forward secrecy (v2).*
- ✅ **Packaging** — one-click **`setup.bat`** / **`install.ps1`** (registers CP, installs the boot-SYSTEM service, generates a token, opens firewall + Tailscale) + **self-contained release package** (`FingerUnlock-v1.0.0-Windows.zip`). Phone = prebuilt APK (`FingerUnlock-v1.0.0-Android.apk`). See [GitHub Releases](https://github.com/GarvZenith/FingerUnlock/releases) & `docs/User_Installation_Guide.md`. ✔ tested

## Build & test
- **Automated Test Suite (Crypto, Relay, Demo, Packaging):** `npm test` (15 passing tests in <1s).
- **Safe Live Viva Simulator (Lab/Projector Demo):** `npm run demo` -> open `http://127.0.0.1:5595`.
- **Viva Q&A and Hardware Demo Guide:** see `docs/COLLEGE_VIVA_GUIDE.md`.
- Credential provider + service: see `docs/Phase1_Build_and_Test.md`.
- Push app (FCM + EAS build): see `docs/Phase3_Push_Setup.md`.
Develop and test in a VM with snapshots — a broken credential provider can lock the logon screen.

## Tech
C++/COM credential provider · C# (.NET 8) service · Expo / React Native app
(expo-notifications + expo-local-authentication) · Expo push / FCM.

## ⚠️ Security & Architecture

### 🔒 Production Security (Real PC / Laptop):
- **Zero Password-at-Rest on PC:** The Windows login password is **NEVER stored on the PC or hard drive** (`config.ini` password field is blank).
- **Phone Biometric Vault:** The password lives exclusively inside the phone's hardware-backed biometric SecureStore, accessible only after scanning your fingerprint.
- **End-to-End ECDH Encryption:** On unlock, the phone encrypts the password dynamically via **P-256 ECDH → HKDF-SHA256 → AES-256-GCM**.
- **RAM-Only Decryption:** The C# service decrypts the password in RAM, passes it to the C++ Credential Provider via a one-shot DPAPI `cred.bin`, and immediately wipes RAM (`SecureZeroMemory`). A stolen powered-off laptop reveals no credentials.
- **Mesh Tunneling:** Remote requests are authenticated via a 256-bit Secret Token (`service.ini`) and encrypted end-to-end via **Tailscale (WireGuard)** tunnel.

### 🧪 Development Safety:
- Use VM snapshots when building custom C++ Credential Provider COM code to avoid accidental logon lockouts.
- `service.ini`, `config.ini`, and Firebase service-account keys are gitignored — never commit secret credentials to public repositories.

## License
MIT — see [LICENSE](LICENSE).
