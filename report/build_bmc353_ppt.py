"""
Generates a 12-slide 16:9 widescreen college presentation (.pptx + .pdf)
for the MCA 3rd Semester Mini Project (BMC353) — FingerUnlock.
Includes speaker notes on every slide, crisp diagrams, real screenshots,
clean typography, and zero text overlap.
"""
import os
import subprocess
from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.enum.shapes import MSO_SHAPE

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
REPORT_DIR = os.path.dirname(__file__)
FIG_DIR = os.path.join(REPORT_DIR, "figures")
SHOT_DIR = os.path.join(REPORT_DIR, "screenshots")

OUT_PPTX = os.path.join(REPORT_DIR, "FingerUnlock_BMC353_Presentation.pptx")
OUT_PDF = os.path.join(REPORT_DIR, "FingerUnlock_BMC353_Presentation.pdf")

# Palette
NAVY = RGBColor(15, 23, 42)        # #0F172A
INDIGO = RGBColor(30, 58, 138)     # #1E3A8A
BLUE = RGBColor(37, 99, 235)       # #2563EB
CYAN = RGBColor(56, 189, 248)      # #38BDF8
EMERALD = RGBColor(16, 185, 129)   # #10B981
AMBER = RGBColor(217, 119, 6)      # #D97706
RED = RGBColor(220, 38, 38)        # #DC2626
SLATE_BG = RGBColor(248, 250, 252) # #F8FAFC
CARD_BG = RGBColor(255, 255, 255)
CARD_DARK = RGBColor(30, 41, 59)   # #1E293B
BORDER = RGBColor(203, 213, 225)   # #CBD5E1
INK = RGBColor(15, 23, 42)
MUTED = RGBColor(71, 85, 105)
LIGHT_TXT = RGBColor(226, 232, 240)
WHITE = RGBColor(255, 255, 255)

FONT_HEAD = "Segoe UI"
FONT_BODY = "Segoe UI"


def set_bg(slide, color):
    bg = slide.background
    fill = bg.fill
    fill.solid()
    fill.fore_color.rgb = color


def add_header(slide, title, tag, slide_num):
    set_bg(slide, SLATE_BG)
    # Top accent bar
    bar = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(0), Inches(0), Inches(13.333), Inches(0.88))
    bar.fill.solid()
    bar.fill.fore_color.rgb = NAVY
    bar.line.fill.background()

    accent = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(0), Inches(0.88), Inches(13.333), Inches(0.05))
    accent.fill.solid()
    accent.fill.fore_color.rgb = CYAN
    accent.line.fill.background()

    tb = slide.shapes.add_textbox(Inches(0.55), Inches(0.14), Inches(9.6), Inches(0.6))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    r = p.add_run()
    r.text = title
    r.font.name = FONT_HEAD
    r.font.size = Pt(24)
    r.font.bold = True
    r.font.color.rgb = WHITE

    # Right tag pill
    pill = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(10.35), Inches(0.2), Inches(2.45), Inches(0.46))
    pill.fill.solid()
    pill.fill.fore_color.rgb = INDIGO
    pill.line.color.rgb = CYAN
    pill.line.width = Pt(1)
    ptf = pill.text_frame
    ptf.vertical_anchor = MSO_ANCHOR.MIDDLE
    pp = ptf.paragraphs[0]
    pp.alignment = PP_ALIGN.CENTER
    pr = pp.add_run()
    pr.text = tag
    pr.font.name = FONT_HEAD
    pr.font.size = Pt(11)
    pr.font.bold = True
    pr.font.color.rgb = CYAN

    # Footer
    ft = slide.shapes.add_textbox(Inches(0.55), Inches(7.12), Inches(10.5), Inches(0.3))
    fp = ft.text_frame.paragraphs[0]
    fr = fp.add_run()
    fr.text = "FingerUnlock  |  MCA 3rd Semester Mini Project (BMC353)"
    fr.font.name = FONT_BODY
    fr.font.size = Pt(10)
    fr.font.color.rgb = MUTED

    pg = slide.shapes.add_textbox(Inches(11.8), Inches(7.12), Inches(1.0), Inches(0.3))
    pgp = pg.text_frame.paragraphs[0]
    pgp.alignment = PP_ALIGN.RIGHT
    pgr = pgp.add_run()
    pgr.text = f"{slide_num} / 12"
    pgr.font.name = FONT_BODY
    pgr.font.size = Pt(10)
    pgr.font.bold = True
    pgr.font.color.rgb = INDIGO


def add_card(slide, x, y, w, h, title, bullets, accent_color=BLUE, fill_color=CARD_BG, title_color=INK, body_color=MUTED, body_size=13):
    card = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(x), Inches(y), Inches(w), Inches(h))
    card.adjustments[0] = 0.04
    card.fill.solid()
    card.fill.fore_color.rgb = fill_color
    card.line.color.rgb = BORDER if fill_color == CARD_BG else accent_color
    card.line.width = Pt(1.2)

    strip = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(x), Inches(y + 0.14), Inches(0.08), Inches(min(0.45, h - 0.25)))
    strip.fill.solid()
    strip.fill.fore_color.rgb = accent_color
    strip.line.fill.background()

    tb = slide.shapes.add_textbox(Inches(x + 0.2), Inches(y + 0.12), Inches(w - 0.34), Inches(h - 0.22))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.margin_left = Pt(4)
    tf.margin_right = Pt(4)
    tf.margin_top = Pt(2)
    tf.margin_bottom = Pt(2)

    p0 = tf.paragraphs[0]
    p0.space_after = Pt(6)
    r0 = p0.add_run()
    r0.text = title
    r0.font.name = FONT_HEAD
    r0.font.size = Pt(15)
    r0.font.bold = True
    r0.font.color.rgb = title_color

    for b in bullets:
        p = tf.add_paragraph()
        p.space_after = Pt(4)
        p.line_spacing = 1.15
        r = p.add_run()
        r.text = f"• {b}"
        r.font.name = FONT_BODY
        r.font.size = Pt(body_size)
        r.font.color.rgb = body_color
    return card


def add_picture_fit(slide, img_path, x, y, max_w, max_h):
    from PIL import Image
    with Image.open(img_path) as im:
        iw, ih = im.size
    ratio = min(max_w / iw, max_h / ih)
    w = iw * ratio
    h = ih * ratio
    px = x + (max_w - w) / 2
    py = y + (max_h - h) / 2
    slide.shapes.add_picture(img_path, Inches(px), Inches(py), width=Inches(w), height=Inches(h))


def set_notes(slide, text):
    slide.notes_slide.notes_text_frame.text = text


def build_ppt():
    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)
    blank = prs.slide_layouts[6]

    # =========================================================================
    # SLIDE 1: COVER SLIDE
    # =========================================================================
    s1 = prs.slides.add_slide(blank)
    set_bg(s1, NAVY)

    # Decorative cyan top stripe + right accent panel
    top_bar = s1.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(0), Inches(0), Inches(13.333), Inches(0.1))
    top_bar.fill.solid()
    top_bar.fill.fore_color.rgb = CYAN
    top_bar.line.fill.background()

    badge = s1.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(0.8), Inches(0.85), Inches(4.5), Inches(0.45))
    badge.fill.solid()
    badge.fill.fore_color.rgb = INDIGO
    badge.line.color.rgb = CYAN
    badge.line.width = Pt(1.2)
    bp = badge.text_frame.paragraphs[0]
    bp.alignment = PP_ALIGN.CENTER
    badge.text_frame.vertical_anchor = MSO_ANCHOR.MIDDLE
    br = bp.add_run()
    br.text = "MCA 3rd SEMESTER  •  MINI PROJECT (BMC353)"
    br.font.name = FONT_HEAD
    br.font.size = Pt(12)
    br.font.bold = True
    br.font.color.rgb = CYAN

    tb = s1.shapes.add_textbox(Inches(0.8), Inches(1.55), Inches(8.1), Inches(2.5))
    tf = tb.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    p.space_after = Pt(10)
    r = p.add_run()
    r.text = "FingerUnlock"
    r.font.name = FONT_HEAD
    r.font.size = Pt(48)
    r.font.bold = True
    r.font.color.rgb = WHITE

    p2 = tf.add_paragraph()
    p2.line_spacing = 1.25
    r2 = p2.add_run()
    r2.text = "Biometric Windows Authentication via Android Fingerprint\n& Zero-Password-at-Rest ECDH Cryptographic Vault"
    r2.font.name = FONT_HEAD
    r2.font.size = Pt(20)
    r2.font.color.rgb = CYAN

    # Metadata box bottom-left
    meta = s1.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(0.8), Inches(4.45), Inches(7.7), Inches(2.25))
    meta.adjustments[0] = 0.05
    meta.fill.solid()
    meta.fill.fore_color.rgb = CARD_DARK
    meta.line.color.rgb = BLUE
    meta.line.width = Pt(1.2)
    mtf = meta.text_frame
    mtf.word_wrap = True
    mtf.margin_left = Inches(0.25)
    mtf.margin_top = Inches(0.2)
    meta_lines = [
        ("Submitted By: ", "Garv Verma   |   Roll No.: 2500570140020"),
        ("HOD: ", "Mr. Naveen Upreti (HOD-IT)"),
        ("Institute: ", "IISE International Institute for Special Education"),
        ("Program & Session: ", "MCA 3rd Semester (BMC353)   |   2026–2027"),
    ]
    for idx, (k, v) in enumerate(meta_lines):
        mp = mtf.paragraphs[0] if idx == 0 else mtf.add_paragraph()
        mp.space_after = Pt(8)
        rk = mp.add_run()
        rk.text = k
        rk.font.name = FONT_BODY
        rk.font.size = Pt(14)
        rk.font.bold = True
        rk.font.color.rgb = CYAN
        rv = mp.add_run()
        rv.text = v
        rv.font.name = FONT_BODY
        rv.font.size = Pt(14)
        rv.font.color.rgb = WHITE

    # Right phone preview card on cover
    icon_box = s1.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(9.1), Inches(1.1), Inches(3.45), Inches(5.6))
    icon_box.adjustments[0] = 0.05
    icon_box.fill.solid()
    icon_box.fill.fore_color.rgb = CARD_DARK
    icon_box.line.color.rgb = CYAN
    icon_box.line.width = Pt(1.5)
    shot7 = os.path.join(SHOT_DIR, "shot_7_phone_online.png")
    if os.path.exists(shot7):
        add_picture_fit(s1, shot7, 9.25, 1.25, 3.15, 5.3)

    set_notes(s1, "Good morning Sir/Ma'am. My name is Garv Verma, and my MCA 3rd Semester Mini Project (BMC353) is FingerUnlock — a secure system that lets any Windows 10/11 laptop unlock using an Android smartphone's fingerprint sensor without storing the Windows password on the laptop disk.")

    # =========================================================================
    # SLIDE 2: PROBLEM STATEMENT & COMPARISON
    # =========================================================================
    s2 = prs.slides.add_slide(blank)
    add_header(s2, "Problem Statement & Motivation", "PROBLEM", 2)

    add_card(s2, 0.55, 1.2, 5.8, 1.8, "1. Missing Biometric Hardware",
             ["Many Windows laptops/desktops lack Windows Hello fingerprint sensors.",
              "Users fall back to weak PINs or avoid Win+L locking in shared labs."], RED)
    add_card(s2, 0.55, 3.15, 5.8, 1.8, "2. OS Secure Desktop Isolation",
             ["LogonUI.exe runs in an isolated Winlogon desktop.",
              "Normal Python/Node keystroke injection (SendInput) is blocked by Windows."], AMBER)
    add_card(s2, 0.55, 5.1, 5.8, 1.8, "3. Credential Exposure & Deprecated APIs",
             ["Microsoft deprecated Companion Device Framework (CDF).",
              "Storing plaintext/INI passwords on PC exposes credentials if laptop is stolen."], INDIGO)

    # Right Table
    rows = [
        ["Criterion", "Manual / PIN", "USB Dongle", "Legacy Utility", "FingerUnlock"],
        ["Extra Hardware Cost", "None", "Rs. 1,500–4,000", "None", "Rs. 0 (Phone)"],
        ["Cold-Boot Logon", "Yes", "Driver issues", "Usually No", "Yes (SYSTEM)"],
        ["Password on PC Disk", "N/A", "Hardware TPM", "Plaintext INI", "Zero-At-Rest"],
        ["Remote City Unlock", "No", "No", "Unsafe Port", "Railway WSS"],
        ["Packet Security", "N/A", "Vendor closed", "None / Basic", "ECDH + GCM"],
    ]
    tbl_shape = s2.shapes.add_table(len(rows), 5, Inches(6.65), Inches(1.45), Inches(6.15), Inches(4.8))
    tbl = tbl_shape.table
    widths = [1.45, 1.05, 1.15, 1.15, 1.35]
    for i, w in enumerate(widths):
        tbl.columns[i].width = Inches(w)
    for r_i, row in enumerate(rows):
        for c_i, val in enumerate(row):
            cell = tbl.cell(r_i, c_i)
            cell.vertical_anchor = MSO_ANCHOR.MIDDLE
            cell.fill.solid()
            if r_i == 0:
                cell.fill.fore_color.rgb = INDIGO
            elif c_i == 4:
                cell.fill.fore_color.rgb = RGBColor(236, 253, 245)
            else:
                cell.fill.fore_color.rgb = WHITE if r_i % 2 == 1 else SLATE_BG
            p = cell.text_frame.paragraphs[0]
            p.alignment = PP_ALIGN.LEFT if c_i == 0 else PP_ALIGN.CENTER
            run = p.add_run()
            run.text = val
            run.font.name = FONT_BODY
            run.font.size = Pt(11.5)
            run.font.bold = (r_i == 0 or c_i == 4)
            run.font.color.rgb = WHITE if r_i == 0 else (EMERALD if c_i == 4 else INK)

    set_notes(s2, "Normal scripts cannot type on the Windows lock screen because Winlogon isolates LogonUI inside the Secure Desktop. Existing scripts store passwords in plaintext on disk, which is dangerous. FingerUnlock solves this with an official C++ COM Credential Provider and zero plaintext storage on the PC.")

    # =========================================================================
    # SLIDE 3: OBJECTIVES & SCOPE
    # =========================================================================
    s3 = prs.slides.add_slide(blank)
    add_header(s3, "Objectives & Project Scope", "OBJECTIVES", 3)

    objs = [
        ("C++ COM Credential Provider", ["Implements ICredentialProvider & Filter", "Runs natively inside Windows LogonUI", "Supports Lock (Win+L) & Cold-Boot Logon"], BLUE),
        ("LocalSystem Boot Service", ["C# .NET 8 service (FingerUnlockSvc.exe)", "Detects SessionSwitch lock events", "Emits 128-bit challenge nonces & pushes"], INDIGO),
        ("Boot Bridge & Offline QR", ["FingerUnlockDesktopBridge (SYSTEM)", "1-tap offline SVG QR code at :5598", "8s/18s pong sleep/wake auto-reconnect"], CYAN),
        ("Zero-Password ECDH Vault", ["NIST P-256 ECDH + HKDF-SHA256", "AES-256-GCM authenticated encryption", "1-shot LocalMachine DPAPI cred.bin"], EMERALD),
        ("Android Client & [M] Overlay", ["Hardware BiometricPrompt + SecureStore", "Native TriggerMonitor & ColorOS card", "Automatic multi-phone /pair2 key sync"], AMBER),
        ("Railway Relay & Viva Suite", ["Live Railway Cloud WSS/HTTPS relay", "Safe browser Viva Simulator (:5595)", "15 automated tests (Crypto/Relay/Files)"], RED),
    ]
    for idx, (t, blts, col) in enumerate(objs):
        col_i = idx % 3
        row_i = idx // 3
        add_card(s3, 0.55 + col_i * 4.15, 1.2 + row_i * 2.85, 3.95, 2.6, t, blts, col, body_size=12.5)

    set_notes(s3, "Here are our six core objectives: native Windows LogonUI integration in C++, a LocalSystem C# service, a boot-time Companion & Railway bridge, strong ECDH + AES-GCM cryptography, an Android client supporting [M] overlay triggers and multiple phones, plus a live Railway cloud deployment and 15-case test suite.")

    # =========================================================================
    # SLIDE 4: PROPOSED SYSTEM & SDLC
    # =========================================================================
    s4 = prs.slides.add_slide(blank)
    add_header(s4, "Proposed System & Iterative SDLC Model", "SDLC MODEL", 4)

    add_card(s4, 0.55, 1.25, 4.4, 5.55, "Iterative & Incremental Phases",
             ["Inc 1: C++ COM Provider (FingerUnlockCP.dll) & unlock.flag thread.",
              "Inc 2: C# HTTP listener (:5599) + Android LAN BiometricPrompt.",
              "Inc 3: WTS SessionSwitch, Expo Push & Railway WSS Relay.",
              "Inc 4: Phone-vault P-256 ECDH + AES-256-GCM + DPAPI cred.bin.",
              "Inc 5: Boot Bridge (SYSTEM), TriggerMonitor Overlay & Multi-Phone Sync."], INDIGO, body_size=12.5)

    add_picture_fit(s4, os.path.join(FIG_DIR, "fig_1_sdlc.png"), 5.15, 1.2, 7.65, 5.65)
    set_notes(s4, "We followed an Iterative and Incremental SDLC model because the project spans native C++ COM programming, C# Windows services, cryptography, Node.js cloud relay, and Android Kotlin/React Native.")

    # =========================================================================
    # SLIDE 5: SYSTEM ARCHITECTURE
    # =========================================================================
    s5 = prs.slides.add_slide(blank)
    add_header(s5, "Three-Tier System Architecture", "ARCHITECTURE", 5)

    add_picture_fit(s5, os.path.join(FIG_DIR, "fig_2_architecture.png"), 0.55, 1.06, 12.2, 4.82)

    pills = [
        ("Tier 1: Android Vault", "BiometricPrompt, SecureStore, TriggerMonitor, Overlay Card", EMERALD),
        ("Tier 2: Transport Mesh", "Offline LAN/Hotspot, SYSTEM Boot Bridge, Railway Cloud Relay", AMBER),
        ("Tier 3: Windows Host", "FingerUnlockSvc.exe (.NET 8) -> DPAPI cred.bin -> COM DLL", BLUE),
    ]
    for i, (pt, pb, pc) in enumerate(pills):
        add_card(s5, 0.55 + i * 4.15, 5.98, 3.95, 1.0, pt, [pb], pc, body_size=10.5)

    set_notes(s5, "This three-tier architecture cleanly decouples the Android Biometric Vault, the Transport Mesh (supporting both offline LAN/Hotspot and Railway internet relay), and the Windows Secure Desktop COM Credential Provider.")

    # =========================================================================
    # SLIDE 6: CRYPTOGRAPHIC & SECURITY PROTOCOL
    # =========================================================================
    s6 = prs.slides.add_slide(blank)
    add_header(s6, "Cryptographic Security & Sequence Flow", "SECURITY", 6)

    add_card(s6, 0.55, 1.2, 4.95, 5.65, "Zero-Password-at-Rest Pipeline",
             ["1. Hardware Gate: Android BiometricPrompt releases SecureStore password only after fingerprint verification.",
              "2. Key Sync & Challenge: Phone calls single-transport /pair2 + /challenge for a fresh 128-bit random nonce.",
              "3. ECDH + HKDF-SHA256: Computes NIST P-256 sharedX (big-endian) -> derives 256-bit key with nonce salt.",
              "4. AEAD Encrypt: AES-256-GCM(iv, password, AAD=nonce) prevents tampering and replay.",
              "5. RAM Decrypt & Wipe: FingerUnlockSvc emits 1-shot LocalMachine DPAPI cred.bin and zeroes memory."], EMERALD, body_size=12.2)

    add_picture_fit(s6, os.path.join(FIG_DIR, "fig_8_uml_sequence.png"), 5.7, 1.2, 7.1, 5.65)
    set_notes(s6, "Every unlock uses a fresh 128-bit challenge nonce bound as both HKDF salt and AES-GCM Additional Authenticated Data. Even if someone intercepts network packets or steals the cloud relay server, they cannot replay or read the password.")

    # =========================================================================
    # SLIDE 7: DFD & ER DIAGRAM
    # =========================================================================
    s7 = prs.slides.add_slide(blank)
    add_header(s7, "System Design: DFD Level 1 & ER Diagram", "DESIGN", 7)

    add_picture_fit(s7, os.path.join(FIG_DIR, "fig_4_dfd_level1.png"), 0.5, 1.2, 6.05, 5.05)
    add_picture_fit(s7, os.path.join(FIG_DIR, "fig_5_er_diagram.png"), 6.75, 1.2, 6.05, 5.05)

    c1 = s7.shapes.add_textbox(Inches(0.5), Inches(6.35), Inches(6.05), Inches(0.45))
    r = c1.text_frame.paragraphs[0].add_run()
    r.text = "Figure: Level 1 Data Flow Diagram (Processes 1.0–5.0 & Stores D1–D3)"
    r.font.name = FONT_HEAD; r.font.size = Pt(12); r.font.bold = True; r.font.color.rgb = INDIGO
    c1.text_frame.paragraphs[0].alignment = PP_ALIGN.CENTER

    c2 = s7.shapes.add_textbox(Inches(6.75), Inches(6.35), Inches(6.05), Inches(0.45))
    r2 = c2.text_frame.paragraphs[0].add_run()
    r2.text = "Figure: Entity-Relationship Model (Host, Phone, Relay, Nonce & DPAPI)"
    r2.font.name = FONT_HEAD; r2.font.size = Pt(12); r2.font.bold = True; r2.font.color.rgb = INDIGO
    c2.text_frame.paragraphs[0].alignment = PP_ALIGN.CENTER

    set_notes(s7, "DFD Level 1 breaks the unlock flow into five verified processes and three isolated security stores. The ER diagram maps how pairing keys, session maps, one-time challenges, and ephemeral DPAPI envelopes relate without any plaintext database.")

    # =========================================================================
    # SLIDE 8: WINDOWS & RAILWAY IMPLEMENTATION
    # =========================================================================
    s8 = prs.slides.add_slide(blank)
    add_header(s8, "Windows Host, Boot Bridge & Railway Cloud", "IMPLEMENTATION", 8)

    add_card(s8, 0.55, 1.2, 5.5, 1.75, "FingerUnlockCP.dll & FingerUnlockSvc.exe",
             ["COM tile inside LogonUI with [M] Mobile & [L] Manual fallback.",
              "Boot-time LocalSystem service handles :5599 & Expo/WTS lock events."], BLUE, body_size=12)
    add_card(s8, 0.55, 3.1, 5.5, 1.85, "FingerUnlockDesktopBridge (SYSTEM Boot Task)",
             ["Runs desktop_app.js at ONSTART on signed node.exe (Session 0).",
              "Offline SVG QR (:5598), trigger.flag monitor & 8s/18s pong watchdog."], CYAN, body_size=12)
    add_card(s8, 0.55, 5.1, 5.5, 1.8, "Railway Cloud Relay (relay-production-c3358010)",
             ["E2E encrypted WSS HTTP proxy for /pair2, /challenge & /approve.",
              "Syncs live Windows lock state & enables 4G/5G remote-city unlock."], EMERALD, body_size=12)

    add_picture_fit(s8, os.path.join(SHOT_DIR, "shot_8_windows_companion.png"), 6.25, 1.25, 6.55, 5.55)
    set_notes(s8, "On the Windows side, FingerUnlockSvc and FingerUnlockDesktopBridge both start automatically at boot before user login. Even when the laptop sleeps and wakes, the 8s/18s pong watchdog restores the Railway WebSocket within seconds.")

    # =========================================================================
    # SLIDE 9: ANDROID APP & LIVE SCREENSHOTS
    # =========================================================================
    s9 = prs.slides.add_slide(blank)
    add_header(s9, "Android Client, [M] Overlay & Multi-Phone Sync", "ANDROID UI", 9)

    add_card(s9, 0.55, 1.2, 4.3, 5.65, "Mobile Features Built",
             ["1-Tap QR Onboarding with password reveal eye toggle.",
              "Native TriggerMonitor.kt polls LAN (:5598) & Railway fallback every 900ms.",
              "TYPE_APPLICATION_OVERLAY card pops over any app on ColorOS/Android 14+.",
              "Quick Settings Tile launches TransparentAuthActivity directly.",
              "Automatic per-unlock /pair2 sync (getPubFromPriv) lets Realme & vivo phones both unlock cleanly."], EMERALD, body_size=12.5)

    shots = [
        ("shot_5_phone_onboarding.png", "1. 1-Tap QR Onboarding"),
        ("shot_7_phone_online.png", "2. Live Online & Lock State"),
        ("shot_9_mobile_overlay.png", "3. [M] Overlay Card"),
    ]
    for i, (fn, cap) in enumerate(shots):
        sx = 5.1 + i * 2.65
        add_picture_fit(s9, os.path.join(SHOT_DIR, fn), sx, 1.2, 2.45, 5.15)
        cap_tb = s9.shapes.add_textbox(Inches(sx), Inches(6.42), Inches(2.45), Inches(0.45))
        cp = cap_tb.text_frame.paragraphs[0]
        cp.alignment = PP_ALIGN.CENTER
        cr = cp.add_run()
        cr.text = cap
        cr.font.name = FONT_HEAD; cr.font.size = Pt(11.5); cr.font.bold = True; cr.font.color.rgb = INDIGO

    set_notes(s9, "These real device screenshots from Realme RMX3782 show 1-tap QR onboarding, live online workstation status with lock state, and the SYSTEM_ALERT_WINDOW floating overlay card triggered by pressing M on the Windows lock screen.")

    # =========================================================================
    # SLIDE 10: CHALLENGES & RESOLUTIONS
    # =========================================================================
    s10 = prs.slides.add_slide(blank)
    add_header(s10, "Key Engineering Challenges & Solutions", "TROUBLESHOOTING", 10)

    c_rows = [
        ["Challenge Encountered", "Root Cause Identified", "Engineering Resolution"],
        ["AES-GCM decrypt FAILED", "crypto.js reversed ECDH sharedX; .NET 8 returns big-endian", "Removed .reverse() to match NIST SP 800-56A across JS/C#/Java"],
        ["Relay auth bypass risk", "Omitting token on /unlock could bypass check", "Strict token check (403) + 64 KB guard + disconnect cleanup"],
        ["[M] blocked on ColorOS", "BackgroundActivityStartControllerExtImpl blocks BAL", "Added native TriggerMonitor + TYPE_APPLICATION_OVERLAY card"],
        ["Windows 11 SAC (err=4551)", "Smart App Control blocks unsigned rebuilt COM DLL", "Kept trusted 427 KB COM DLL; moved bridge onto signed node.exe"],
        ["First-try password error", "Parallel /challenge to LAN + Relay overwrote nonce", "Single-transport sequential sendEncryptedUnlock() pipeline"],
        ["2nd phone broke 1st phone", "keys.ini holds 1 active phonepub at a time", "Derived pub via getPubFromPriv() + auto /pair2 per unlock"],
    ]
    t_shape = s10.shapes.add_table(len(c_rows), 3, Inches(0.55), Inches(1.25), Inches(12.2), Inches(5.55))
    ct = t_shape.table
    for i, w in enumerate([2.85, 4.35, 5.0]):
        ct.columns[i].width = Inches(w)
    for r_i, row in enumerate(c_rows):
        for c_i, val in enumerate(row):
            cell = ct.cell(r_i, c_i)
            cell.vertical_anchor = MSO_ANCHOR.MIDDLE
            cell.fill.solid()
            cell.fill.fore_color.rgb = INDIGO if r_i == 0 else (WHITE if r_i % 2 == 1 else SLATE_BG)
            p = cell.text_frame.paragraphs[0]
            p.line_spacing = 1.15
            run = p.add_run()
            run.text = val
            run.font.name = FONT_BODY
            run.font.size = Pt(12)
            run.font.bold = (r_i == 0 or c_i == 0)
            run.font.color.rgb = WHITE if r_i == 0 else (INDIGO if c_i == 0 else INK)

    set_notes(s10, "During real-device testing on Windows 11, Realme RMX3782, and vivo 1819, we solved six concrete OS and cryptographic issues — including .NET 8 ECDH endianness, ColorOS background launch blocking, Windows 11 Smart App Control, nonce overwrite races, and multi-phone key switching.")

    # =========================================================================
    # SLIDE 11: TESTING, VERIFICATION & VIVA SIMULATOR
    # =========================================================================
    s11 = prs.slides.add_slide(blank)
    add_header(s11, "Testing, Verification & Live Viva Simulator", "TESTING", 11)

    add_card(s11, 0.55, 1.2, 5.55, 2.7, "Automated Suite: 15 / 15 Tests Passed",
             ["Crypto (6 tests): Keypair format, ECDH+GCM round-trip, UTF-8, tamper, replay AAD, wrong key.",
              "Relay & Simulator (6 tests): Auth 403, WS register/ping, ACK, 400/503/504, demo flow.",
              "Packaging & Hygiene (3 tests): Required files, DLL SHA-256 parity, zero leaked secrets."], EMERALD, body_size=11.5)

    add_card(s11, 0.55, 4.05, 5.55, 2.8, "Live Hardware & Cloud Verification",
             ["Railway Cloud: /health, /status, /pair2 & /challenge live HTTP 200 OK.",
              "Boot Readiness: FingerUnlockSvc (:5599) & DesktopBridge (:5598) run in Session 0.",
              "Multi-Device Unlock: Verified on Realme RMX3782 & vivo 1819 (LAN & Mobile Data).",
              "Lab Viva Mode: Run npm run demo -> http://127.0.0.1:5595 (zero admin needed)."], BLUE, body_size=11.5)

    add_picture_fit(s11, os.path.join(SHOT_DIR, "shot_4_test_results.png"), 6.3, 1.2, 6.5, 2.7)
    add_picture_fit(s11, os.path.join(SHOT_DIR, "shot_2_demo_unlocked.png"), 6.3, 4.05, 6.5, 2.8)

    set_notes(s11, "All 15 automated unit and integration tests pass in under 600 milliseconds. Alongside live hardware tests, our browser-based Viva Simulator at port 5595 lets evaluators test pairing, locking, ECDH encryption, MITM tamper blocking, and relay ACK safely on any college lab computer.")

    # =========================================================================
    # SLIDE 12: CONCLUSION, FUTURE SCOPE & THANK YOU
    # =========================================================================
    s12 = prs.slides.add_slide(blank)
    set_bg(s12, NAVY)

    top_b = s12.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(0), Inches(0), Inches(13.333), Inches(0.08))
    top_b.fill.solid(); top_b.fill.fore_color.rgb = CYAN; top_b.line.fill.background()

    htb = s12.shapes.add_textbox(Inches(0.65), Inches(0.38), Inches(11.8), Inches(0.65))
    hp = htb.text_frame.paragraphs[0]
    hr = hp.add_run()
    hr.text = "Conclusion, Future Scope & Demo"
    hr.font.name = FONT_HEAD; hr.font.size = Pt(28); hr.font.bold = True; hr.font.color.rgb = WHITE

    add_card(s12, 0.65, 1.25, 5.8, 3.35, "Conclusion",
             ["Delivered a zero-password-at-rest biometric Windows unlock system using native C++ COM, C# .NET 8, Android BiometricPrompt, and Node.js.",
              "Verified across Offline LAN, Cold-Boot Reboot, Background [M] Overlay, and Railway Cloud Mobile Data across multiple Android devices.",
              "15/15 automated tests passing + formatted 42-page BMC353 project report."],
             EMERALD, fill_color=CARD_DARK, title_color=WHITE, body_color=LIGHT_TXT, body_size=12.5)

    add_card(s12, 6.85, 1.25, 5.8, 3.35, "Future Scope",
             ["Ephemeral ECDH key rotation per session for full Forward Secrecy.",
              "iOS client built with LocalAuthentication (Face ID / Touch ID) & APNs.",
              "ACL-hardened Named Pipe IPC replacing unlock.flag / cred.bin files.",
              "Active Directory domain authentication & enterprise audit dashboard."],
             CYAN, fill_color=CARD_DARK, title_color=WHITE, body_color=LIGHT_TXT, body_size=12.5)

    # Bottom Thank You / Q&A banner
    thx = s12.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(0.65), Inches(4.9), Inches(12.0), Inches(1.95))
    thx.adjustments[0] = 0.06
    thx.fill.solid(); thx.fill.fore_color.rgb = INDIGO
    thx.line.color.rgb = CYAN; thx.line.width = Pt(1.5)
    ttf = thx.text_frame; ttf.vertical_anchor = MSO_ANCHOR.MIDDLE
    tp1 = ttf.paragraphs[0]; tp1.alignment = PP_ALIGN.CENTER; tp1.space_after = Pt(6)
    tr1 = tp1.add_run()
    tr1.text = "Thank You!  Questions & Live Demo"
    tr1.font.name = FONT_HEAD; tr1.font.size = Pt(28); tr1.font.bold = True; tr1.font.color.rgb = WHITE

    tp2 = ttf.add_paragraph(); tp2.alignment = PP_ALIGN.CENTER
    tr2 = tp2.add_run()
    tr2.text = "Commands:   npm test  (15/15 Suite)    •    npm run demo  (http://127.0.0.1:5595)    •    Railway Relay Live"
    tr2.font.name = FONT_BODY; tr2.font.size = Pt(13); tr2.font.color.rgb = CYAN

    set_notes(s12, "In conclusion, FingerUnlock proves that any Android smartphone can act as a cryptographically secure Windows biometric authenticator without disk password exposure. Thank you — I am ready for your questions and the live demonstration.")

    prs.save(OUT_PPTX)
    print("Saved PPTX:", OUT_PPTX)

    # Export PPTX -> PDF via PowerPoint COM (falls back gracefully if PowerPoint isn't installed)
    ps = f"""
    $pp = New-Object -ComObject PowerPoint.Application
    $pres = $pp.Presentations.Open('{OUT_PPTX}', $true, $false, $false)
    $pres.SaveAs('{OUT_PDF}', 32)
    $pres.Close()
    $pp.Quit()
    """
    res = subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, text=True)
    if res.returncode == 0 and os.path.exists(OUT_PDF):
        print("Exported PPT PDF:", OUT_PDF)
    else:
        print("PowerPoint PDF export skipped/note:", res.stderr.strip())


if __name__ == "__main__":
    build_ppt()
