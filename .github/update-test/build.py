"""TEMPORARY (issue #198): builds an old and a new test version into ./update-test."""
import glob, json, os, pathlib, shutil, subprocess, sys

bundles, out = sys.argv[1], pathlib.Path("update-test")
shell = os.name == "nt"  # npx is a .cmd file on Windows
out.mkdir()
key = pathlib.Path(os.environ["RUNNER_TEMP"], "throwaway.key")
subprocess.run(["npx", "tauri", "signer", "generate", "--ci", "-p", "test", "-w", str(key)],
               check=True, shell=shell, stdout=subprocess.DEVNULL)
env = {**os.environ, "TAURI_SIGNING_PRIVATE_KEY": key.read_text(),
       "TAURI_SIGNING_PRIVATE_KEY_PASSWORD": "test"}
for name, version in (("old", "0.14.1"), ("new", "0.14.2")):
    config = {
        "version": version,
        "productName": "MarkPad Update Test",
        "identifier": "dev.markpad.updatetest",
        "bundle": {"createUpdaterArtifacts": True, "fileAssociations": []},
        "plugins": {"updater": {
            "pubkey": pathlib.Path(f"{key}.pub").read_text().strip(),
            "endpoints": ["http://127.0.0.1:8765/latest.json"],
            "dangerousInsecureTransportProtocol": True,
        }},
    }
    if name == "old":
        config["build"] = {"beforeBuildCommand": "npm run build && node .github/update-test/inject.mjs"}
    path = pathlib.Path(f"{name}.conf.json")
    path.write_text(json.dumps(config))
    subprocess.run(["npx", "tauri", "build", "--bundles", bundles, "--config", str(path)],
                   check=True, shell=shell, env=env)
    (out / name).mkdir()
    for ext in ("deb", "rpm", "AppImage", "msi", "exe"):
        for f in glob.glob(f"src-tauri/target/release/bundle/*/*{version}*.{ext}"):
            shutil.copy(f, out / name / f"app.{ext}")
            shutil.copy(f + ".sig", out / name / f"app.{ext}.sig")
