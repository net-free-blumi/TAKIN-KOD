"""Records the foreground-service video on an emulator: the real app, the demo account, sample rides."""
import os, re, subprocess, sys, time
import xml.etree.ElementTree as ET

OUT = sys.argv[1]
PKG = "com.blumi.nahagim"
os.makedirs(OUT, exist_ok=True)
shots = 0


def adb(*args, check=True, binary=False):
    r = subprocess.run(["adb", *args], capture_output=True, timeout=90)
    if check and r.returncode:
        raise RuntimeError(f"adb {args}: {r.stderr.decode(errors='replace')}")
    return r.stdout if binary else r.stdout.decode(errors="replace")


def shot(name):
    global shots
    shots += 1
    with open(f"{OUT}/{shots:02d}-{name}.png", "wb") as f:
        f.write(adb("exec-out", "screencap", "-p", binary=True))


def nodes():
    for _ in range(4):
        adb("shell", "uiautomator", "dump", "/sdcard/ui.xml", check=False)
        raw = adb("exec-out", "cat", "/sdcard/ui.xml", check=False)
        adb("shell", "rm", "-f", "/sdcard/ui.xml", check=False)
        try:
            root = ET.fromstring(raw)
        except ET.ParseError:
            time.sleep(1)
            continue
        found = []
        for n in root.iter("node"):
            x1, y1, x2, y2 = map(int, re.findall(r"\d+", n.get("bounds")))
            if x2 > x1 and y2 > y1:
                found.append((n.get("text") or n.get("content-desc") or "", n.get("class"), (x1 + x2) // 2, (y1 + y2) // 2))
        return found
    return []


def find(pattern, wait=20, cls=None):
    end = time.time() + wait
    while True:
        seen = nodes()
        hits = [n for n in seen if re.search(pattern, n[0]) and (not cls or cls in n[1])]
        if hits:
            return hits[-1]
        if time.time() > end:
            return None


def tap(pattern, wait=20, cls=None, optional=False, pause=1.5, scroll=False):
    hit = find(pattern, 2 if scroll else wait, cls)
    # the tab bar covers the bottom of the page
    for _ in range(4 if scroll else 0):
        if hit and hit[3] < 1950:
            break
        adb("shell", "input", "swipe", "540", "1500", "540", "1000", "500")
        time.sleep(1.5)
        hit = find(pattern, 2, cls)
    if not hit:
        if optional:
            return False
        shot("missing")
        print("on screen:", [n[0] for n in nodes() if n[0]])
        raise SystemExit(f"not found: {pattern}")
    adb("shell", "input", "tap", str(hit[2]), str(hit[3]))
    print("tap", hit[0][:50])
    time.sleep(pause)
    return True


def tap_field():
    hit = next((n for n in nodes() if "EditText" in (n[1] or "")), None)
    if not hit:
        shot("no-field")
        raise SystemExit("no input field")
    adb("shell", "input", "tap", str(hit[2]), str(hit[3]))
    time.sleep(1)


# Sign in before the recording starts, so the code is never on screen
adb("emu", "geo", "fix", "34.9885", "31.7470")
adb("shell", "dumpsys", "deviceidle", "whitelist", f"+{PKG}")  # as after the setup screen's battery step
adb("shell", "am", "start", "-n", f"{PKG}/.MainActivity")
find("שלח לי קוד", 60)
tap_field()
adb("shell", "input", "text", "0500000000")
tap("שלח לי קוד")
find("^כניסה$")
tap_field()
adb("shell", "input", "text", os.environ["DEMO_LOGIN_CODE"])
tap("^כניסה$", pause=4)
tap("^Allow$", 6, optional=True)
shot("after-login")
tap("^דלג$|המשך לאפליקציה", 10, optional=True, pause=3)
tap("^Allow$", 3, optional=True)
shot("home")

rec = subprocess.Popen(["adb", "shell", "screenrecord", "--time-limit", "178", "--bit-rate", "4000000", "/sdcard/video.mp4"])
time.sleep(3)
tap("^חיפוש$", pause=2)
tap("לפי מיקום", pause=2, scroll=True)
shot("near")
tap("עקוב אחרי המיקום שלי", pause=1, scroll=True)
find("מסכים, תתחיל", 8)
shot("consent")
time.sleep(7)  # long enough to read
tap("מסכים, תתחיל", pause=2)
if find("While using the app|Only this time", 8):
    shot("permission")
    time.sleep(3)
    tap("While using the app", pause=3)
    if not find("זז איתי", 6):
        tap("עקוב אחרי המיקום שלי", pause=3, scroll=True)
find("זז איתי", 30)
shot("active")
time.sleep(3)
adb("shell", "input", "keyevent", "KEYCODE_HOME")
time.sleep(2)
adb("emu", "geo", "fix", "34.9950", "31.7520")
time.sleep(34)  # a sample ride arrives every 30 seconds while the app is in the background
shot("background")
adb("shell", "cmd", "statusbar", "expand-notifications")
time.sleep(5)
shot("shade")
expand = [n for n in nodes() if n[0] == "Expand"]
if expand:
    first = min(expand, key=lambda n: n[3])
    adb("shell", "input", "tap", str(first[2]), str(first[3]))
    time.sleep(5)
    shot("shade-open")
adb("shell", "cmd", "statusbar", "collapse")
time.sleep(1)
# Stop the search in the app: the constant notification and the location updates end
adb("shell", "am", "start", "-n", f"{PKG}/.MainActivity")
time.sleep(4)
print("home:", [n for n in nodes() if n[0]][:14])
switch = max((n for n in nodes() if n[0].startswith("פנוי")), key=lambda n: n[2], default=None)
if not switch:
    raise SystemExit("no switch")
adb("shell", "input", "tap", str(switch[2]), str(switch[3]))
time.sleep(5)
shot("stopped")
adb("shell", "input", "keyevent", "KEYCODE_HOME")
time.sleep(2)
adb("shell", "cmd", "statusbar", "expand-notifications")
time.sleep(5)
shot("shade-after-stop")
adb("shell", "cmd", "statusbar", "collapse")
time.sleep(1)
adb("shell", "pkill", "-INT", "screenrecord", check=False)
rec.wait(timeout=30)
time.sleep(3)
adb("pull", "/sdcard/video.mp4", f"{OUT}/raw.mp4")
