"""TEMPORARY (issue #198): installs the old build, lets it update itself, checks the result."""
import functools, hashlib, http.server, json, os, pathlib, shutil, subprocess, sys, threading, time

fmt = sys.argv[1]
ext = {"appimage": "AppImage", "nsis": "exe"}.get(fmt, fmt)
root = pathlib.Path("update-test").resolve()
old, new = root / "old" / f"app.{ext}", root / "new" / f"app.{ext}"
windows = os.name == "nt"
home = pathlib.Path.home()
data = (pathlib.Path(os.environ["APPDATA"]) if windows else home / ".local/share") / "dev.markpad.updatetest"
requests = []


def sh(*cmd, **kw):
    result = subprocess.run([str(c) for c in cmd], text=True, capture_output=True, **kw)
    if result.returncode != 0:
        print(result.stdout, result.stderr, flush=True)
        result.check_returncode()
    return result.stdout.strip()


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


class Handler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        requests.append(self.path)
        super().do_GET()

    def log_message(self, *args):
        pass


os_name = "windows" if windows else "linux"
entry = {"signature": new.with_name(new.name + ".sig").read_text(), "url": f"http://127.0.0.1:8765/app.{ext}"}
# Only this installer's own entry: a wrongly detected install type must fail here.
(root / "new" / "latest.json").write_text(json.dumps(
    {"version": "0.14.2", "platforms": {f"{os_name}-x86_64-{fmt}": entry}}))
server = http.server.ThreadingHTTPServer(("127.0.0.1", 8765), functools.partial(Handler, directory=root / "new"))
threading.Thread(target=server.serve_forever, daemon=True).start()

edited = root / f"edited-{fmt}.md"
edited.write_text("original")
shutil.rmtree(data, ignore_errors=True)
data.mkdir(parents=True)
item = {"dirty": True, "language": None}
(data / "session.json").write_text(json.dumps({"version": 2, "active_index": 0, "items": [
    {**item, "kind": "untitled", "path": None, "name": "Untitled-1", "text": "# my draft", "saved_text": ""},
    {**item, "kind": "file", "path": str(edited), "name": edited.name, "text": "edited, unsaved", "saved_text": "original"},
]}))

if fmt == "deb":
    sh("sudo", "dpkg", "-i", old)
    package = sh("dpkg-deb", "-f", old, "Package")
    exe, version = "/usr/bin/markpad", lambda: sh("dpkg-query", "-W", "-f", "${Version}", package)
elif fmt == "rpm":
    sh("sudo", "dnf", "install", "-y", old)
    package = sh("rpm", "-qp", "--qf", "%{NAME}", old)
    exe, version = "/usr/bin/markpad", lambda: sh("rpm", "-q", "--qf", "%{VERSION}", package)
elif fmt == "appimage":
    exe = root / "installed.AppImage"
    shutil.copy(old, exe)
    exe.chmod(0o755)
    names = {digest(old): "0.14.1", digest(new): "0.14.2"}
    version = lambda: names.get(digest(exe), "unknown")
else:
    if fmt == "nsis":
        sh(old, "/S")
        exe = pathlib.Path(os.environ["LOCALAPPDATA"], "MarkPad Update Test", "markpad.exe")
    else:
        sh("msiexec", "/i", old, "/qn", "/norestart")
        exe = pathlib.Path(os.environ["ProgramFiles"], "MarkPad Update Test", "markpad.exe")
    version = lambda: sh("powershell", "-NoProfile", "-Command", f"(Get-Item '{exe}').VersionInfo.ProductVersion")


def current():
    try:
        return version()
    except (subprocess.CalledProcessError, OSError):
        return "being replaced"


def processes():
    if windows:
        out = sh("tasklist", "/FI", "IMAGENAME eq markpad.exe", "/FO", "CSV", "/NH")
        return sum("markpad.exe" in line for line in out.splitlines())
    out = subprocess.run(["pgrep", "-x", "markpad"], text=True, capture_output=True).stdout
    return len(out.split())


before = current()
print("installed:", before, flush=True)
assert before == "0.14.1"
log = open(root / f"{fmt}.log", "w")
subprocess.Popen([str(exe)], stdout=log, stderr=log, start_new_session=not windows)

# A second check can only come from the relaunched app.
deadline = time.time() + 180
while time.time() < deadline and "/offered-download-page" not in requests and not (requests.count("/latest.json") >= 2 and current() == "0.14.2"):
    time.sleep(2)
time.sleep(15 if fmt == "rpm" else 3)  # rpm: time for a download that must not happen

session = json.loads((data / "session.json").read_text())
texts = {i["name"]: i["text"] for i in session["items"]}
checks = {
    "version is 0.14.2": current() == "0.14.2",
    "downloaded once": requests.count(f"/app.{ext}") == 1,
    "relaunched app is running": requests.count("/latest.json") >= 2 and processes() > 0,
    "single instance": processes() == 1,
    "draft kept": texts.get("Untitled-1") == "# my draft",
    "unsaved edit kept": texts.get(edited.name) == "edited, unsaved",
    "file on disk untouched": edited.read_text() == "original",
}
if fmt == "rpm":  # Told about the update, but never installs it.
    checks = {
        "checked, then offered the download page once": requests == ["/latest.json", "/offered-download-page"],
        "nothing downloaded": "/app.rpm" not in requests,
        "still 0.14.1": current() == "0.14.1",
        "still running": processes() == 1,
    }
for name, passed in checks.items():
    print("PASS" if passed else "FAIL", name)
print("version:", current(), "processes:", processes(), "requests:", requests)
log.flush()
print("app output:", (root / f"{fmt}.log").read_text(errors="replace")[-3000:])

if windows:
    subprocess.run(["taskkill", "/F", "/IM", "markpad.exe"], capture_output=True)
else:
    subprocess.run(["pkill", "-x", "markpad"])
sys.exit(not all(checks.values()))
