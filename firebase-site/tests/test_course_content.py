import json
import sys
import tempfile
import unittest
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / "firebase-site" / "scripts"
sys.path.insert(0, str(SCRIPTS))

from build_course_content import build_documents, write_bundle  # noqa: E402


class References(HTMLParser):
    def __init__(self):
        super().__init__()
        self.values = []

    def handle_starttag(self, tag, attrs):
        for name, value in attrs:
            if name in {"href", "src"} and value:
                self.values.append(value)


class CourseContentTest(unittest.TestCase):
    def test_real_course_build_is_closed_and_uses_only_approved_sources(self):
        documents = build_documents(
            ROOT / "courses" / "samir-mobile-master",
            ROOT.parent,
            ROOT / "firebase-site" / "source-files.json",
        )
        pages = [doc for doc in documents if doc["contentType"] == "text/html"]
        sources = [doc for doc in documents if doc["contentType"] != "text/html"]

        self.assertEqual(len(pages), 83)
        self.assertEqual(len(sources), 35)
        self.assertEqual(len(documents), 118)
        self.assertEqual(len({doc["id"] for doc in documents}), len(documents))
        self.assertEqual(len({doc["route"] for doc in documents}), len(documents))
        self.assertEqual("/", next(doc["route"] for doc in pages if doc["title"] == "Chiron | Materi pembelajaran"))
        dart_page = next(page for page in pages if "/assets/prism/components/prism-dart.min.js" in page["body"])
        self.assertLess(
            dart_page["body"].index("/assets/prism/components/prism-clike.min.js"),
            dart_page["body"].index("/assets/prism/components/prism-dart.min.js"),
        )

        routes = {doc["route"] for doc in documents}
        for document in documents:
            self.assertTrue(document["id"])
            self.assertNotIn("/Users/samir/Documents/Workspace", document["body"])
            self.assertNotIn("file://", document["body"])
            self.assertNotIn("CHIRON_COURSE_UPDATES", document["body"])
            self.assertNotIn("chiron-ide-launcher.js", document["body"])

            self.assertNotIn("http://gitlab.samir.co.id", document["body"])

            if document["contentType"] != "text/html":
                continue
            parser = References()
            parser.feed(document["body"])
            for reference in parser.values:
                parsed = urlsplit(reference)
                if parsed.scheme or parsed.netloc or not parsed.path:
                    continue
                if parsed.path.startswith("/assets/"):
                    continue
                self.assertIn(parsed.path, routes, f"{document['route']} -> {reference}")

    def test_fixture_rewrites_private_routes_and_keeps_source_as_plain_text(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            workspace, course_root, source_file, approved = self._fixture(Path(temp_dir))
            documents = build_documents(course_root, workspace, approved)
            page = next(doc for doc in documents if doc["route"].endswith("lesson.html"))
            source = next(doc for doc in documents if doc["contentType"] != "text/html")

            self.assertIn(source["route"] + "#L1", page["body"])
            self.assertIn("https://gitlab.samir.co.id/team/repo", page["body"])
            self.assertIn("/assets/style.css", page["body"])
            self.assertIn("window.mermaidReady = true", page["body"])
            self.assertIn("/assets/chiron-client.js", page["body"])
            self.assertIn("/assets/chiron-annotations.js", page["body"])
            self.assertIn("/assets/chiron-page-markers.js", page["body"])
            self.assertIn("/assets/chiron-reader.js", page["body"])

            self.assertIn("keep this lesson", page["body"])
            self.assertIn("[local path omitted]", page["body"])
            self.assertNotIn("CHIRON_COURSE_UPDATES", page["body"])
            self.assertNotIn("chiron-ide-launcher.js", page["body"])
            self.assertNotIn(str(workspace), page["body"])
            self.assertIn("<script>alert('not markup')</script>", source["body"])
            self.assertIn("[local path omitted]", source["body"])
            self.assertNotIn("file://", source["body"])
            self.assertNotIn(str(workspace), source["body"])
            self.assertEqual("text/plain", source["contentType"])

            bundle = Path(temp_dir) / "private-content.jsonl"
            write_bundle(documents, bundle)
            records = [json.loads(line) for line in bundle.read_text(encoding="utf-8").splitlines()]
            self.assertEqual(len(documents) + 1, len(records))
            self.assertEqual("courseManifest", records[0]["collection"])
            self.assertEqual("courseContent", records[1]["collection"])
            self.assertFalse((ROOT / "firebase-site" / "dist" / "private-content.jsonl").exists())

    def test_unapproved_source_link_fails_closed(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            workspace, course_root, _, approved = self._fixture(Path(temp_dir))
            extra = workspace / "SAMIR" / "Documentation" / "docs-learning-curve" / "extra.md"
            extra.parent.mkdir(parents=True, exist_ok=True)
            extra.write_text("extra", encoding="utf-8")
            page = course_root / "samir-mobile-ios" / "lesson.html"
            page.write_text(
                page.read_text(encoding="utf-8").replace(
                    "</body>", f'<a href="{extra.as_uri()}">extra</a></body>'
                ),
                encoding="utf-8",
            )

            with self.assertRaisesRegex(ValueError, "(?i)unapproved"):
                build_documents(course_root, workspace, approved)

    def test_missing_approved_source_fails_closed(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            workspace, course_root, source_file, approved = self._fixture(Path(temp_dir))
            source_file.unlink()

            with self.assertRaisesRegex(ValueError, "missing"):
                build_documents(course_root, workspace, approved)

    def test_binary_and_oversized_sources_are_rejected(self):
        for payload, message in ((b"\xff\xfe", "binary"), (b"a" * (1024 * 1024 + 1), "size")):
            with self.subTest(message=message), tempfile.TemporaryDirectory() as temp_dir:
                workspace, course_root, source_file, approved = self._fixture(Path(temp_dir))
                source_file.write_bytes(payload)
                with self.assertRaisesRegex(ValueError, message):
                    build_documents(course_root, workspace, approved)

    @staticmethod
    def _fixture(root):
        workspace = root / "workspace"
        project = workspace / "Chiron"
        course_root = project / "courses" / "samir-mobile-master"
        for course in ("samir-mobile", "samir-mobile-flutter", "samir-mobile-ios"):
            (course_root / course).mkdir(parents=True, exist_ok=True)
        asset_root = project / ".assets"
        asset_root.mkdir(parents=True)
        for name in (
            "style.css",
            "chiron-client.js",
            "chiron-annotations.js",
            "chiron-page-markers.js",
            "chiron-reader.js",
        ):
            (asset_root / name).write_text("asset", encoding="utf-8")

        source_file = workspace / "SAMIR" / "Documentation" / "docs-learning-curve" / "lesson.md"
        source_file.parent.mkdir(parents=True)
        nested_file = (
            workspace
            / "SAMIR"
            / "Mobile"
            / "Develop"
            / "samir-mobile-develop"
            / "ios"
            / "not-approved.swift"
        ).as_uri()
        source_file.write_text(
            f"<script>alert('not markup')</script>\nLocal reference: {nested_file}\n",
            encoding="utf-8",
        )
        source_id = "source-0123456789abcdef"
        approved = root / "approved.json"
        approved.write_text(
            json.dumps(
                {
                    "sources": [
                        {
                            "path": source_file.relative_to(workspace).as_posix(),
                            "id": source_id,
                            "route": f"/source/{source_id}",
                        }
                    ]
                }
            ),
            encoding="utf-8",
        )

        (course_root / "index.html").write_text(
            '<a href="samir-mobile-ios/lesson.html">lesson</a>', encoding="utf-8"
        )
        lesson = course_root / "samir-mobile-ios" / "lesson.html"
        lesson.write_text(
            """<!doctype html><html><head>
<link rel="stylesheet" href="../../.assets/style.css">
<script>window.mermaidReady = true;</script>
<script src="../../.assets/chiron-client.js"></script>
<script src="../../.assets/chiron-annotations.js"></script>
<script src="../../.assets/chiron-page-markers.js"></script>
<script src="../../.assets/chiron-reader.js"></script>
<p>keep this lesson</p>
<script>window.CHIRON_COURSE_UPDATES = null;</script>
<script src="../../.assets/chiron-ide-launcher.js"></script>
</head><body>
<a href="file://SOURCE#L1">source</a>
<a href="http://gitlab.samir.co.id/team/repo">gitlab</a>
<p>broken: file://BROKEN...</p>
</body></html>"""
            .replace("file://SOURCE", source_file.as_uri())
            .replace(
                "file://BROKEN...",
                (workspace / "Chiron" / "courses" / "samir-mobile-master" / "samir-m...").as_uri(),
            ),
            encoding="utf-8",
        )
        (course_root / "samir-mobile-ios" / "README.html").write_text("unlinked", encoding="utf-8")
        return workspace, course_root, source_file, approved


if __name__ == "__main__":
    unittest.main()
