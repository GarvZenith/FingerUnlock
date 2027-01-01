"""
Captures real screenshots of the running FingerUnlock Viva Demo UI (via headless Edge)
and renders the real automated test output screenshot for Section 17 of the BMC353 report.
"""
import os
import subprocess
import time
import urllib.request
import urllib.error
import json
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
SHOT_DIR = os.path.join(os.path.dirname(__file__), "screenshots")
os.makedirs(SHOT_DIR, exist_ok=True)

EDGE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
PORT = 5596


def post(path, body=None):
    data = json.dumps(body or {}).encode("utf-8")
    req = urllib.request.Request(
        f"http://127.0.0.1:{PORT}{path}",
        data=data,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            return resp.status
    except urllib.error.HTTPError as e:
        return e.code


def snap(filename):
    out_path = os.path.join(SHOT_DIR, filename)
    cmd = [
        EDGE,
        "--headless",
        "--disable-gpu",
        "--window-size=1440,860",
        "--virtual-time-budget=2500",
        f"--screenshot={out_path}",
        f"http://127.0.0.1:{PORT}/",
    ]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    print("Captured screenshot:", out_path)


def render_terminal_shot(stdout_text, filename):
    out_path = os.path.join(SHOT_DIR, filename)
    cleaned = stdout_text.strip().replace("✔", "[PASS]").replace("ℹ", "[INFO]")
    lines = ["PS E:\\Project\\CollegeMiniProjectWF> npm test", ""] + cleaned.splitlines()
    font = None
    for p in ["C:/Windows/Fonts/consola.ttf", "C:/Windows/Fonts/lucon.ttf"]:
        if os.path.exists(p):
            font = ImageFont.truetype(p, 18)
            break
    if font is None:
        font = ImageFont.load_default()

    w, h = 1360, 62 + len(lines) * 26
    img = Image.new("RGB", (w, h), (15, 20, 34))
    d = ImageDraw.Draw(img)
    # Title bar
    d.rectangle([0, 0, w, 38], fill=(27, 34, 54))
    d.ellipse([16, 12, 30, 26], fill=(239, 68, 68))
    d.ellipse([38, 12, 52, 26], fill=(245, 158, 11))
    d.ellipse([60, 12, 74, 26], fill=(55, 214, 122))
    d.text((92, 19), "Windows PowerShell — FingerUnlock Automated Test Suite", fill=(203, 213, 225), font=font, anchor="lm")

    y = 54
    for ln in lines:
        col = (226, 232, 240)
        if ln.startswith("[PASS]"):
            col = (55, 214, 122)
        elif ln.startswith("[INFO] pass"):
            col = (55, 214, 122)
        elif ln.startswith("[INFO] fail 0"):
            col = (147, 197, 253)
        elif ln.startswith("PS "):
            col = (250, 204, 21)
        d.text((22, y), ln, fill=col, font=font)
        y += 26
    img.save(out_path, dpi=(300, 300))
    print("Captured terminal screenshot:", out_path)


def main():
    env = os.environ.copy()
    env["DEMO_PORT"] = str(PORT)
    proc = subprocess.Popen(
        ["node", os.path.join(ROOT, "demo", "demo_server.js")],
        cwd=ROOT,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
    )
    try:
        # Wait for server to start
        for _ in range(30):
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{PORT}/api/demo/state", timeout=1).read()
                break
            except Exception:
                time.sleep(0.2)

        post("/api/demo/pair")
        post("/api/demo/lock")
        snap("shot_1_demo_locked.png")

        post("/api/demo/approve", {"password": "Garv@MCA#2026"})
        snap("shot_2_demo_unlocked.png")

        post("/api/demo/lock")
        post("/api/demo/tamper")
        snap("shot_3_demo_tamper.png")
    finally:
        proc.terminate()
        proc.wait(timeout=5)

    res = subprocess.run(["npm.cmd", "test"], cwd=ROOT, capture_output=True, text=True, check=True)
    render_terminal_shot(res.stdout, "shot_4_test_results.png")


if __name__ == "__main__":
    main()
