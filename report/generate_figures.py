"""
Generates crisp, high-resolution, print-friendly (white background) engineering diagrams
for the FingerUnlock BMC353 MCA Mini Project Report.
"""
import math
import os
from PIL import Image, ImageDraw, ImageFont

OUT_DIR = os.path.join(os.path.dirname(__file__), "figures")
os.makedirs(OUT_DIR, exist_ok=True)

W, H = 1600, 980

# Colors (print-friendly palette)
BG = (255, 255, 255)
INK = (20, 28, 46)
MUTED = (90, 102, 125)
BLUE_FILL = (232, 240, 254)
BLUE_BORDER = (37, 99, 235)
GREEN_FILL = (230, 249, 238)
GREEN_BORDER = (22, 163, 74)
AMBER_FILL = (254, 243, 199)
AMBER_BORDER = (217, 119, 6)
PURPLE_FILL = (243, 232, 255)
PURPLE_BORDER = (126, 34, 206)
SLATE_FILL = (241, 245, 249)
SLATE_BORDER = (71, 85, 105)
RED_BORDER = (220, 38, 38)
RED_FILL = (254, 226, 226)


def get_font(size, bold=False):
    candidates = [
        "C:/Windows/Fonts/timesbd.ttf" if bold else "C:/Windows/Fonts/times.ttf",
        "C:/Windows/Fonts/arialbd.ttf" if bold else "C:/Windows/Fonts/arial.ttf",
    ]
    for path in candidates:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


F_TITLE = get_font(30, True)
F_SUB = get_font(20, False)
F_H = get_font(22, True)
F_B = get_font(18, False)
F_B_BOLD = get_font(18, True)
F_SM = get_font(16, False)


def new_canvas(title, subtitle=""):
    img = Image.new("RGB", (W, H), BG)
    draw = ImageDraw.Draw(img)
    draw.rectangle([20, 20, W - 20, H - 20], outline=(203, 213, 225), width=2)
    draw.text((W // 2, 52), title, fill=INK, font=F_TITLE, anchor="mm")
    if subtitle:
        draw.text((W // 2, 86), subtitle, fill=MUTED, font=F_SUB, anchor="mm")
    draw.line([60, 112, W - 60, 112], fill=(226, 232, 240), width=2)
    return img, draw


def wrap_lines(draw, text, font, max_w):
    lines = []
    for raw in text.split("\n"):
        words = raw.split(" ")
        cur = ""
        for w in words:
            test = (cur + " " + w).strip()
            if draw.textlength(test, font=font) <= max_w:
                cur = test
            else:
                if cur:
                    lines.append(cur)
                cur = w
        if cur:
            lines.append(cur)
    return lines


def box(draw, x1, y1, x2, y2, title, body="", fill=BLUE_FILL, border=BLUE_BORDER, radius=14):
    draw.rounded_rectangle([x1, y1, x2, y2], radius=radius, fill=fill, outline=border, width=3)
    cx = (x1 + x2) // 2
    if body:
        draw.text((cx, y1 + 26), title, fill=INK, font=F_H, anchor="mm")
        draw.line([x1 + 18, y1 + 48, x2 - 18, y1 + 48], fill=border, width=1)
        lines = wrap_lines(draw, body, F_SM, (x2 - x1) - 28)
        y = y1 + 66
        for ln in lines:
            draw.text((cx, y), ln, fill=INK, font=F_SM, anchor="ma")
            y += 23
    else:
        lines = wrap_lines(draw, title, F_H, (x2 - x1) - 24)
        total_h = len(lines) * 26
        y = (y1 + y2 - total_h) // 2
        for ln in lines:
            draw.text((cx, y), ln, fill=INK, font=F_H, anchor="ma")
            y += 26


def arrow(draw, p1, p2, label="", color=INK, dashed=False, bidir=False, label_offset=(0, -16)):
    x1, y1 = p1
    x2, y2 = p2
    if dashed:
        dist = math.hypot(x2 - x1, y2 - y1)
        steps = max(1, int(dist / 16))
        for i in range(0, steps, 2):
            t1 = i / steps
            t2 = min(1.0, (i + 1) / steps)
            draw.line([x1 + (x2 - x1) * t1, y1 + (y2 - y1) * t1,
                       x1 + (x2 - x1) * t2, y1 + (y2 - y1) * t2], fill=color, width=3)
    else:
        draw.line([x1, y1, x2, y2], fill=color, width=3)

    def draw_head(tip, tail):
        ang = math.atan2(tip[1] - tail[1], tip[0] - tail[0])
        L = 14
        a1 = ang + math.pi * 0.84
        a2 = ang - math.pi * 0.84
        pts = [tip, (tip[0] + L * math.cos(a1), tip[1] + L * math.sin(a1)),
               (tip[0] + L * math.cos(a2), tip[1] + L * math.sin(a2))]
        draw.polygon(pts, fill=color)

    draw_head(p2, p1)
    if bidir:
        draw_head(p1, p2)

    if label:
        mx = (x1 + x2) / 2 + label_offset[0]
        my = (y1 + y2) / 2 + label_offset[1]
        tw = draw.textlength(label, font=F_SM) + 12
        draw.rectangle([mx - tw / 2, my - 12, mx + tw / 2, my + 12], fill=(255, 255, 255))
        draw.text((mx, my), label, fill=color, font=F_SM, anchor="mm")


def save(img, name):
    path = os.path.join(OUT_DIR, name)
    img.save(path, dpi=(300, 300))
    print("Generated", path)


# 1. SDLC Diagram
def gen_sdlc():
    img, d = new_canvas("ITERATIVE & INCREMENTAL SDLC MODEL", "Phased Construction of FingerUnlock (Phases 1 to 4 + Security Hardening)")
    phases = [
        ("Phase 1: Requirement &\nOS Feasibility", "LogonUI Secure Desktop analysis\nC++ COM CP vs deprecated CDF\nThreat model & zero-rest policy", BLUE_FILL, BLUE_BORDER),
        ("Phase 2: System &\nCrypto Design", "P-256 ECDH + HKDF-SHA256\nAES-256-GCM + DPAPI cred.bin\nNamed flag & WebSocket Relay", PURPLE_FILL, PURPLE_BORDER),
        ("Phase 3: Iterative\nImplementation", "Inc 1: FingerUnlockCP.dll (C++)\nInc 2: FingerUnlockSvc.exe (C#)\nInc 3: Android App & Relay JS", GREEN_FILL, GREEN_BORDER),
        ("Phase 4: Testing &\nSecurity Audit", "15 Automated Tests (Crypto/Relay)\nTamper/Replay rejection checks\nVM Snapshot & Hardware Tests", AMBER_FILL, AMBER_BORDER),
        ("Phase 5: Packaging &\nViva Deployment", "setup.bat / install.ps1 / APK\nLive Viva Browser Simulator\nBMC353 Practical Report", SLATE_FILL, SLATE_BORDER),
    ]
    x = 65
    w = 265
    gap = 38
    for i, (t, b, f, br) in enumerate(phases):
        box(d, x, 240, x + w, 540, t, b, fill=f, border=br)
        if i < len(phases) - 1:
            arrow(d, (x + w, 390), (x + w + gap, 390), color=INK)
        x += w + gap

    # Feedback loop
    d.line([1470, 540, 1470, 670], fill=BLUE_BORDER, width=3)
    d.line([1470, 670, 197, 670], fill=BLUE_BORDER, width=3)
    arrow(d, (197, 670), (197, 540), label="Iterative Refinement (Phase 1 -> Phase 2 -> Phase 3 -> Hardening -> Cold-Boot)", color=BLUE_BORDER, label_offset=(620, -18))

    box(d, 160, 740, 1440, 890, "Key Engineering Milestones Verified",
        "v1.0 Manual Tile  ->  v1.1 unlock.flag Auto-Logon  ->  v2.0 LAN HTTP + BiometricPrompt  ->  v3.0 FCM/Expo Push + Relay  ->  v4.0 Phone-Vault ECDH + DPAPI",
        fill=SLATE_FILL, border=SLATE_BORDER)
    save(img, "fig_1_sdlc.png")


# 2. System Architecture Diagram
def gen_architecture():
    img, d = new_canvas("SYSTEM ARCHITECTURE — FINGERUNLOCK", "Three-Tier Cross-Platform Architecture (Android Vault, Transport Mesh, Windows Secure Desktop)")
    # Zone boxes
    d.rounded_rectangle([55, 145, 510, 895], radius=16, fill=(248, 250, 252), outline=GREEN_BORDER, width=2)
    d.text((282, 175), "TIER 1: ANDROID VAULT", fill=GREEN_BORDER, font=F_H, anchor="mm")

    d.rounded_rectangle([555, 145, 985, 895], radius=16, fill=(248, 250, 252), outline=AMBER_BORDER, width=2)
    d.text((770, 175), "TIER 2: TRANSPORT MESH", fill=AMBER_BORDER, font=F_H, anchor="mm")

    d.rounded_rectangle([1030, 145, 1545, 895], radius=16, fill=(248, 250, 252), outline=BLUE_BORDER, width=2)
    d.text((1287, 175), "TIER 3: WINDOWS HOST", fill=BLUE_BORDER, font=F_H, anchor="mm")

    box(d, 85, 220, 480, 390, "FingerUnlockApp & Overlay", "BiometricPrompt + TransparentAuth\nNative TriggerMonitor (900ms)\nTYPE_APPLICATION_OVERLAY Card", GREEN_FILL, GREEN_BORDER)
    box(d, 85, 440, 480, 625, "Hardware-Backed SecureStore", "Encrypted Windows Password\nPhone Static P-256 Keypair\nAuto Per-Phone /pair2 Sync", GREEN_FILL, GREEN_BORDER)
    box(d, 85, 675, 480, 855, "crypto.js & Kotlin ECDH", "ECDH(phonePriv, pcPub) -> sharedX\nBig-Endian NIST SP 800-56A\nHKDF-SHA256 + AES-256-GCM", GREEN_FILL, GREEN_BORDER)

    box(d, 585, 240, 955, 395, "Boot Bridge & Companion :5598", "SYSTEM Boot Task (desktop_app.js)\nOffline QR + Pong Watchdog (8s/18s)\n[M] trigger.flag -> /trigger-check", AMBER_FILL, AMBER_BORDER)
    box(d, 585, 455, 955, 620, "Direct LAN / Tailscale Mesh", "HTTP POST :5599 (/info, /pair2,\n/challenge, /approve, /unlock)\nSingle-Transport Race Guard", AMBER_FILL, AMBER_BORDER)
    box(d, 585, 675, 955, 855, "Railway Cloud Relay (WSS/HTTPS)", "relay-production-c3358010\nE2E /pair2, /challenge, /approve\nStrict Token + Remote State Sync", AMBER_FILL, AMBER_BORDER)

    box(d, 1060, 220, 1515, 430, "FingerUnlockSvc.exe (C# .NET 8)", "LocalSystem Boot Service\nWTS SessionSwitch / OnSessionChange\nHTTP :5599 + Expo Push Alerts\nRAM-Only ECDH + AES-GCM Decrypt", BLUE_FILL, BLUE_BORDER)
    box(d, 1060, 485, 1515, 645, "Local DPAPI & Signal Bridge", "C:\\FingerUnlock\\cred.bin (DPAPI)\nC:\\FingerUnlock\\unlock.flag\nC:\\FingerUnlock\\keys.ini (LocalMachine)", PURPLE_FILL, PURPLE_BORDER)
    box(d, 1060, 700, 1515, 855, "FingerUnlockCP.dll (C++ COM)", "ICredentialProvider & Filter\n[M] Mobile Trigger / [L] Password\nConsumes cred.bin -> Unlocks PC", BLUE_FILL, BLUE_BORDER)

    arrow(d, (1060, 315), (955, 315), "Push", color=AMBER_BORDER)
    arrow(d, (585, 315), (480, 315), "Prompt", color=AMBER_BORDER)
    arrow(d, (480, 540), (585, 540), "HTTPS/LAN", color=GREEN_BORDER)
    arrow(d, (955, 540), (1060, 360), "/approve", color=BLUE_BORDER)
    arrow(d, (480, 765), (585, 765), "POST /unlock", color=GREEN_BORDER)
    arrow(d, (955, 765), (1060, 395), "WS unlock/ack", color=BLUE_BORDER, bidir=True)
    arrow(d, (1287, 430), (1287, 485), "Write & Wipe RAM", color=PURPLE_BORDER)
    arrow(d, (1287, 645), (1287, 700), "LogonUI Read & Delete", color=BLUE_BORDER)
    save(img, "fig_2_architecture.png")


# 3. DFD Level 0
def gen_dfd0():
    img, d = new_canvas("DATA FLOW DIAGRAM — LEVEL 0 (CONTEXT DIAGRAM)", "External Entities and Primary Information Flows with FingerUnlock System")
    box(d, 90, 260, 380, 410, "External Entity:\nEnd User", "Physical Fingerprint &\nPassword Vault Owner", GREEN_FILL, GREEN_BORDER)
    box(d, 90, 590, 380, 740, "External Entity:\nAndroid Device", "BiometricPrompt &\nPush Receiver", SLATE_FILL, SLATE_BORDER)
    # Process circle
    d.ellipse([590, 330, 1010, 690], fill=BLUE_FILL, outline=BLUE_BORDER, width=4)
    d.text((800, 470), "0.0\nFingerUnlock\nBiometric Unlock\nSystem", fill=INK, font=F_TITLE, anchor="mm")

    box(d, 1220, 260, 1510, 410, "External Entity:\nWindows LogonUI", "Secure Desktop\nSession & Logon Manager", PURPLE_FILL, PURPLE_BORDER)
    box(d, 1220, 590, 1510, 740, "External Entity:\nPush / Relay Network", "FCM / Expo Push &\nWebSocket Relay", AMBER_FILL, AMBER_BORDER)

    arrow(d, (380, 320), (610, 440), "Fingerprint Scan & Setup", color=INK)
    arrow(d, (380, 650), (610, 560), "Encrypted Cred + Auth Token", color=INK)
    arrow(d, (600, 520), (380, 610), "Challenge Nonce + PC PubKey", color=BLUE_BORDER)
    arrow(d, (990, 440), (1220, 330), "DPAPI Credential + Unlock Flag", color=INK)
    arrow(d, (1220, 370), (1000, 490), "Lock / Logon State Events", color=PURPLE_BORDER)
    arrow(d, (990, 580), (1220, 650), "Lock Notification / ACK", color=AMBER_BORDER)
    arrow(d, (1220, 690), (960, 620), "Remote Unlock Command", color=AMBER_BORDER)
    save(img, "fig_3_dfd_level0.png")


# 4. DFD Level 1
def gen_dfd1():
    img, d = new_canvas("DATA FLOW DIAGRAM — LEVEL 1", "Functional Decomposition, Cryptographic Processing, and Data Stores")

    def proc(cx, cy, r, num, name):
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=BLUE_FILL, outline=BLUE_BORDER, width=3)
        d.text((cx, cy), f"{num}\n{name}", fill=INK, font=F_B_BOLD, anchor="mm")

    def store(x1, y1, x2, y2, sid, name):
        d.rectangle([x1, y1, x2, y2], fill=AMBER_FILL)
        d.line([x1, y1, x2, y1], fill=AMBER_BORDER, width=3)
        d.line([x1, y2, x2, y2], fill=AMBER_BORDER, width=3)
        d.line([x1, y1, x1, y2], fill=AMBER_BORDER, width=3)
        d.line([x1 + 55, y1, x1 + 55, y2], fill=AMBER_BORDER, width=2)
        d.text((x1 + 27, (y1 + y2) // 2), sid, fill=INK, font=F_B_BOLD, anchor="mm")
        d.text(((x1 + 55 + x2) // 2, (y1 + y2) // 2), name, fill=INK, font=F_SM, anchor="mm")

    box(d, 55, 175, 275, 285, "User / Phone", "Biometric & Vault", GREEN_FILL, GREEN_BORDER)
    box(d, 1320, 175, 1545, 285, "Windows LogonUI", "Secure Desktop", PURPLE_FILL, PURPLE_BORDER)

    proc(470, 230, 82, "1.0", "Device\nPairing")
    proc(830, 230, 82, "2.0", "Lock Detect\n& Challenge")
    proc(470, 520, 86, "3.0", "ECDH & GCM\nEncryption")
    proc(830, 520, 86, "4.0", "Token, Nonce\n& Decrypt")
    proc(1180, 520, 86, "5.0", "DPAPI & CP\nUnlock")

    store(320, 770, 640, 845, "D1", "Phone SecureStore\n(phonePriv, pcPub, pw)")
    store(690, 770, 1020, 845, "D2", "keys.ini & service.ini\n(DPAPI pcPriv, token)")
    store(1070, 770, 1440, 845, "D3", "cred.bin & unlock.flag\n(One-Shot DPAPI)")

    arrow(d, (275, 230), (388, 230), "QR + phonePub")
    arrow(d, (552, 230), (748, 230), "pcPub, deviceId")
    arrow(d, (1320, 230), (912, 230), "SessionLock")
    arrow(d, (770, 295), (535, 455), "128-bit Nonce", color=AMBER_BORDER)
    arrow(d, (165, 285), (395, 485), "Fingerprint OK")
    arrow(d, (556, 520), (744, 520), "nonce, iv, ct||tag")
    arrow(d, (916, 520), (1094, 520), "RAM Plaintext")
    arrow(d, (1220, 442), (1380, 285), "Submit Creds", color=PURPLE_BORDER)

    arrow(d, (470, 606), (470, 770), "Read Keys", bidir=True, color=AMBER_BORDER)
    arrow(d, (830, 606), (830, 770), "Verify Key/Token", bidir=True, color=AMBER_BORDER)
    arrow(d, (1180, 606), (1220, 770), "Write/Delete", bidir=True, color=AMBER_BORDER)
    save(img, "fig_4_dfd_level1.png")


# 5. ER Diagram
def gen_er():
    img, d = new_canvas("ENTITY-RELATIONSHIP (ER) DIAGRAM", "Logical Data Entities, Attributes, and Relationships (Vault, Service & Relay)")

    def entity(x1, y1, x2, y2, name, attrs, fill=BLUE_FILL, border=BLUE_BORDER):
        d.rectangle([x1, y1, x2, y2], fill=(255, 255, 255), outline=border, width=3)
        d.rectangle([x1, y1, x2, y1 + 42], fill=fill, outline=border, width=3)
        d.text(((x1 + x2) // 2, y1 + 21), name, fill=INK, font=F_B_BOLD, anchor="mm")
        y = y1 + 56
        for a in attrs:
            d.text((x1 + 14, y), a, fill=INK, font=F_SM)
            y += 24

    entity(80, 175, 470, 395, "PC_HOST (service.ini / keys.ini)", [
        "PK  device_id : string",
        "    machine_name : string",
        "    auth_token : string(256-bit)",
        "    pc_pub_hex : string(130)",
        "    pc_priv_dpapi : bytes",
        "    relay_url : string",
    ], BLUE_FILL, BLUE_BORDER)

    entity(600, 175, 1000, 395, "PAIRED_PHONE (SecureStore)", [
        "PK  phone_id : uuid",
        "FK  device_id : string",
        "    phone_pub_hex : string(130)",
        "    phone_priv_hex : string(64)",
        "    fcm_token : string",
        "    encrypted_win_pw : secret",
    ], GREEN_FILL, GREEN_BORDER)

    entity(1130, 175, 1520, 395, "RELAY_SESSION (In-Memory Map)", [
        "PK  device_id : string",
        "    ws_socket_ref : WebSocket",
        "    session_token : string",
        "    machine : string",
        "    last_ping_ms : timestamp",
    ], AMBER_FILL, AMBER_BORDER)

    entity(220, 560, 680, 810, "AUTH_CHALLENGE (In-Memory / Nonce)", [
        "PK  nonce_hex : string(32)",
        "FK  device_id : string",
        "    request_id : string",
        "    iv_hex : string(24)",
        "    ciphertext_tag_hex : string",
        "    is_consumed : boolean",
        "    created_at : timestamp",
    ], PURPLE_FILL, PURPLE_BORDER)

    entity(900, 560, 1380, 810, "CREDENTIAL_ENVELOPE (cred.bin / flag)", [
        "PK  envelope_id : uuid",
        "FK  nonce_hex : string(32)",
        "    dpapi_blob : bytes (LocalMachine)",
        "    unlock_flag_state : boolean",
        "    consumed_by_logonui : boolean",
        "    wiped_from_ram : boolean",
    ], SLATE_FILL, SLATE_BORDER)

    arrow(d, (470, 285), (600, 285), "1 : N  pairs with", bidir=True)
    # Route PC_HOST -> RELAY_SESSION cleanly above PAIRED_PHONE
    d.line([275, 175, 275, 136], fill=AMBER_BORDER, width=3)
    d.line([275, 136, 1325, 136], fill=AMBER_BORDER, width=3)
    arrow(d, (1325, 136), (1325, 175), "1 : 0..1  maintains WebSocket session", color=AMBER_BORDER, label_offset=(-520, -14))
    arrow(d, (320, 395), (380, 560), "1 : N  issues")
    arrow(d, (680, 685), (900, 685), "1 : 0..1  yields", color=PURPLE_BORDER)
    save(img, "fig_5_er_diagram.png")


# 6. UML Use Case Diagram
def gen_usecase():
    img, d = new_canvas("UML USE CASE DIAGRAM", "Actors, System Boundary, and Functional Interactions of FingerUnlock")

    d.rounded_rectangle([400, 145, 1200, 910], radius=20, fill=(248, 250, 252), outline=BLUE_BORDER, width=3)
    d.text((800, 178), "FingerUnlock System Boundary", fill=BLUE_BORDER, font=F_H, anchor="mm")

    def actor(cx, cy, name):
        d.ellipse([cx - 22, cy - 60, cx + 22, cy - 16], outline=INK, width=3, fill=BG)
        d.line([cx, cy - 16, cx, cy + 36], fill=INK, width=3)
        d.line([cx - 32, cy + 2, cx + 32, cy + 2], fill=INK, width=3)
        d.line([cx, cy + 36, cx - 26, cy + 78], fill=INK, width=3)
        d.line([cx, cy + 36, cx + 26, cy + 78], fill=INK, width=3)
        d.text((cx, cy + 102), name, fill=INK, font=F_B_BOLD, anchor="mm")

    def uc(cx, cy, label, fill=BLUE_FILL):
        d.ellipse([cx - 190, cy - 36, cx + 190, cy + 36], fill=fill, outline=BLUE_BORDER, width=2)
        d.text((cx, cy), label, fill=INK, font=F_B_BOLD, anchor="mm")

    actor(180, 320, "End User\n(Laptop Owner)")
    actor(180, 680, "Android Biometric\nSubsystem")
    actor(1420, 320, "Windows LogonUI\n(Secure Desktop)")
    actor(1420, 680, "Relay / Push\nInfrastructure")

    ucs = [
        (650, 250, "UC1: Scan QR & Pair ECDH Keys", GREEN_FILL),
        (650, 355, "UC2: Lock PC & Trigger Push Alert", AMBER_FILL),
        (650, 460, "UC3: Scan Fingerprint (BiometricPrompt)", GREEN_FILL),
        (650, 565, "UC4: Encrypt & Send Approval Payload", BLUE_FILL),
        (960, 670, "UC5: Verify Nonce & Decrypt in RAM", PURPLE_FILL),
        (960, 775, "UC6: Submit DPAPI Creds & Unlock PC", PURPLE_FILL),
        (960, 865, "UC7: Remote Unlock via Relay / Tailscale", AMBER_FILL),
    ]
    for cx, cy, lbl, fl in ucs:
        uc(cx, cy, lbl, fl)

    d.line([220, 320, 460, 250], fill=INK, width=2)
    d.line([220, 320, 460, 355], fill=INK, width=2)
    d.line([220, 340, 460, 460], fill=INK, width=2)
    d.line([220, 355, 770, 865], fill=INK, width=2)
    d.line([220, 680, 460, 460], fill=GREEN_BORDER, width=2)
    d.line([220, 680, 460, 565], fill=GREEN_BORDER, width=2)
    d.line([1380, 320, 1150, 775], fill=PURPLE_BORDER, width=2)
    d.line([1380, 320, 840, 355], fill=PURPLE_BORDER, width=2)
    d.line([1380, 680, 840, 355], fill=AMBER_BORDER, width=2)
    d.line([1380, 680, 1150, 865], fill=AMBER_BORDER, width=2)
    arrow(d, (720, 600), (860, 640), "<<include>>", color=PURPLE_BORDER, dashed=True, label_offset=(-10, 18))
    arrow(d, (960, 706), (960, 739), "<<include>>", color=PURPLE_BORDER, dashed=True, label_offset=(62, 0))
    save(img, "fig_6_uml_usecase.png")


# 7. UML Class / Component Diagram
def gen_class():
    img, d = new_canvas("UML CLASS DIAGRAM", "Core Classes, Attributes, Methods, and Structural Relationships")

    def cls(x1, y1, x2, y2, title, attrs, methods, fill=BLUE_FILL, border=BLUE_BORDER):
        d.rectangle([x1, y1, x2, y2], fill=BG, outline=border, width=3)
        d.rectangle([x1, y1, x2, y1 + 40], fill=fill, outline=border, width=3)
        d.text(((x1 + x2) // 2, y1 + 20), title, fill=INK, font=F_B_BOLD, anchor="mm")
        y = y1 + 52
        for a in attrs:
            d.text((x1 + 12, y), a, fill=INK, font=F_SM)
            y += 22
        d.line([x1, y + 4, x2, y + 4], fill=border, width=2)
        y += 14
        for m in methods:
            d.text((x1 + 12, y), m, fill=INK, font=F_SM)
            y += 22

    cls(60, 155, 500, 435, "MobileClient (App.js / TriggerMonitor)", [
        "- INFO : Uint8Array ('FingerUnlock-v1')",
        "- secureStore : SecureStore + fu_prefs",
    ], [
        "+ genKeyPair() / getPubFromPriv(priv)",
        "+ encryptPassword(pcPub, priv, nonce, pw)",
        "+ sendEncryptedUnlock(l, presetNonce)",
        "+ TriggerMonitor.pollOnce() -> Overlay",
    ], GREEN_FILL, GREEN_BORDER)

    cls(570, 155, 1030, 455, "Program / FuService (Program.cs)", [
        "- _pendingNonce : string?",
        "- _locked : bool",
        "- _token : string",
        "- _deviceId : string",
    ], [
        "+ OnSessionChange(SessionChangeDesc)",
        "+ HandleHttp(HttpListenerContext)",
        "+ SendPush(unlock, nonce) : bool",
        "+ WakeDisplay() : void",
    ], BLUE_FILL, BLUE_BORDER)

    cls(1100, 155, 1540, 435, "Crypto (Crypto.cs)", [
        "- _pc : ECDiffieHellman?",
        "- _phonePub : byte[]?",
        "- KeysPath : 'C:\\FingerUnlock\\keys.ini'",
    ], [
        "+ Load() : void",
        "+ PublicKeyHex() : string",
        "+ SetPhonePub(hex) : void",
        "+ DecryptPassword(nonce, iv, ct) : string?",
        "+ WriteCred(password) : void",
    ], PURPLE_FILL, PURPLE_BORDER)

    cls(80, 565, 550, 875, "Relay & BootBridge (server.js/desktop)", [
        "- laptopSessions : Map<deviceId, Session>",
        "- pendingHttpProxies : Map<proxyId, Res>",
    ], [
        "+ createRelayServer() : /pair2,/challenge",
        "+ startRelayBridge() : WSS + 8s Ping/Pong",
        "+ forwardLocalServicePost(:5599)",
        "+ renderQrSvg() + trigger.flag Watcher",
    ], AMBER_FILL, AMBER_BORDER)

    cls(610, 565, 1050, 875, "CFingerUnlockProvider (C++ COM)", [
        "- _pCredential : CFingerUnlockCredential*",
        "- _cpus : CREDENTIAL_PROVIDER_USAGE_SCENARIO",
        "- _hWatcherThread : HANDLE",
    ], [
        "+ Filter(cpus, rgclsid, rgbAllow)",
        "+ SetUsageScenario(cpus, dwFlags)",
        "+ Advise(pcpe, upAdviseContext)",
        "+ WatcherThreadProc() : [M] / [L] keys",
    ], SLATE_FILL, SLATE_BORDER)

    cls(1120, 565, 1530, 875, "CFingerUnlockCredential (C++ COM)", [
        "- _rgCredProvFieldDescriptors[6..8]",
        "- _szManualPassword[256] : WCHAR",
    ], [
        "+ GetSerialization(pcpgsr, pcpcs)",
        "+ CommandLinkClicked([M] / [L])",
        "+ ReadCredBlob() & SecureZeroMemory",
        "+ DeleteFile(cred.bin) after use",
    ], SLATE_FILL, SLATE_BORDER)

    arrow(d, (500, 290), (570, 290), "HTTPS")
    arrow(d, (1030, 290), (1100, 290), "uses")
    arrow(d, (315, 435), (315, 565), "fallback")
    arrow(d, (550, 620), (630, 455), "WS /laptop", color=AMBER_BORDER, label_offset=(-38, -8))
    arrow(d, (830, 455), (830, 565), "cred.bin + flag", color=PURPLE_BORDER)
    arrow(d, (1050, 720), (1120, 720), "owns 1")
    save(img, "fig_7_uml_class.png")


# 8. UML Sequence Diagram
def gen_sequence():
    img, d = new_canvas("UML SEQUENCE DIAGRAM — ECDH UNLOCK FLOW", "Challenge-Response, Biometric Gate, AES-256-GCM Encryption & Secure Desktop Unlock")

    lifelines = [
        (160, "User"),
        (410, "Android App\n(BiometricPrompt)"),
        (690, "Relay / LAN\nTransport"),
        (970, "FingerUnlockSvc\n(C# + Crypto.cs)"),
        (1240, "DPAPI Vault\n(cred.bin / flag)"),
        (1460, "FingerUnlockCP\n(LogonUI)"),
    ]
    for x, lbl in lifelines:
        box(d, x - 95, 140, x + 95, 210, lbl, fill=BLUE_FILL, border=BLUE_BORDER, radius=10)
        d.line([x, 210, x, 900], fill=MUTED, width=2)

    msgs = [
        (250, 1460, 970, "1. Win+L Lock (SessionSwitch::SessionLock)", PURPLE_BORDER),
        (315, 970, 410, "2. Push Notification { type: 'unlock', nonce, machine }", AMBER_BORDER),
        (385, 160, 410, "3. Tap 'Yes' -> Scan Fingerprint", GREEN_BORDER),
        (450, 410, 410, "4. Hardware TEE unlocks SecureStore pw + phonePriv", GREEN_BORDER),
        (515, 410, 690, "5. ECDH + HKDF(nonce) + AES-256-GCM(pw) -> POST /approve", BLUE_BORDER),
        (580, 690, 970, "6. Forward { token, nonce, requestId, iv, ct }", BLUE_BORDER),
        (645, 970, 970, "7. Verify token, nonce, reqId; Decrypt in RAM", INK),
        (710, 970, 1240, "8. Write DPAPI cred.bin & unlock.flag; Wipe RAM", PURPLE_BORDER),
        (775, 1240, 1460, "9. Detect flag -> Read cred.bin", INK),
        (840, 1460, 160, "10. GetSerialization -> LogonUI UNLOCKS Desktop", GREEN_BORDER),
    ]
    for y, sx, ex, txt, col in msgs:
        if sx == ex:
            d.rectangle([sx - 8, y - 16, sx + 8, y + 16], fill=col)
            d.text((sx + 18, y), txt, fill=col, font=F_SM, anchor="lm")
        else:
            arrow(d, (sx, y), (ex, y), txt, color=col, label_offset=(0, -14))

    save(img, "fig_8_uml_sequence.png")


if __name__ == "__main__":
    gen_sdlc()
    gen_architecture()
    gen_dfd0()
    gen_dfd1()
    gen_er()
    gen_usecase()
    gen_class()
    gen_sequence()
