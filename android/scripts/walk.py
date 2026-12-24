#!/usr/bin/env python3
"""A signed-in walk through the app on the emulator GitHub starts, against Loro's real server.

It signs in with the test account (LORO_EMAIL / LORO_PASSWORD, from the repository's secrets),
opens the screens that only READ (Home, Facturas, a document, Estimados, Proyectos, Más, Clientes,
Mis precios, Mi cuenta, the chat without asking anything) and signs out. It never sends a document,
never asks the AI and never changes anything. A picture and the words on screen are saved per step.

Usage: walk.py <debug apk> <output folder>
"""
import os
import re
import shlex
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

APK, OUT = sys.argv[1], sys.argv[2]
PKG = "com.loroai.app"
EMAIL = os.environ.get("LORO_EMAIL", "")
PASSWORD = os.environ.get("LORO_PASSWORD", "")
os.makedirs(OUT, exist_ok=True)
LOG = open(os.path.join(OUT, "walk.log"), "w")
missed = []
step_no = 0


def say(line):
    print(line, flush=True)
    LOG.write(line + "\n")
    LOG.flush()


def adb(*args, binary=False):
    try:
        r = subprocess.run(["adb", *args], capture_output=True, timeout=90)
    except Exception:
        return b"" if binary else ""
    return r.stdout if binary else r.stdout.decode("utf-8", "replace")


def dump():
    """What is on screen, as the accessibility tree."""
    for _ in range(4):
        adb("shell", "uiautomator", "dump", "/sdcard/loro-ui.xml")
        raw = adb("exec-out", "cat", "/sdcard/loro-ui.xml")
        end = raw.find("</hierarchy>")
        if end > 0:
            try:
                return ET.fromstring(raw[: end + len("</hierarchy>")])
            except ET.ParseError:
                pass
        time.sleep(1.5)
    return ET.Element("hierarchy")


def box(node):
    m = re.match(r"\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]", node.get("bounds", ""))
    return tuple(int(x) for x in m.groups()) if m else (0, 0, 0, 0)


def centre(node):
    x1, y1, x2, y2 = box(node)
    return (x1 + x2) // 2, (y1 + y2) // 2


def area(node):
    x1, y1, x2, y2 = box(node)
    return max(0, x2 - x1) * max(0, y2 - y1)


def words(root):
    """Every piece of text on screen (never what was typed into a field)."""
    out = []
    for n in root.iter("node"):
        if "EditText" in (n.get("class") or ""):
            continue
        for s in (n.get("text"), n.get("content-desc")):
            if s and s not in out:
                out.append(s)
    return out


def find(root, wants, lowest=False, pattern=None):
    """The best node whose text or label is (or starts with, or holds) one of `wants`."""
    found = []
    for n in root.iter("node"):
        if area(n) == 0:
            continue
        for s in (n.get("text") or "", n.get("content-desc") or ""):
            if not s:
                continue
            if pattern is not None:
                if re.search(pattern, s):
                    found.append((0, n))
                continue
            for w in wants:
                if s == w:
                    found.append((0, n))
                elif s.startswith(w):
                    found.append((1, n))
                elif w in s:
                    found.append((2, n))
    if not found:
        return None
    best = min(rank for rank, _ in found)
    nodes = [n for rank, n in found if rank == best]
    if lowest:
        return max(nodes, key=lambda n: centre(n)[1])
    return min(nodes, key=lambda n: (centre(n)[1] if pattern else area(n)))


def wait_for(wants, seconds=25, lowest=False, pattern=None):
    until = time.time() + seconds
    while time.time() < until:
        node = find(dump(), wants, lowest=lowest, pattern=pattern)
        if node is not None:
            return node
        time.sleep(1.5)
    return None


def tap_node(node):
    x, y = centre(node)
    adb("shell", "input", "tap", str(x), str(y))


def tap(wants, seconds=20, lowest=False, pattern=None, name=None):
    node = wait_for(wants, seconds, lowest=lowest, pattern=pattern)
    if node is None:
        missed.append(name or (wants[0] if wants else str(pattern)))
        say(f"   could not find: {name or wants or pattern}")
        return False
    tap_node(node)
    return True


def swipe_up():
    adb("shell", "input", "swipe", "540", "1700", "540", "700", "350")
    time.sleep(1.2)


def scroll_to(wants, tries=6):
    for _ in range(tries):
        node = find(dump(), wants)
        if node is not None:
            return node
        swipe_up()
    return None


def back():
    adb("shell", "input", "keyevent", "4")
    time.sleep(2)


def type_text(value):
    # `input text` reads "%s" as a space; everything else is typed as is. The value is never printed.
    adb("shell", "input", "text", shlex.quote(value.replace(" ", "%s")))
    time.sleep(1)


def shot(name, settle=3.0):
    """A picture of the screen and the words on it."""
    global step_no
    step_no += 1
    time.sleep(settle)
    tag = f"{step_no:02d}-{name}"
    data = adb("exec-out", "screencap", "-p", binary=True)
    with open(os.path.join(OUT, f"walk--{tag}.png"), "wb") as f:
        f.write(data)
    seen = words(dump())
    say(f"== {tag}")
    for s in seen[:60]:
        say("   " + s.replace("\n", " ")[:160])
    return seen


def fail(reason):
    say("RESULT: FAILED: " + reason)
    LOG.close()
    sys.exit(1)


def main():
    if not EMAIL or not PASSWORD:
        fail("the test account's secrets (LORO_TEST_EMAIL, LORO_TEST_PASSWORD) are not set")

    adb("uninstall", PKG)
    if "Success" not in adb("install", "-r", APK):
        fail("the app could not be installed")
    adb("shell", "settings", "put", "global", "hide_error_dialogs", "1")
    adb("shell", "input", "keyevent", "KEYCODE_WAKEUP")
    # A just-started emulator takes a moment to get its network.
    for _ in range(30):
        if "1 received" in adb("shell", "ping", "-c", "1", "-W", "2", "factura-eight.vercel.app") or "1 packets received" in adb("shell", "ping", "-c", "1", "-W", "2", "8.8.8.8"):
            break
        time.sleep(2)
    adb("shell", "am", "start", "-W", "-n", f"{PKG}/.MainActivity")

    # 1. The door, then the email form. If the app says it has no connection, its own retry is used.
    door = None
    for attempt in range(6):
        door = wait_for(["Continuar con correo", "Continue with email", "Intentar otra vez", "Try again"], 40)
        if door is None:
            break
        label = (door.get("text") or "") + (door.get("content-desc") or "")
        if "correo" in label or "email" in label:
            break
        say("   the app says there is no connection; tapping its retry")
        time.sleep(5)
        tap_node(door)
        time.sleep(4)
        door = None
    if door is None:
        shot("no-door")
        fail("the sign-in door never appeared")
    shot("door")
    tap(["Continuar con correo", "Continue with email"])
    if wait_for(["Entrar", "Sign in"], 20) is None:
        shot("no-form")
        fail("the email sign-in form never appeared")
    shot("signin-form")
    fields = [n for n in dump().iter("node") if "EditText" in (n.get("class") or "")]
    if len(fields) < 2:
        fail("the email and password fields were not found")
    fields.sort(key=lambda n: centre(n)[1])
    tap_node(fields[0])
    time.sleep(1)
    type_text(EMAIL)
    fields = sorted((n for n in dump().iter("node") if "EditText" in (n.get("class") or "")), key=lambda n: centre(n)[1])
    tap_node(fields[1])
    time.sleep(1)
    type_text(PASSWORD)
    tap(["Entrar", "Sign in"], lowest=True)

    # 2. Signed in: the tabs appear. Anything else is explained.
    if wait_for(["Facturas", "Invoices"], 60, lowest=True) is None:
        seen = shot("after-signin")
        root = dump()
        if find(root, ["Intentar otra vez", "Try again"]):
            fail("signed in, but the app could not read who is signed in (GET /api/me): it shows 'No hay conexión'")
        if find(root, ["Empezar", "Let's go", "Siguiente", "Next"]):
            fail("signed in, but the test account has not finished the business setup, so the app shows the setup questions")
        fail("sign-in did not reach Home. On screen: " + " | ".join(seen[:12]))
    say("signed in: the tabs are on screen")
    shot("home")

    # 3. Facturas, a document, Estimados.
    tap(["Facturas", "Invoices"], lowest=True, name="Facturas tab")
    shot("facturas", settle=6)
    if tap([], pattern=r"\b[FP]-\d{3,}", seconds=8, name="a document row"):
        shot("document", settle=7)
        swipe_up()
        swipe_up()
        shot("document-lower", settle=2)
        back()
    if tap(["Estimados", "Estimates"], seconds=8, name="Estimados switch"):
        shot("estimados", settle=6)

    # 4. Proyectos: one of Loro's web pages inside the app, signed in with the same session.
    if tap(["Proyectos", "Projects"], lowest=True, name="Proyectos tab"):
        shot("proyectos-web", settle=14)

    # 5. Más and what it opens.
    if tap(["Más", "More"], lowest=True, name="Más tab"):
        shot("mas", settle=4)
        if tap(["Clientes", "Clients"], seconds=8, name="Clientes row"):
            shot("clientes", settle=6)
            back()
        if tap(["Mis precios", "My prices"], seconds=8, name="Mis precios row"):
            shot("mis-precios", settle=6)
            back()
        node = scroll_to(["Mi cuenta", "My account"])
        if node is not None:
            tap_node(node)
            shot("mi-cuenta-web", settle=14)
            back()
        else:
            missed.append("Mi cuenta row")
        # Soporte opens and shows its form. Nothing is sent: a message would reach the real team.
        node = scroll_to(["Soporte", "Support"])
        if node is not None:
            tap_node(node)
            if wait_for(["Cuéntanos qué pasó", "Tell us what happened"], 12) is None:
                missed.append("Soporte screen")
            shot("soporte", settle=8)
            back()
        else:
            missed.append("Soporte row")

    # 6. The chat opens (nothing is asked: asking would use the AI).
    if tap(["Loro"], lowest=True, name="Loro tab"):
        time.sleep(2)
        if tap(["Pregúntale a Loro", "Ask Loro"], seconds=8, name="chat button"):
            shot("chat", settle=6)
            back()

    # 7. Sign out: this session ends on the server too.
    signed_out = False
    if tap(["Más", "More"], lowest=True, name="Más tab (to sign out)"):
        time.sleep(2)
        node = scroll_to(["Cerrar sesión", "Sign out"])
        if node is not None:
            tap_node(node)
            if wait_for(["¿Cerrar sesión?", "Sign out?"], 10) is not None:
                tap(["Cerrar sesión", "Sign out"], lowest=True, name="confirm sign out")
            signed_out = wait_for(["Continuar con correo", "Continue with email"], 30) is not None
            shot("signed-out")
    if not signed_out:
        missed.append("signing out")

    if missed:
        say("RESULT: signed in and walked, but these steps were not found: " + ", ".join(missed))
        LOG.close()
        sys.exit(2)
    say("RESULT: OK: signed in, every screen opened, signed out")
    LOG.close()


main()
