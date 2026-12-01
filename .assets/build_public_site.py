import argparse
import re
import shutil
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
COURSE_ROOT = ROOT / "courses" / "samir-mobile-master"
PUBLIC_ASSETS = (
    "style.css",
    "chiron-client.js",
    "chiron-annotations.js",
    "chiron-page-markers.js",
    "chiron-reader.js",
)
PRIVATE_NAMES = {"course_markers.json"}
LAUNCHER_SCRIPT = re.compile(
    r"<script\b(?=[^>]*\bsrc\s*=\s*['\"][^'\"]*chiron-ide-launcher\.js[^'\"]*['\"])[^>]*>\s*</script\s*>",
    re.IGNORECASE,
)

IDE_LAUNCHER_AUTOLOAD = re.compile(
    r"(?m)^[ \t]*if \(!window\.ChironIdeLauncher\) \{\n"
    r"[ \t]*const launcherSrc = clientSrc\.replace\('chiron-client\.js', 'chiron-ide-launcher\.js'\);\n"
    r"[ \t]*const launcherScript = document\.createElement\('script'\);\n"
    r"[ \t]*launcherScript\.src = launcherSrc;\n"
    r"[ \t]*document\.head\.appendChild\(launcherScript\);\n"
    r"[ \t]*\}\n?",
)


def ignore_private(directory, names):
    return {
        name
        for name in names
        if name.startswith(".") or name in PRIVATE_NAMES or name.endswith(".notes.json")
    }


def build_public_site(output):
    output = Path(output).resolve()
    if output.exists():
        raise FileExistsError(f"Output already exists; choose a new path: {output}")
    if output == ROOT or output.is_relative_to(COURSE_ROOT):
        raise ValueError(f"Output must not overwrite source files: {output}")
    if not COURSE_ROOT.is_dir():
        raise FileNotFoundError(f"Course source not found: {COURSE_ROOT}")

    for course in ("samir-mobile", "samir-mobile-flutter", "samir-mobile-ios"):
        if not (COURSE_ROOT / course).is_dir():
            raise FileNotFoundError(f"Required course directory not found: {course}")

    asset_root = ROOT / ".assets"
    for asset in PUBLIC_ASSETS:
        if not (asset_root / asset).is_file():
            raise FileNotFoundError(f"Required browser asset not found: {asset}")

    for path in COURSE_ROOT.rglob("*"):
        if path.is_symlink() and not path.resolve(strict=True).is_relative_to(COURSE_ROOT.resolve()):
            raise ValueError(f"Course symlink points outside course source: {path}")

    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".chiron-public-site-", dir=output.parent) as temp_dir:
        staging = Path(temp_dir)
        copied_launcher_tags = 0
        for name in ("index.html", "samir-mobile", "samir-mobile-flutter", "samir-mobile-ios"):
            source = COURSE_ROOT / name
            target = staging / name
            if source.is_dir():
                shutil.copytree(source, target, ignore=ignore_private, symlinks=False)
            else:
                shutil.copy2(source, target)

        for html_file in staging.rglob("*.html"):
            html = html_file.read_text(encoding="utf-8")
            html, removed = LAUNCHER_SCRIPT.subn("", html)
            copied_launcher_tags += removed
            html_file.write_text(html, encoding="utf-8")

        if copied_launcher_tags == 0:
            raise RuntimeError("No local IDE launcher script tags were removed")

        public_assets = staging / ".assets"
        public_assets.mkdir()
        for asset in PUBLIC_ASSETS:
            shutil.copy2(asset_root / asset, public_assets / asset)
        client_asset = public_assets / "chiron-client.js"
        client_source = client_asset.read_text(encoding="utf-8")
        local_daemon_config = (
            "  // Determine daemon base URL:\n"
            "  // If loaded via http/https on the daemon, use origin; otherwise default to localhost:8765\n"
            "  const isHttp = window.location.protocol.startsWith('http');\n"
            "  const DAEMON_ORIGIN = isHttp ? window.location.origin : 'http://localhost:8765';"
        )
        public_daemon_config = (
            "  // Public static build disables daemon sync.\n"
            "  const DAEMON_ORIGIN = null;"
        )
        daemon_probe = "    async isDaemonAvailable(forceRefresh = false) {\n"
        if local_daemon_config not in client_source or daemon_probe not in client_source:
            raise RuntimeError("Could not isolate daemon sync in the public client")
        client_source = client_source.replace(local_daemon_config, public_daemon_config, 1)
        client_source = client_source.replace(
            daemon_probe,
            daemon_probe + "      if (!DAEMON_ORIGIN) return false;\n",
            1,
        )
        client_source, removed_loaders = IDE_LAUNCHER_AUTOLOAD.subn("", client_source, count=1)
        if removed_loaders != 1 or "localhost:8765" in client_source or "chiron-ide-launcher.js" in client_source:
            raise RuntimeError("Public client still references the local IDE launcher or daemon")
        client_asset.write_text(client_source, encoding="utf-8")

        if output.exists():
            raise FileExistsError(f"Output appeared while building: {output}")
        Path(temp_dir).rename(output)

    return output


def main():
    parser = argparse.ArgumentParser(description="Build the public, static Chiron course site.")
    parser.add_argument("--output", type=Path, default=ROOT / "dist")
    args = parser.parse_args()
    output = build_public_site(args.output)
    print(f"Built public site: {output}")


if __name__ == "__main__":
    main()
