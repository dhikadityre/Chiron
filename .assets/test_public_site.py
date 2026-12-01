import posixpath
import subprocess
import sys
import tempfile
import unittest
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlparse

ROOT = Path(__file__).resolve().parents[1]
BUILDER = ROOT / ".assets" / "build_public_site.py"


class LocalReferences(HTMLParser):
    def __init__(self):
        super().__init__()
        self.references = []

    def handle_starttag(self, tag, attrs):
        for name, value in attrs:
            if name in ("href", "src") and value:
                self.references.append(value)


class PublicSiteBuildTest(unittest.TestCase):
    def test_build_contains_course_site_without_private_or_local_daemon_files(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            output = Path(temp_dir) / "site"
            result = subprocess.run(
                [sys.executable, str(BUILDER), "--output", str(output)],
                cwd=ROOT,
                capture_output=True,
                text=True,
            )
            self.assertEqual(result.returncode, 0, result.stderr)

            self.assertTrue((output / "index.html").is_file())
            self.assertTrue((output / "samir-mobile-ios" / "00-learning-roadmap.html").is_file())
            self.assertTrue((output / "samir-mobile-flutter" / "00-learning-roadmap.html").is_file())
            self.assertTrue((output / "samir-mobile" / "app-startup-sequence" / "lessons" / "0001-startup-sequence-and-initial-routing.html").is_file())
            self.assertTrue((output / ".assets" / "style.css").is_file())
            self.assertTrue((output / ".assets" / "chiron-client.js").is_file())
            self.assertTrue((output / ".assets" / "chiron-page-markers.js").is_file())
            public_client = (output / ".assets" / "chiron-client.js").read_text(encoding="utf-8")
            self.assertNotIn("chiron-ide-launcher.js", public_client)
            self.assertNotIn("localhost:8765", public_client)
            self.assertIn("const DAEMON_ORIGIN = null;", public_client)
            self.assertIn("if (!DAEMON_ORIGIN) return false;", public_client)
            self.assertFalse((output / ".assets" / "chiron-ide-launcher.js").exists())
            self.assertFalse((output / "chiron_config.json").exists())
            self.assertFalse((output / "chiron_sync.py").exists())
            self.assertFalse(any(output.rglob("*.notes.json")))
            self.assertFalse(any(output.rglob("course_markers.json")))
            self.assertFalse(any(output.rglob(".DS_Store")))

            html_files = list(output.rglob("*.html"))
            self.assertEqual(len(html_files), 83)
            for html_file in html_files:
                text = html_file.read_text(encoding="utf-8")
                self.assertNotIn("chiron-ide-launcher.js", text)
                parser = LocalReferences()
                parser.feed(text)
                for reference in parser.references:
                    parsed = urlparse(reference)
                    if parsed.scheme or parsed.netloc or not parsed.path:
                        continue
                    path = unquote(parsed.path)
                    page_path = "/" + html_file.relative_to(output).as_posix()
                    url_path = posixpath.normpath(
                        path if path.startswith("/") else posixpath.join(posixpath.dirname(page_path), path)
                    )
                    target = output / url_path.lstrip("/")
                    if target.is_dir():
                        target = target / "index.html"
                    self.assertTrue(target.exists(), f"{html_file.relative_to(output)} -> {reference}")


if __name__ == "__main__":
    unittest.main()
