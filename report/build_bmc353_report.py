"""
Builds the complete MCA 3rd Semester Mini Project Report (BMC353) for FingerUnlock
in strict compliance with the attached BMC353 formatting guidelines:
- Paper Size: A4 (210mm x 297mm), Portrait
- Font: Times New Roman
- Main Heading: 16 pt, Bold, Uppercase
- Subheading: 14 pt, Bold
- Body Text: 12 pt, 1.5 line spacing, Justified, 6 pt after paragraph
- Margins: Left 1.5 in, Right 1.0 in, Top 1.0 in, Bottom 1.0 in
- Page Number: Bottom Centre
- Numbered and captioned Figures and Tables
- All 19 required sections + real source code + real test results + real screenshots
"""
import os
import subprocess
from docx import Document
from docx.shared import Inches, Pt, Mm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_ALIGN_VERTICAL
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import qn, nsdecls

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
REPORT_DIR = os.path.dirname(__file__)
FIG_DIR = os.path.join(REPORT_DIR, "figures")
SHOT_DIR = os.path.join(REPORT_DIR, "screenshots")

OUT_DOCX = os.path.join(REPORT_DIR, "FingerUnlock_BMC353_Project_Report.docx")
OUT_PDF = os.path.join(REPORT_DIR, "FingerUnlock_BMC353_Project_Report.pdf")


def set_cell_shading(cell, fill_hex):
    shading = parse_xml(f'<w:shd {nsdecls("w")} w:fill="{fill_hex}"/>')
    cell._tc.get_or_add_tcPr().append(shading)


def set_cell_margins(cell, top=80, bottom=80, left=120, right=120):
    tcPr = cell._tc.get_or_add_tcPr()
    tcMar = OxmlElement('w:tcMar')
    for m, val in [('top', top), ('bottom', bottom), ('left', left), ('right', right)]:
        node = OxmlElement(f'w:{m}')
        node.set(qn('w:w'), str(val))
        node.set(qn('w:type'), 'dxa')
        tcMar.append(node)
    tcPr.append(tcMar)


def add_page_number_field(run):
    fldChar1 = parse_xml(r'<w:fldChar %s w:fldCharType="begin"/>' % nsdecls('w'))
    instrText = parse_xml(r'<w:instrText %s xml:space="preserve"> PAGE </w:instrText>' % nsdecls('w'))
    fldChar2 = parse_xml(r'<w:fldChar %s w:fldCharType="separate"/>' % nsdecls('w'))
    fldChar3 = parse_xml(r'<w:fldChar %s w:fldCharType="end"/>' % nsdecls('w'))
    run._r.append(fldChar1)
    run._r.append(instrText)
    run._r.append(fldChar2)
    run._r.append(fldChar3)


def add_toc_field(paragraph):
    run = paragraph.add_run()
    fldChar1 = parse_xml(r'<w:fldChar %s w:fldCharType="begin"/>' % nsdecls('w'))
    instrText = parse_xml(r'<w:instrText %s xml:space="preserve"> TOC \o "1-2" \h \z \u </w:instrText>' % nsdecls('w'))
    fldChar2 = parse_xml(r'<w:fldChar %s w:fldCharType="separate"/>' % nsdecls('w'))
    fldChar3 = parse_xml(r'<w:fldChar %s w:fldCharType="end"/>' % nsdecls('w'))
    run._r.append(fldChar1)
    run._r.append(instrText)
    run._r.append(fldChar2)
    run._r.append(fldChar3)


def style_run(run, size=12, bold=False, italic=False, color=RGBColor(0, 0, 0), font_name="Times New Roman"):
    run.font.name = font_name
    run._element.rPr.rFonts.set(qn('w:eastAsia'), font_name)
    run.font.size = Pt(size)
    run.bold = bold
    run.italic = italic
    run.font.color.rgb = color


def add_main_heading(doc, text, page_break=True):
    p = doc.add_paragraph(style='Heading 1')
    p.alignment = WD_ALIGN_PARAGRAPH.LEFT
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(6)
    p.paragraph_format.line_spacing = 1.5
    if page_break:
        p.paragraph_format.page_break_before = True
    r = p.add_run(text.upper())
    style_run(r, size=16, bold=True)
    return p


def add_subheading(doc, text):
    p = doc.add_paragraph(style='Heading 2')
    p.alignment = WD_ALIGN_PARAGRAPH.LEFT
    p.paragraph_format.space_before = Pt(6)
    p.paragraph_format.space_after = Pt(6)
    p.paragraph_format.line_spacing = 1.5
    r = p.add_run(text)
    style_run(r, size=14, bold=True)
    return p


def add_body(doc, text, bold_prefix=None, align=WD_ALIGN_PARAGRAPH.JUSTIFY):
    p = doc.add_paragraph()
    p.alignment = align
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(6)
    p.paragraph_format.line_spacing = 1.5
    if bold_prefix:
        r0 = p.add_run(bold_prefix)
        style_run(r0, size=12, bold=True)
    r = p.add_run(text)
    style_run(r, size=12, bold=False)
    return p


def add_bullet(doc, text, bold_prefix=None):
    p = doc.add_paragraph(style='List Bullet')
    p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(6)
    p.paragraph_format.line_spacing = 1.5
    if bold_prefix:
        r0 = p.add_run(bold_prefix)
        style_run(r0, size=12, bold=True)
    r = p.add_run(text)
    style_run(r, size=12, bold=False)
    return p


def add_figure(doc, img_path, fig_num, caption, width_in=5.55):
    p_img = doc.add_paragraph()
    p_img.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_img.paragraph_format.space_before = Pt(6)
    p_img.paragraph_format.space_after = Pt(4)
    p_img.paragraph_format.keep_with_next = True
    r_img = p_img.add_run()
    r_img.add_picture(img_path, width=Inches(width_in))

    p_cap = doc.add_paragraph()
    p_cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_cap.paragraph_format.space_before = Pt(0)
    p_cap.paragraph_format.space_after = Pt(8)
    r_cap = p_cap.add_run(f"Figure {fig_num}: {caption}")
    style_run(r_cap, size=11, bold=True, italic=True)


def add_table_with_caption(doc, table_num, caption, headers, rows, col_widths=None):
    p_cap = doc.add_paragraph()
    p_cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_cap.paragraph_format.space_before = Pt(6)
    p_cap.paragraph_format.space_after = Pt(4)
    p_cap.paragraph_format.keep_with_next = True
    r_cap = p_cap.add_run(f"Table {table_num}: {caption}")
    style_run(r_cap, size=11, bold=True, italic=True)

    tbl = doc.add_table(rows=len(rows) + 1, cols=len(headers))
    tbl.style = 'Table Grid'
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER

    # Header row
    hdr_cells = tbl.rows[0].cells
    for idx, h in enumerate(headers):
        hdr_cells[idx].vertical_alignment = WD_ALIGN_VERTICAL.CENTER
        set_cell_shading(hdr_cells[idx], "1E3A8A")
        set_cell_margins(hdr_cells[idx], top=90, bottom=90, left=100, right=100)
        p = hdr_cells[idx].paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.LEFT
        p.paragraph_format.space_after = Pt(0)
        p.paragraph_format.line_spacing = 1.15
        r = p.add_run(h)
        style_run(r, size=11, bold=True, color=RGBColor(255, 255, 255))

    for r_idx, row in enumerate(rows):
        cells = tbl.rows[r_idx + 1].cells
        bg = "F8FAFC" if r_idx % 2 == 1 else "FFFFFF"
        for c_idx, val in enumerate(row):
            cells[c_idx].vertical_alignment = WD_ALIGN_VERTICAL.TOP
            set_cell_shading(cells[c_idx], bg)
            set_cell_margins(cells[c_idx], top=70, bottom=70, left=100, right=100)
            p = cells[c_idx].paragraphs[0]
            p.alignment = WD_ALIGN_PARAGRAPH.LEFT
            p.paragraph_format.space_after = Pt(0)
            p.paragraph_format.line_spacing = 1.15
            r = p.add_run(val)
            style_run(r, size=11, bold=False)

    if col_widths:
        for row in tbl.rows:
            for idx, w in enumerate(col_widths):
                row.cells[idx].width = Inches(w)

    sp = doc.add_paragraph()
    sp.paragraph_format.space_after = Pt(6)
    return tbl


def add_code_block(doc, title, code_text):
    add_subheading(doc, title)
    tbl = doc.add_table(rows=1, cols=1)
    tbl.style = 'Table Grid'
    cell = tbl.cell(0, 0)
    set_cell_shading(cell, "F8FAFC")
    set_cell_margins(cell, top=100, bottom=100, left=140, right=140)
    p = cell.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.LEFT
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.line_spacing = 1.05
    r = p.add_run(code_text.strip())
    style_run(r, size=9.5, font_name="Consolas")
    sp = doc.add_paragraph()
    sp.paragraph_format.space_after = Pt(6)


def read_snippet(rel_path, start_line=1, end_line=60):
    with open(os.path.join(ROOT, rel_path), "r", encoding="utf-8", errors="replace") as f:
        lines = f.readlines()
    chunk = lines[start_line - 1:end_line]
    return "".join(chunk)


def build_report():
    doc = Document()

    # Configure Base Normal & Heading styles
    normal = doc.styles['Normal']
    normal.font.name = 'Times New Roman'
    normal.font.size = Pt(12)
    normal._element.rPr.rFonts.set(qn('w:eastAsia'), 'Times New Roman')

    # =========================================================================
    # 1. FRONT PAGE (Section 0 — Matches IISE / AKTU College Template)
    # =========================================================================
    sec0 = doc.sections[0]
    sec0.page_width = Mm(210)
    sec0.page_height = Mm(297)
    sec0.left_margin = Inches(1.0)
    sec0.right_margin = Inches(1.0)
    sec0.top_margin = Inches(0.95)
    sec0.bottom_margin = Inches(0.8)

    # Outer black page border ONLY on Front Page (Section 0)
    pg_borders = parse_xml(
        f'<w:pgBorders {nsdecls("w")} w:offsetFrom="page">'
        '<w:top w:val="single" w:sz="12" w:space="24" w:color="000000"/>'
        '<w:left w:val="single" w:sz="12" w:space="24" w:color="000000"/>'
        '<w:bottom w:val="single" w:sz="12" w:space="24" w:color="000000"/>'
        '<w:right w:val="single" w:sz="12" w:space="24" w:color="000000"/>'
        '</w:pgBorders>'
    )
    sec0._sectPr.append(pg_borders)

    RED_IISE = RGBColor(0xBF, 0x00, 0x00)
    GREEN_IISE = RGBColor(0x00, 0xAF, 0x4F)
    BLUE_IISE = RGBColor(0x00, 0x6F, 0xBF)

    def fp_line(text, size=16, bold=True, space_after=8, color=RGBColor(0, 0, 0), font_name="Calibri"):
        p = doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(space_after)
        p.paragraph_format.line_spacing = 1.25
        r = p.add_run(text)
        style_run(r, size=size, bold=bold, color=color, font_name=font_name)

    fp_line("International Institute for Special Education (IISE)", size=19, bold=True, space_after=6, color=RED_IISE)
    fp_line("College Code: 057", size=16, bold=True, space_after=22, color=RED_IISE)

    p_aktu = doc.add_paragraph()
    p_aktu.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_aktu.paragraph_format.space_before = Pt(4)
    p_aktu.paragraph_format.space_after = Pt(24)
    p_aktu.add_run().add_picture(os.path.join(FIG_DIR, "aktu_logo.png"), width=Inches(2.25))

    fp_line("Master of Computer Applications", size=16, bold=True, space_after=8, color=GREEN_IISE)
    fp_line("MCA Third Semester", size=16, bold=True, space_after=8, color=GREEN_IISE)
    fp_line("Session: 2026-27", size=16, bold=True, space_after=8, color=GREEN_IISE)
    fp_line("Subject: Mini Project Lab", size=16, bold=True, space_after=8, color=GREEN_IISE)
    fp_line("Subject Code: BMC353", size=16, bold=True, space_after=10, color=GREEN_IISE)
    fp_line("Project: FingerUnlock (Android Biometric Windows Unlock)", size=13.5, bold=True, space_after=46, color=RGBColor(20, 45, 95))

    fp_tbl = doc.add_table(rows=1, cols=2)
    fp_tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    fp_tbl._tbl.tblPr.append(parse_xml(
        f'<w:tblBorders {nsdecls("w")}>'
        '<w:top w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        '<w:left w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        '<w:bottom w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        '<w:right w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        '<w:insideH w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        '<w:insideV w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        '</w:tblBorders>'
    ))
    fc0, fc1 = fp_tbl.rows[0].cells
    fc0.width = Inches(3.25)
    fc1.width = Inches(3.25)
    fp_p0 = fc0.paragraphs[0]
    fp_p0.alignment = WD_ALIGN_PARAGRAPH.LEFT
    fp_p0.paragraph_format.line_spacing = 1.4
    style_run(fp_p0.add_run("Submitted To:\nDr. Ina Kapoor\n    (Director-IT)"), size=15.5, bold=True, color=BLUE_IISE, font_name="Calibri")

    fp_p1 = fc1.paragraphs[0]
    fp_p1.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    fp_p1.paragraph_format.line_spacing = 1.4
    style_run(fp_p1.add_run("Submitted By:\nGarv Verma\nRoll No.: 2500570140020"), size=15.5, bold=True, color=BLUE_IISE, font_name="Calibri")

    # =========================================================================
    # Section 1 (Pages 2+): Exact BMC353 Margins, No Page Border, Bottom Page #
    # =========================================================================
    section = doc.add_section(WD_SECTION.NEW_PAGE)
    section.page_width = Mm(210)
    section.page_height = Mm(297)
    section.left_margin = Inches(1.5)
    section.right_margin = Inches(1.0)
    section.top_margin = Inches(1.0)
    section.bottom_margin = Inches(1.0)
    for b in section._sectPr.findall(qn('w:pgBorders')):
        section._sectPr.remove(b)

    footer = section.footer
    footer.is_linked_to_previous = False
    fp = footer.paragraphs[0]
    fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    fr = fp.add_run()
    style_run(fr, size=11)
    add_page_number_field(fr)

    # =========================================================================
    # 2. PROJECT CERTIFICATE (Matching IISE Official Format)
    # =========================================================================
    p_cert = doc.add_paragraph(style='Heading 1')
    p_cert.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_cert.paragraph_format.space_before = Pt(0)
    p_cert.paragraph_format.space_after = Pt(32)
    p_cert.paragraph_format.line_spacing = 1.5
    p_cert.paragraph_format.page_break_before = False
    r_cert = p_cert.add_run("PROJECT CERTIFICATE")
    style_run(r_cert, size=16, bold=True)
    r_cert.underline = True

    def add_rich_body(spans, space_after=10):
        p = doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(space_after)
        p.paragraph_format.line_spacing = 1.5
        for txt, is_bold in spans:
            r = p.add_run(txt)
            style_run(r, size=12, bold=is_bold)
        return p

    add_rich_body([
        ("This is to certify that the mini project report entitled ", False),
        ("“FingerUnlock – Biometric Windows Authentication via Android Fingerprint & Zero-Password-at-Rest ECDH Cryptographic Vault”", True),
        (" submitted by ", False),
        ("Garv Verma", True),
        (" (Roll No.: ", False),
        ("2500570140020", True),
        ("), a student of ", False),
        ("Master of Computer Applications (MCA), Semester III", True),
        (", is a record of the original work carried out by him under the guidance and supervision of the undersigned.", False),
    ])
    add_rich_body([
        ("This project report is submitted in partial fulfilment of the requirements for the award of the degree of ", False),
        ("Master of Computer Applications (MCA)", True),
        (".", False),
    ])
    add_rich_body([
        ("The work presented in this report has been examined and is found satisfactory.", False),
    ], space_after=14)

    sp = doc.add_paragraph()
    sp.paragraph_format.space_after = Pt(40)

    sig_tbl = doc.add_table(rows=1, cols=2)
    sig_tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    # Remove all borders so signature block matches the clean IISE certificate
    tblPr = sig_tbl._tbl.tblPr
    borders = parse_xml(
        f'<w:tblBorders {nsdecls("w")}>'
        '<w:top w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        '<w:left w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        '<w:bottom w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        '<w:right w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        '<w:insideH w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        '<w:insideV w:val="none" w:sz="0" w:space="0" w:color="auto"/>'
        '</w:tblBorders>'
    )
    tblPr.append(borders)
    c0, c1 = sig_tbl.rows[0].cells
    c0.width = Inches(2.9)
    c1.width = Inches(2.9)
    p0 = c0.paragraphs[0]
    p0.alignment = WD_ALIGN_PARAGRAPH.LEFT
    p0.paragraph_format.line_spacing = 1.35
    style_run(p0.add_run("Date:"), size=12, bold=False)
    p1 = c1.paragraphs[0]
    p1.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    p1.paragraph_format.line_spacing = 1.35
    style_run(p1.add_run("Dr. Inaa Kapoor\nDirector\nDept. of MCA"), size=12, bold=True)

    # =========================================================================
    # 3. STUDENT DECLARATION
    # =========================================================================
    add_main_heading(doc, "STUDENT DECLARATION", page_break=True)
    add_body(doc, "I hereby declare that the Mini Project Report entitled \"FingerUnlock: Biometric Windows Authentication via Android Fingerprint & ECDH Cryptographic Vault\" submitted to the Department of Computer Applications, IISE International Institute for Special Education, for the course BMC353 (MCA 3rd Semester) is an authentic record of original work carried out by me.")
    add_body(doc, "I further declare that the software implementation, cryptographic verification tests, live demonstration simulator, and documentation presented in this report have not been submitted to any other university or institution for the award of any degree or diploma.")
    sp3 = doc.add_paragraph()
    sp3.paragraph_format.space_before = Pt(40)
    style_run(sp3.add_run("Date: ____________________\nPlace: ___________________\n\nSignature of Student: ___________________________\nName: Garv Verma\nRoll No.: 2500570140020"), size=12, bold=True)

    # =========================================================================
    # 4. ACKNOWLEDGEMENT
    # =========================================================================
    add_main_heading(doc, "ACKNOWLEDGEMENT", page_break=True)
    add_body(doc, "I express my sincere gratitude to Dr. Inaa Kapoor, Director, Department of MCA, and Mr. Naveen Upreti (HOD-IT), IISE International Institute for Special Education, for their continuous support, academic encouragement, and valuable guidance throughout the completion of this MCA 3rd Semester Mini Project (BMC353).")
    add_body(doc, "I am also thankful to the faculty members of the Department of Computer Applications at IISE International Institute for Special Education for providing the academic environment and technical support necessary for completing this work.")
    add_body(doc, "Finally, I thank my peers and family for their motivation and assistance during real-device testing and documentation preparation.")

    # =========================================================================
    # 5. ABSTRACT
    # =========================================================================
    add_main_heading(doc, "ABSTRACT", page_break=True)
    add_body(doc, "Modern personal computers without built-in Windows Hello biometric hardware force users to repeatedly type passwords on the Windows lock and logon screens. Existing remote-unlock workarounds either rely on deprecated Microsoft Companion Device APIs, attempt insecure keystroke injection blocked by the Windows Secure Desktop, or store plaintext/reversible credentials on the PC hard drive.")
    add_body(doc, "FingerUnlock solves this problem through a secure, multi-tier cross-platform architecture consisting of: (1) a native C++ COM Credential Provider (FingerUnlockCP.dll) hosted inside Windows LogonUI.exe featuring keyboard-driven [M] Mobile Biometric Trigger and [L] Manual Password fallback; (2) a boot-time C# (.NET 8) LocalSystem Windows Service (FingerUnlockSvc.exe) handling session-lock detection, push notifications, and cryptographic verification; (3) a boot-time Windows Companion & Relay Bridge (desktop_app.js registered via FingerUnlockDesktopBridge at ONSTART as SYSTEM) providing 100% offline 1-tap QR pairing, [M] trigger monitoring, and a sleep/wake-resilient WebSocket tunnel to Railway Cloud (https://relay-production-c3358010.up.railway.app); and (4) a React Native / Android biometric vault application (FingerUnlockApp + TriggerMonitor.kt + TransparentAuthActivity.kt) backed by hardware-enforced BiometricPrompt, SecureStore, and SYSTEM_ALERT_WINDOW overlay support.")
    add_body(doc, "To guarantee zero password exposure at rest on the workstation, the Windows credential is stored exclusively inside the smartphone's biometric vault and transmitted per unlock using standard big-endian P-256 Elliptic Curve Diffie-Hellman (ECDH), HKDF-SHA256 salted with a one-time 128-bit challenge nonce, and AES-256-GCM authenticated encryption across both local LAN and the end-to-end encrypted Railway WebSocket HTTP proxy (/pair2, /challenge, /approve). Upon verification, the service decrypts the credential strictly in RAM, writes a one-shot LocalMachine DPAPI envelope (cred.bin) consumed and deleted by LogonUI, and immediately zeroes memory. Automated testing across 15 test cases (passing in under 620 ms) and live multi-device hardware verification on Windows 11 + Android (Realme RMX3782 & vivo 1819) confirm end-to-end encrypted unlock, cold-boot pre-login readiness, remote 4G/5G unlock via Railway, and background [M] overlay authentication.")

    # =========================================================================
    # 6. TABLE OF CONTENTS
    # =========================================================================
    add_main_heading(doc, "TABLE OF CONTENTS", page_break=True)
    p_toc = doc.add_paragraph()
    p_toc.paragraph_format.space_after = Pt(6)
    add_toc_field(p_toc)
    add_body(doc, "Note: Page numbers are automatically indexed from document headings.", align=WD_ALIGN_PARAGRAPH.LEFT)

    # =========================================================================
    # 7. INTRODUCTION
    # =========================================================================
    add_main_heading(doc, "1. INTRODUCTION", page_break=True)
    add_body(doc, "User authentication is the primary security perimeter of any workstation operating system. While smartphones universally ship with fast, hardware-backed fingerprint sensors, a large proportion of budget and mid-range Windows laptops and custom desktop PCs lack integrated Windows Hello biometric hardware. Consequently, users must manually enter complex passwords every time they lock their screen (Win+L), resume from sleep, or cold-boot the machine.")
    add_body(doc, "FingerUnlock bridges this usability-security gap by transforming a user's existing Android smartphone into a cryptographic biometric authenticator for Windows 10 and Windows 11. Modeled after the familiar \"Google Prompt\" experience, locking the Windows workstation immediately dispatches a high-priority push prompt to the paired phone. Scanning a fingerprint on the phone unlocks a hardware-protected credential vault and completes an authenticated cryptographic handshake to unlock Windows automatically—even at cold-boot logon before any user session exists.")
    add_body(doc, "Unlike naive remote-control scripts, FingerUnlock operates in full compliance with Windows security boundaries by implementing a genuine C++ Component Object Model (COM) Credential Provider inside LogonUI, paired with a LocalSystem service, an Android biometric client, and a WebSocket relay server for cross-network reachability.")

    # =========================================================================
    # 8. PROBLEM STATEMENT
    # =========================================================================
    add_main_heading(doc, "2. PROBLEM STATEMENT", page_break=True)
    add_body(doc, "Desktop and laptop users without dedicated fingerprint readers face a recurring conflict between convenience and strong password hygiene: complex passwords discourage frequent screen locking (Win+L), whereas weak PINs degrade workstation security. Attempting to automate Windows unlock using standard background scripts fails for three fundamental reasons:")
    add_bullet(doc, "Windows isolates the lock and logon screens on the Winlogon Secure Desktop, blocking user-mode SendInput or simulated keyboard injection.", "Secure Desktop Isolation: ")
    add_bullet(doc, "Microsoft deprecated the older Companion Device Framework (CDF), leaving third-party developers without a high-level managed API for remote unlock.", "Deprecated Frameworks: ")
    add_bullet(doc, "Storing a user's Windows password in configuration files on the PC allows an attacker with physical disk access to recover credentials offline.", "Credential Exposure at Rest: ")
    add_body(doc, "Therefore, there is a need for a modular software system that integrates cleanly with Windows LogonUI, enforces hardware-gated biometric verification on Android, operates reliably over both LAN and remote networks, and ensures zero plaintext or static password storage on the PC.")

    # =========================================================================
    # 9. OBJECTIVES AND SCOPE
    # =========================================================================
    add_main_heading(doc, "3. OBJECTIVES AND SCOPE", page_break=True)
    add_subheading(doc, "3.1 Primary Objectives")
    add_bullet(doc, "Develop a native C++ COM Credential Provider (FingerUnlockCP.dll) supporting both workstation unlock (CPUS_UNLOCK_WORKSTATION) and cold-boot logon (CPUS_LOGON), with [M] Mobile Biometric Trigger and [L] Laptop Manual Password fallback (preserving the pre-built binary compatible with Windows 11 Smart App Control).", "Objective 1 — Windows LogonUI Integration: ")
    add_bullet(doc, "Build a boot-time C# (.NET 8) LocalSystem Windows Service (FingerUnlockSvc.exe) capable of detecting lock/logon state transitions via Windows Terminal Services (WTS) and SessionSwitch.", "Objective 2 — Boot-Time Service: ")
    add_bullet(doc, "Build a boot-persistent Windows Companion & Railway Bridge (desktop_app.js + install_boot_bridge.ps1) that renders a 100% offline 1-tap pairing QR code, monitors C:\\FingerUnlock\\trigger.flag, syncs live lock state, and keeps a sleep/wake-resilient WSS bridge to Railway Cloud.", "Objective 3 — Boot Bridge & QR Companion: ")
    add_bullet(doc, "Implement a zero-password-at-rest cryptographic protocol using NIST P-256 ECDH, HKDF-SHA256, AES-256-GCM, and one-shot LocalMachine DPAPI handoff with single-transport nonce protection and automatic multi-phone key sync (getPubFromPriv).", "Objective 4 — Hardened Cryptography: ")
    add_bullet(doc, "Create an Android application (FingerUnlockApp) featuring 1-tap QR pairing, BiometricPrompt authentication, native TriggerMonitor.kt background polling, OEM-compatible TYPE_APPLICATION_OVERLAY prompt card, Quick Settings Tile, and E2E encrypted remote unlock over Railway.", "Objective 5 — Android Biometric Client & Overlay: ")
    add_bullet(doc, "Provide a cloud-deployed Node.js HTTP/WebSocket Relay Server (Railway) and a safe interactive Viva Simulator for testing and demonstration without modifying host lab machines.", "Objective 6 — Cloud Relay & Evaluation Suite: ")

    add_subheading(doc, "3.2 Project Scope")
    add_body(doc, "The system targets Windows 10/11 (x64) workstations and Android 8.0+ smartphones with fingerprint hardware. Transport supports offline local Wi-Fi/hotspot LAN, Tailscale WireGuard mesh, and a live Railway Cloud WebSocket Relay (https://relay-production-c3358010.up.railway.app). Multi-phone switching is supported transparently via per-unlock /pair2 public-key synchronization, while custom unsigned Credential Provider DLL recompilation is constrained on hosts enforcing Windows 11 Smart App Control without an Authenticode code-signing certificate.")

    # =========================================================================
    # 10. LITERATURE REVIEW
    # =========================================================================
    add_main_heading(doc, "4. LITERATURE REVIEW", page_break=True)
    add_body(doc, "Biometric delegation and passwordless workstation authentication have been studied extensively across OS security architecture and applied cryptography literature:")
    add_bullet(doc, "Microsoft's Winlogon and Credential Provider architecture (introduced in Windows Vista and retained through Windows 11) replaced legacy GINA DLLs with modular COM interfaces (ICredentialProvider, ICredentialProviderCredential, and ICredentialProviderFilter) executed within LogonUI.exe [1], protected by LocalMachine DPAPI [2] and Windows 11 Smart App Control.", "Windows Credential Provider Architecture: ")
    add_bullet(doc, "Android's BiometricPrompt, Hardware-Backed Keystore/SecureStore, and SYSTEM_ALERT_WINDOW overlay policies [6][9] leverage Trusted Execution Environments (TEE) so secret material is released only after biometric verification, while requiring explicit background-launch handling on OEM Android skins (such as ColorOS).", "Mobile Hardware-Gated Authentication: ")
    add_bullet(doc, "Standards such as NIST SP 800-56A (ECDH) [3], RFC 5869 (HKDF) [4], and NIST SP 800-38D (AES-GCM) [5] enable ephemeral/per-transaction key derivation and authenticated encryption, preventing passive eavesdropping, ciphertext tampering, and replay attacks.", "Authenticated Key Exchange & AEAD: ")
    add_bullet(doc, "Cross-platform interoperability testing in this project confirmed that .NET 8's ECDiffieHellman.DeriveRawSecretAgreement returns the raw P-256 shared X-coordinate in standard big-endian NIST SP 800-56A order on Windows, matching @noble/curves [7] and Android JCA KeyAgreement directly over WireGuard [8] or WebSocket cloud relays [10].", "Cross-Platform Crypto Interoperability: ")

    # =========================================================================
    # 11. EXISTING SYSTEM
    # =========================================================================
    add_main_heading(doc, "5. EXISTING SYSTEM", page_break=True)
    add_body(doc, "Existing approaches to unlocking a non-biometric Windows PC fall into four categories, each exhibiting major limitations:")
    add_bullet(doc, "Typing an 8–16 character password or PIN every time the system locks creates friction and exposes passwords to shoulder surfing in public or lab environments.", "Manual Password / PIN Entry: ")
    add_bullet(doc, "USB fingerprint dongles occupy limited USB ports, often rely on proprietary closed drivers, and offer limited reliability on budget hardware.", "External USB Fingerprint Scanners: ")
    add_bullet(doc, "Tools based on the deprecated Microsoft Companion Device Framework suffer from broken OS support on modern Windows 11 builds.", "Legacy CDF Utilities: ")
    add_bullet(doc, "Basic remote-unlock tools frequently store the Windows password in plaintext or weak obfuscation inside PC registry keys or INI files, exposing credentials if the laptop is stolen.", "Insecure Scripted Utilities: ")

    add_table_with_caption(
        doc, 1, "Comparison Between Existing Approaches and Proposed FingerUnlock System",
        ["Feature / Criterion", "Manual Password", "USB Dongle", "Legacy Script / CDF", "FingerUnlock (Proposed)"],
        [
            ["Additional Hardware Cost", "None", "Rs. 1,500–4,000", "None", "None (uses existing phone)"],
            ["Cold-Boot Logon Support", "Yes", "Driver dependent", "Usually No", "Yes (LocalSystem + CPUS_LOGON)"],
            ["Password Stored on PC Disk", "N/A", "TPM / Driver", "Often Plaintext", "No (Zero password-at-rest)"],
            ["Remote / Internet Unlock", "No", "No", "Unsafe port-forward", "Yes (Tailscale / WS Relay)"],
            ["Ciphertext Integrity Check", "N/A", "Vendor closed", "None / Basic", "AES-256-GCM + Nonce AAD"],
        ],
        col_widths=[1.4, 0.95, 1.05, 1.15, 1.45]
    )

    # =========================================================================
    # 12. PROPOSED SYSTEM WITH SDLC
    # =========================================================================
    add_main_heading(doc, "6. PROPOSED SYSTEM WITH SDLC", page_break=True)
    add_subheading(doc, "6.1 Overview of the Proposed System")
    add_body(doc, "FingerUnlock introduces a decoupled, defense-in-depth architecture. When the user locks the PC or boots to the logon screen, FingerUnlockSvc detects the session state and triggers a push notification containing a fresh 128-bit random nonce. The user scans their fingerprint on the Android app, which retrieves the Windows password from encrypted SecureStore, derives a session AES-256-GCM key via P-256 ECDH and HKDF-SHA256 (salted with the nonce), and posts the encrypted payload over LAN, Tailscale, or the Relay Server. FingerUnlockSvc verifies the authentication token, nonce, and GCM tag in RAM, emits a short-lived LocalMachine DPAPI envelope (cred.bin), and drops unlock.flag so FingerUnlockCP.dll unlocks Windows immediately.")

    add_subheading(doc, "6.2 Software Development Life Cycle (SDLC) Model")
    add_body(doc, "Because the system spans native C++ COM programming inside LogonUI, .NET Windows services, cryptography, and mobile UI, an Iterative and Incremental SDLC Model was adopted. Each increment was independently verified before advancing to the next stage:")
    add_bullet(doc, "Built C++ COM Credential Provider (FingerUnlockCP.dll) with manual tile and unlock.flag watcher thread.", "Increment 1 (Phase 1 & 1b): ")
    add_bullet(doc, "Built C# HTTP listener and Expo mobile client for LAN biometric unlock.", "Increment 2 (Phase 2): ")
    add_bullet(doc, "Integrated SessionSwitch/WTS lock detection, Expo/FCM push notifications, Tailscale mesh, and Railway WebSocket Cloud Relay.", "Increment 3 (Phase 3 & 4): ")
    add_bullet(doc, "Added cold-boot CPUS_LOGON support, phone-vault P-256 ECDH + AES-256-GCM encryption, E2E encrypted Railway HTTP proxy (/pair2, /challenge, /approve), SYSTEM boot bridge (FingerUnlockDesktopBridge), native Android TriggerMonitor overlay card, single-transport nonce protection, and automated tests.", "Increment 4 (Security Hardening, Cloud & Multi-Phone): ")

    add_figure(doc, os.path.join(FIG_DIR, "fig_1_sdlc.png"), 1, "Iterative and Incremental SDLC Model Adopted for FingerUnlock")

    # =========================================================================
    # 13. SOFTWARE AND HARDWARE REQUIREMENTS
    # =========================================================================
    add_main_heading(doc, "7. SOFTWARE AND HARDWARE REQUIREMENTS", page_break=True)
    add_table_with_caption(
        doc, 2, "Hardware Requirements for Development and Deployment",
        ["Component", "Minimum Specification", "Recommended Specification"],
        [
            ["Workstation CPU", "64-bit Dual-Core x86_64 Processor", "Intel Core i5 / AMD Ryzen 5 (x64) or higher"],
            ["Workstation RAM", "4 GB RAM", "8 GB – 16 GB RAM (for Android/C++ builds)"],
            ["Storage Space", "500 MB free disk space (Runtime)", "10 GB free space (with SDKs & Android Studio)"],
            ["Mobile Device", "Android 8.0+ with Fingerprint Sensor", "Android 11–15 with TEE / StrongBox Biometrics"],
            ["Network Connectivity", "Local Wi-Fi / USB Hotspot", "LAN + Tailscale WireGuard or Node.js Relay"],
        ],
        col_widths=[1.5, 2.1, 2.2]
    )

    add_table_with_caption(
        doc, 3, "Software and Technology Stack Requirements",
        ["Layer / Component", "Technology / Tool Used", "Purpose in System"],
        [
            ["Windows Credential Provider", "C++17, Windows SDK COM, MSVC (cl.exe)", "Implements ICredentialProvider inside LogonUI"],
            ["Windows Background Service", "C# (.NET 8.0), System.ServiceProcess, DPAPI", "WTS session detection, HTTP :5599, ECDH/GCM decrypt"],
            ["Mobile Application", "React Native 0.81, Expo SDK 54, Kotlin", "BiometricPrompt, SecureStore, Notifee, @noble crypto"],
            ["Relay, Boot Bridge & Demo", "Node.js v24+, ws (WebSocket), Railway, node:test", "Cloud WSS relay proxy, Boot Companion (:5598), tests, demo"],
            ["Push & Tunneling", "Firebase Admin (FCM v1), Expo Push, Tailscale", "Lock alerts and encrypted internet reachability"],
        ],
        col_widths=[1.6, 2.1, 2.1]
    )

    # =========================================================================
    # 14. SYSTEM DESIGN (DFD, ER DIAGRAM, UML)
    # =========================================================================
    add_main_heading(doc, "8. SYSTEM DESIGN (DFD, ER DIAGRAM, UML)", page_break=True)
    add_subheading(doc, "8.1 System Architecture")
    add_body(doc, "Figure 2 illustrates the three-tier architecture linking the Android biometric vault, the transport mesh (Push, LAN/Tailscale, and WebSocket Relay), and the Windows Secure Desktop components.")
    add_figure(doc, os.path.join(FIG_DIR, "fig_2_architecture.png"), 2, "Three-Tier System Architecture of FingerUnlock")

    add_subheading(doc, "8.2 Data Flow Diagrams (DFD Level 0 and Level 1)")
    add_body(doc, "The Level 0 Context Diagram (Figure 3) depicts the FingerUnlock system as a unified process interacting with four external entities: End User, Android Device, Windows LogonUI, and the Push/Relay Network. Figure 4 decomposes this into five core processes (Pairing, Lock Detection, ECDH Encryption, Token/GCM Verification, and DPAPI Unlock) and three logical data stores.")
    add_figure(doc, os.path.join(FIG_DIR, "fig_3_dfd_level0.png"), 3, "Level 0 Context Data Flow Diagram")
    add_figure(doc, os.path.join(FIG_DIR, "fig_4_dfd_level1.png"), 4, "Level 1 Data Flow Diagram with Cryptographic Processes and Data Stores")

    add_subheading(doc, "8.3 Entity-Relationship (ER) Diagram")
    add_body(doc, "Rather than storing sensitive credentials in an unencrypted relational database, FingerUnlock distributes persistent and ephemeral state across isolated security domains: PC_HOST (service.ini & DPAPI keys.ini), PAIRED_PHONE (hardware-backed SecureStore), RELAY_SESSION (in-memory WebSocket map), AUTH_CHALLENGE (one-time nonce state), and CREDENTIAL_ENVELOPE (one-shot cred.bin). Figure 5 captures these entities and cardinalities.")
    add_figure(doc, os.path.join(FIG_DIR, "fig_5_er_diagram.png"), 5, "Entity-Relationship (ER) Diagram of FingerUnlock State & Vault Entities")

    add_subheading(doc, "8.4 UML Diagrams (Use Case, Class, and Sequence)")
    add_body(doc, "Figures 6, 7, and 8 model the functional use cases, static class structure across C++/C#/JavaScript modules, and dynamic message sequence during a biometric unlock transaction.")
    add_figure(doc, os.path.join(FIG_DIR, "fig_6_uml_usecase.png"), 6, "UML Use Case Diagram")
    add_figure(doc, os.path.join(FIG_DIR, "fig_7_uml_class.png"), 7, "UML Class Diagram Across Mobile, Service, Relay, and COM Layers")
    add_figure(doc, os.path.join(FIG_DIR, "fig_8_uml_sequence.png"), 8, "UML Sequence Diagram — ECDH Challenge-Response & LogonUI Unlock")

    # =========================================================================
    # 15. IMPLEMENTATION AND CODING
    # =========================================================================
    add_main_heading(doc, "9. IMPLEMENTATION AND CODING", page_break=True)
    add_body(doc, "The repository is organized into modular subsystems: windows/FingerUnlockCP/ (C++ COM DLL), windows/FingerUnlockSvc/ (C# .NET 8 Service), windows/FingerUnlockDesktop/ (Offline QR Companion & Trigger Watcher), FingerUnlockApp/ (React Native + Kotlin TransparentAuthActivity), relay/ (Node.js WebSocket Relay), demo/ (Browser Viva Simulator), and tests/ (Automated Verification Suite). Key implementation excerpts (sanitized of any runtime keys) are presented below.")

    add_code_block(doc, "9.1 Phone-Side ECDH, Key Derivation & AES-256-GCM Encryption (FingerUnlockApp/crypto.js)", read_snippet("FingerUnlockApp/crypto.js", 1, 51))
    add_code_block(doc, "9.2 Windows RAM-Only Decryption & DPAPI Handoff (windows/FingerUnlockSvc/Crypto.cs)", read_snippet("windows/FingerUnlockSvc/Crypto.cs", 76, 130))
    add_code_block(doc, "9.3 Railway Relay Auth, State Sync & E2E Proxy Routing (relay/server.js)", read_snippet("relay/server.js", 164, 245))
    add_code_block(doc, "9.4 Windows COM Credential Provider [M]/[L] & DPAPI Read (CFingerUnlockCredential.cpp)", read_snippet("windows/FingerUnlockCP/CFingerUnlockCredential.cpp", 295, 368))
    add_code_block(doc, "9.5 Android Background Trigger Poller & Overlay Fallback (TriggerMonitor.kt)", read_snippet("FingerUnlockApp/android/app/src/main/java/com/garv/fingerunlock/TriggerMonitor.kt", 36, 135))
    add_code_block(doc, "9.6 Android Overlay Biometric Prompt & Native ECDH (TransparentAuthActivity.kt)", read_snippet("FingerUnlockApp/android/app/src/main/java/com/garv/fingerunlock/TransparentAuthActivity.kt", 212, 292))

    # =========================================================================
    # 16. TESTING AND RESULTS
    # =========================================================================
    add_main_heading(doc, "10. TESTING AND RESULTS", page_break=True)
    add_body(doc, "During end-to-end live testing and hardware auditing, six real-world engineering defects were diagnosed and resolved: (1) a relay authentication bypass in relay/server.js fixed to strict matching (if (session.token && session.token !== token)); (2) a P-256 shared-secret byte-order mismatch in FingerUnlockApp/crypto.js resolved to match .NET 8 DeriveRawSecretAgreement; (3) OEM Background Activity Launch blocking on ColorOS (BackgroundActivityStartControllerExtImpl) overcome via TriggerMonitor.kt + WindowManager TYPE_APPLICATION_OVERLAY card fallback; (4) Windows 11 Smart App Control (VerifiedAndReputablePolicyState = 1, err=4551) preventing unsigned recompiled C++ COM DLLs, resolved by retaining the trusted 427,520-byte FingerUnlockCP.dll and moving the WebSocket Relay Bridge into signed Node.js (FingerUnlockDesktopBridge boot task); (5) a LAN vs. Railway simultaneous /challenge nonce-overwrite race resolved via sequential single-transport sendEncryptedUnlock(); and (6) multi-phone key overwrite conflicts resolved via automatic per-unlock /pair2 key synchronization.")
    add_body(doc, "All 15 automated unit and integration tests passed in 612.73 ms with zero failures, alongside live cloud verification on Railway (https://relay-production-c3358010.up.railway.app returning online: true, live pcPub, and challenge nonces) and multi-device hardware verification on Windows 11 (DESKTOP-1T0HST1) + Android (Realme RMX3782 and vivo 1819) confirming cold-boot pre-login readiness and encrypted biometric unlocks (APPROVED (encrypted) -> read decrypted cred.bin).")

    add_table_with_caption(
        doc, 4, "Automated Test Suite Execution Summary (npm test — 15/15 Passed)",
        ["Test ID", "Module / Scope", "Test Case Description", "Expected Result", "Status"],
        [
            ["TC-01", "Crypto (ECDH)", "P-256 keypair uses 65-byte uncompressed 04||X||Y format", "130-char hex starting with 04", "PASS"],
            ["TC-02", "Crypto (AEAD)", "Phone-to-PC ECDH + HKDF-SHA256 + AES-256-GCM round-trip", "Exact plaintext recovered", "PASS"],
            ["TC-03", "Crypto (UTF-8)", "Unicode & special-character password encryption round-trip", "Exact UTF-8 string recovered", "PASS"],
            ["TC-04", "Security (MITM)", "Tampered ciphertext fails AES-256-GCM auth tag verification", "Decryption throws & rejects", "PASS"],
            ["TC-05", "Security (Replay)", "Mismatched nonce AAD fails decryption", "Decryption throws & rejects", "PASS"],
            ["TC-06", "Security (Key)", "Wrong phone public key cannot decrypt payload", "Decryption throws & rejects", "PASS"],
            ["TC-07", "Relay HTTP", "GET / and GET /health return service metadata", "HTTP 200 OK JSON", "PASS"],
            ["TC-08", "Relay WebSocket", "Laptop register, heartbeat ping/pong, and /status/:id", "online: true & pong timestamp", "PASS"],
            ["TC-09", "Relay Auth Fix", "POST /unlock rejects missing or wrong token with 403", "HTTP 403 Forbidden", "PASS"],
            ["TC-10", "Relay E2E", "POST /unlock routes command to laptop and resolves on ACK", "HTTP 200 OK with requestId", "PASS"],
            ["TC-11", "Relay Errors", "Missing deviceId (400), offline (503), ACK timeout (504)", "Correct error HTTP codes", "PASS"],
            ["TC-12", "Viva Demo", "Pair -> Lock -> Approve -> Tamper (403) -> Relay Unlock", "All simulator steps pass", "PASS"],
            ["TC-13", "Packaging", "Verify required C++, C#, JS, APK, and doc files exist", "All 16 artifacts present", "PASS"],
            ["TC-14", "Binary Parity", "SHA-256 hash of FingerUnlockCP.dll across 3 folders", "Identical SHA-256 hashes", "PASS"],
            ["TC-15", "Secret Hygiene", "No live service.ini/keys.ini/Firebase JSON in installer", "Zero leaked secrets", "PASS"],
        ],
        col_widths=[0.65, 1.15, 2.35, 1.25, 0.6]
    )

    add_figure(doc, os.path.join(SHOT_DIR, "shot_4_test_results.png"), 9, "Automated Test Suite Output Showing 15/15 Passing Tests")

    # =========================================================================
    # 17. SCREENSHOTS
    # =========================================================================
    add_main_heading(doc, "11. SCREENSHOTS", page_break=True)
    add_body(doc, "The following screenshots demonstrate the live FingerUnlock Viva Simulator, the Windows Companion App (1-Tap Offline QR & Live Diagnostics), the [M] Android TYPE_APPLICATION_OVERLAY prompt card, and real hardware execution on Android running the hardened P-256 ECDH, HKDF-SHA256, and AES-256-GCM pipeline.")
    add_figure(doc, os.path.join(SHOT_DIR, "shot_8_windows_companion.png"), 10, "Windows Desktop Companion App Showing Offline 1-Tap QR Code, Service Status, and Live Encrypted Unlock Logs")
    add_figure(doc, os.path.join(SHOT_DIR, "shot_5_phone_onboarding.png"), 11, "Real Android Device (RMX3782) — 1-Tap QR Onboarding Screen", width_in=2.3)
    add_figure(doc, os.path.join(SHOT_DIR, "shot_6_phone_paired.png"), 12, "Real Android Device — ECDH Hardened Vault Pairing Confirmation", width_in=2.3)
    add_figure(doc, os.path.join(SHOT_DIR, "shot_7_phone_online.png"), 13, "Real Android Device — Live ONLINE Workstation Card (192.168.29.163:5599)", width_in=2.3)
    add_figure(doc, os.path.join(SHOT_DIR, "shot_9_mobile_overlay.png"), 14, "Real Android Device (RMX3782) — [M] Key Triggered TYPE_APPLICATION_OVERLAY Card Over Home Screen", width_in=2.3)
    add_figure(doc, os.path.join(SHOT_DIR, "shot_1_demo_locked.png"), 15, "Viva Simulator — Workstation Locked State with P-256 Pairing Keys and Incoming Phone Unlock Prompt")
    add_figure(doc, os.path.join(SHOT_DIR, "shot_2_demo_unlocked.png"), 16, "Viva Simulator — VERIFIED_AND_UNLOCKED with HKDF Key, GCM IV/Tag, and DPAPI Handoff")
    add_figure(doc, os.path.join(SHOT_DIR, "shot_3_demo_tamper.png"), 17, "Viva Simulator — Simulated MITM Tamper Attack Blocked by AES-256-GCM Tag Check (403 DENIED)")
    add_figure(doc, os.path.join(ROOT, "docs", "FingerUnlock_APK_QRCode.png"), 18, "FingerUnlock Android APK Distribution QR Code", width_in=2.4)

    # =========================================================================
    # 18. CONCLUSION AND FUTURE SCOPE
    # =========================================================================
    add_main_heading(doc, "12. CONCLUSION AND FUTURE SCOPE", page_break=True)
    add_subheading(doc, "12.1 Conclusion")
    add_body(doc, "FingerUnlock successfully demonstrates how modern applied cryptography, native Windows systems programming, and mobile biometric hardware can be combined to deliver passwordless Windows authentication without proprietary USB hardware. By pairing a C++ COM Credential Provider with a LocalSystem C# service, an Android BiometricPrompt vault, and a P-256 ECDH + HKDF-SHA256 + AES-256-GCM transport protocol, the project eliminates plaintext password storage on the PC while supporting both LAN and remote internet unlock.")
    add_body(doc, "With the security hardening of the WebSocket relay, the addition of the 15-case automated test suite, and the browser-based Interactive Viva Simulator, the project is fully verifiable, documented, and ready for academic evaluation under BMC353.")

    add_subheading(doc, "12.2 Future Scope")
    add_bullet(doc, "Rotate ephemeral ECDH keys per unlock session (in addition to static pairing identity) to achieve full cryptographic forward secrecy.", "Ephemeral ECDH Forward Secrecy (v2): ")
    add_bullet(doc, "Extend the mobile client to iOS using Face ID / Touch ID via LocalAuthentication and Apple Push Notification Service (APNs).", "iOS & Face ID Client Support: ")
    add_bullet(doc, "Replace file-based unlock.flag / cred.bin signaling with an ACL-hardened Named Pipe exclusively accessible to NT AUTHORITY\\SYSTEM.", "Named Pipe IPC Hardening: ")
    add_bullet(doc, "Add domain-joined Active Directory support and enterprise audit logging.", "Enterprise / Active Directory Integration: ")

    # =========================================================================
    # 19. REFERENCES
    # =========================================================================
    add_main_heading(doc, "13. REFERENCES", page_break=True)
    refs = [
        "[1] Microsoft Learn, \"Credential Providers in Windows (ICredentialProvider & LogonUI Architecture),\" Microsoft Documentation, 2025. [Online]. Available: https://learn.microsoft.com/en-us/windows/win32/secauthn/credential-providers-in-windows",
        "[2] Microsoft Learn, \"Windows Data Protection API (DPAPI) — ProtectedData Class,\" .NET 8 Security Documentation, 2025.",
        "[3] E. Barker, L. Chen, A. Roginsky, A. Vassilev, and R. Davis, \"Recommendation for Pair-Wise Key-Establishment Schemes Using Discrete Logarithm Cryptography (NIST SP 800-56A Rev. 3),\" National Institute of Standards and Technology, 2018.",
        "[4] H. Krawczyk and P. Eronen, \"HMAC-based Extract-and-Expand Key Derivation Function (HKDF),\" IETF RFC 5869, May 2010.",
        "[5] M. Dworkin, \"Recommendation for Block Cipher Modes of Operation: Galois/Counter Mode (GCM) and GMAC (NIST SP 800-38D),\" NIST, Nov. 2007.",
        "[6] Android Developers, \"Show a biometric authentication dialog (BiometricPrompt) & Android Keystore System,\" Google, 2025. [Online]. Available: https://developer.android.com/identity/sign-in/biometric-auth",
        "[7] P. Miller, \"@noble/curves & @noble/ciphers — Audited Minimalist Elliptic Curve and AEAD Cryptography in JavaScript,\" 2025.",
        "[8] J. A. Donenfeld, \"WireGuard: Next Generation Kernel Network Tunnel,\" NDSS Symposium, 2017 (Underlying mesh layer for Tailscale).",
        "[9] Expo Documentation, \"Expo LocalAuthentication, SecureStore, and Notifications SDK 54,\" Expo, 2025.",
        "[10] Railway Documentation, \"Deploy Node.js & WebSocket Services with Railpack,\" Railway Corp., 2025. [Online]. Available: https://docs.railway.com/",
    ]
    for ref in refs:
        add_body(doc, ref, align=WD_ALIGN_PARAGRAPH.JUSTIFY)

    doc.save(OUT_DOCX)
    print("Saved DOCX:", OUT_DOCX)

    # Convert DOCX -> PDF via Microsoft Word COM and update TOC fields
    ps_script = f"""
    $word = New-Object -ComObject Word.Application
    $word.Visible = $false
    $doc = $word.Documents.Open('{OUT_DOCX}')
    $doc.Fields.Update() | Out-Null
    foreach ($toc in $doc.TablesOfContents) {{ $toc.Update() }}
    $doc.Save()
    $doc.ExportAsFixedFormat('{OUT_PDF}', 17)
    $doc.Close()
    $word.Quit()
    """
    subprocess.run(["powershell", "-NoProfile", "-Command", ps_script], check=True)
    print("Exported PDF:", OUT_PDF)


if __name__ == "__main__":
    build_report()
