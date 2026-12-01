import argparse
import hashlib
import html
import json
import posixpath
import re
from collections import deque
from html.parser import HTMLParser
from pathlib import Path, PurePosixPath
from urllib.parse import unquote, urlsplit, urlunsplit

PUBLIC_ASSETS = (
    "style.css",
    "chiron-client.js",
    "chiron-annotations.js",
    "chiron-page-markers.js",
    "chiron-reader.js",
)
REQUIRED_COURSES = ("samir-mobile", "samir-mobile-flutter", "samir-mobile-ios")
SOURCE_ROOTS = (
    PurePosixPath("SAMIR/Documentation/docs-learning-curve"),
    PurePosixPath("SAMIR/Mobile/Develop/samir-mobile-develop"),
)
MAX_BODY_BYTES = 1_000_000
MANIFEST_ID = "routes"
FILE_URL = re.compile(r"file://[^\s\"'<>]+", re.IGNORECASE)
ATTRIBUTE = re.compile(
    r"(?P<prefix>\b(?:href|src)\s*=\s*)(?P<quote>[\"'])(?P<value>.*?)(?P=quote)",
    re.IGNORECASE | re.DOTALL,
)
LAUNCHER_SCRIPT = re.compile(
    r"<script\b(?=[^>]*\bsrc\s*=\s*['\"][^'\"]*chiron-ide-launcher\.js[^'\"]*['\"])[^>]*>\s*</script\s*>",
    re.IGNORECASE,
)
SCRIPT_TAG = re.compile(r"<script\b[^>]*>[\s\S]*?</script\s*>", re.IGNORECASE)
MERMAID_CDN = "https://cdn.jsdelivr.net/npm/mermaid@10/dist/mermaid.min.js"
PRISM_CDN_PREFIX = "https://cdnjs.cloudflare.com/ajax/libs/prism/1.29.0/"
PRISM_DART_SCRIPT = re.compile(
    r"<script\b(?=[^>]*\bsrc\s*=\s*['\"]/assets/prism/components/prism-dart\.min\.js['\"])[^>]*>[\s\S]*?</script\s*>",
    re.IGNORECASE,
)
PRISM_CLIKE_TAG = '<script src="/assets/prism/components/prism-clike.min.js"></script>'


class PageParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.references = []
        self.title_parts = []
        self.in_title = False

    def handle_starttag(self, tag, attrs):
        if tag.lower() == "title":
            self.in_title = True
        self.references.extend(
            value for name, value in attrs if name.lower() in {"href", "src"} and value
        )

    def handle_endtag(self, tag):
        if tag.lower() == "title":
            self.in_title = False

    def handle_data(self, data):
        if self.in_title:
            self.title_parts.append(data)

    @property
    def title(self):
        return " ".join(" ".join(self.title_parts).split())


def _project_root(course_root):
    course_root = Path(course_root).resolve()
    if len(course_root.parents) < 2:
        raise ValueError(f"Invalid course root: {course_root}")
    return course_root.parents[1]


def _validate_runtime_assets(project_root):
    asset_root = project_root / ".assets"
    for name in PUBLIC_ASSETS:
        asset = asset_root / name
        if not asset.is_file():
            raise FileNotFoundError(f"Required browser asset not found: {name}")
        if asset.is_symlink() and not asset.resolve().is_relative_to(asset_root.resolve()):
            raise ValueError(f"Browser asset symlink escapes asset root: {name}")


def _source_catalog(path, workspace_root):
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise ValueError(f"Cannot read approved source catalog: {path}") from error
    entries = data.get("sources") if isinstance(data, dict) else None
    if not isinstance(entries, list):
        raise ValueError("Approved source catalog must contain a sources array")

    workspace_root = Path(workspace_root).resolve()
    catalog = {}
    ids = set()
    routes = set()
    for entry in entries:
        if not isinstance(entry, dict) or set(entry) != {"path", "id", "route"}:
            raise ValueError("Each approved source must contain only path, id, and route")
        relative = PurePosixPath(entry["path"])
        if relative.is_absolute() or ".." in relative.parts or "\\" in entry["path"]:
            raise ValueError(f"Invalid source path in catalog: {entry['path']}")
        if not any(relative.is_relative_to(root) for root in SOURCE_ROOTS):
            raise ValueError(f"Source is outside approved roots: {entry['path']}")
        source_id = entry["id"]
        route = entry["route"]
        if not isinstance(source_id, str) or not re.fullmatch(r"source-[a-f0-9]{16}", source_id):
            raise ValueError(f"Invalid stable source ID: {source_id}")
        if route != f"/source/{source_id}" or source_id in ids or route in routes:
            raise ValueError(f"Invalid or duplicate source route: {route}")
        ids.add(source_id)
        routes.add(route)

        target = workspace_root.joinpath(*relative.parts)
        if not target.is_file():
            raise ValueError(f"missing approved source: {entry['path']}")
        resolved = target.resolve()
        allowed_roots = [workspace_root.joinpath(*root.parts).resolve() for root in SOURCE_ROOTS]
        if target.is_symlink() or not any(resolved.is_relative_to(root) for root in allowed_roots):
            raise ValueError(f"Source escapes approved roots: {entry['path']}")
        catalog[relative.as_posix()] = {"id": source_id, "route": route, "path": target}
    if len(catalog) != len(entries):
        raise ValueError("Approved source catalog contains duplicate paths")
    return catalog


def _candidate_pages(course_root):
    course_root = Path(course_root).resolve()
    index = course_root / "index.html"
    if not index.is_file():
        raise FileNotFoundError(f"Course index not found: {index}")
    for course in REQUIRED_COURSES:
        if not (course_root / course).is_dir():
            raise FileNotFoundError(f"Required course directory not found: {course}")

    for path in course_root.rglob("*"):
        if path.is_symlink():
            try:
                resolved = path.resolve(strict=True)
            except OSError as error:
                raise ValueError(f"Broken course symlink: {path}") from error
            if not resolved.is_relative_to(course_root):
                raise ValueError(f"Course symlink escapes source root: {path}")

    pages = {"index.html": index}
    for course in REQUIRED_COURSES:
        for path in (course_root / course).rglob("*.html"):
            if path.is_file():
                pages[path.relative_to(course_root).as_posix()] = path
    return pages


def _internal_html_target(reference, current_path, candidates):
    parsed = urlsplit(html.unescape(reference))
    if parsed.scheme or parsed.netloc or not parsed.path or ".assets/" in parsed.path:
        return None
    path = unquote(parsed.path)
    if not path.lower().endswith(".html"):
        return None
    normalized = posixpath.normpath(
        path.lstrip("/") if path.startswith("/") else posixpath.join(posixpath.dirname(current_path), path)
    )
    if normalized == ".." or normalized.startswith("../"):
        raise ValueError(f"Course link escapes source root: {current_path} -> {reference}")
    if normalized not in candidates:
        raise ValueError(f"Missing internal course page: {current_path} -> {reference}")
    return normalized


def _reachable_pages(course_root, candidates):
    reachable = {}
    pending = deque(["index.html"])
    while pending:
        relative = pending.popleft()
        if relative in reachable:
            continue
        page = candidates[relative]
        raw = page.read_text(encoding="utf-8")
        parser = PageParser()
        parser.feed(raw)
        reachable[relative] = (page, raw, parser.title)
        for reference in parser.references:
            target = _internal_html_target(reference, relative, candidates)
            if target is not None and target not in reachable:
                pending.append(target)
    return reachable


def _file_target(url, course_root, workspace_root, page_routes, sources):
    parsed = urlsplit(url)
    if parsed.scheme.lower() != "file" or parsed.netloc not in {"", "localhost"}:
        raise ValueError(f"Unsupported local file URL: {url}")
    target = Path(unquote(parsed.path)).resolve()
    course_root = Path(course_root).resolve()
    workspace_root = Path(workspace_root).resolve()
    if target.is_relative_to(course_root):
        relative = target.relative_to(course_root).as_posix()
        route = page_routes.get(relative)
        if route is None:
            raise ValueError(f"Unapproved local course file: {relative}")
        return route
    if target.is_relative_to(workspace_root):
        relative = target.relative_to(workspace_root).as_posix()
        source = sources.get(relative)
        if source is None:
            raise ValueError(f"unapproved file target: {relative}")
        return source["route"]
    raise ValueError(f"unapproved file target outside workspace: {target.name}")


def _replace_file_urls(document, course_root, workspace_root, page_routes, sources, found_sources):
    def replace(match):
        raw = match.group(0)
        if raw.endswith(("...", "…")):
            truncated = urlsplit(raw)
            if not Path(unquote(truncated.path)).exists():
                return "[local path omitted]"
        url = raw.rstrip(".,;:)]}")
        suffix = raw[len(url) :]
        parsed = urlsplit(url)
        route = _file_target(url, course_root, workspace_root, page_routes, sources)
        target = Path(unquote(parsed.path)).resolve()
        if target.is_relative_to(workspace_root) and not target.is_relative_to(course_root):
            found_sources.add(target.relative_to(workspace_root).as_posix())
        if parsed.fragment:
            route += f"#{parsed.fragment}"
        if parsed.query:
            route += f"?{parsed.query}"
        return route + suffix

    return FILE_URL.sub(replace, document)

def _sanitize_source_text(document, workspace_root):
    document = FILE_URL.sub("[local path omitted]", document)
    return document.replace(str(workspace_root), "")


def _rewrite_reference(value, current_path, page_routes):
    parsed = urlsplit(html.unescape(value))
    if parsed.scheme.lower() in {"http", "https"}:
        host = parsed.netloc.lower()
        if parsed.scheme.lower() == "http" and host == "gitlab.samir.co.id":
            return urlunsplit(("https", parsed.netloc, parsed.path, parsed.query, parsed.fragment))
        if value.startswith(MERMAID_CDN):
            return "/assets/mermaid/mermaid.min.js"
        if value.startswith(PRISM_CDN_PREFIX):
            asset = parsed.path.removeprefix("/ajax/libs/prism/1.29.0/")
            return "/assets/prism/" + asset
        return value
    if parsed.scheme or parsed.netloc or not parsed.path:
        return value

    path = unquote(parsed.path)
    if ".assets/" in path:
        asset = path.split(".assets/", 1)[1]
        if asset not in PUBLIC_ASSETS:
            raise ValueError(f"Unapproved local runtime asset: {asset}")
        return urlunsplit(("", "", f"/assets/{asset}", parsed.query, parsed.fragment))
    if path.lower().endswith(".html"):
        normalized = posixpath.normpath(
            path.lstrip("/")
            if path.startswith("/")
            else posixpath.join(posixpath.dirname(current_path), path)
        )
        route = page_routes.get(normalized)
        if route is None:
            raise ValueError(f"Unmapped internal course route: {current_path} -> {value}")
        return urlunsplit(("", "", route, parsed.query, parsed.fragment))
    return value


def _rewrite_attributes(document, current_path, page_routes):
    def replace(match):
        original = match.group(0)
        value = html.unescape(match.group("value"))
        rewritten = _rewrite_reference(value, current_path, page_routes)
        if rewritten == value:
            return original
        return f"{match.group('prefix')}{match.group('quote')}{html.escape(rewritten, quote=True)}{match.group('quote')}"

    return ATTRIBUTE.sub(replace, document)


def _sanitize_html(document, current_path, course_root, workspace_root, page_routes, sources, found_sources):
    document = LAUNCHER_SCRIPT.sub("", document)
    document = SCRIPT_TAG.sub(
        lambda match: "" if "CHIRON_COURSE_UPDATES" in match.group(0) else match.group(0),
        document,
    )
    document = _replace_file_urls(
        document, course_root, workspace_root, page_routes, sources, found_sources
    )
    document = document.replace("http://gitlab.samir.co.id", "https://gitlab.samir.co.id")
    document = document.replace("http://localhost:8765", "")
    document = _rewrite_attributes(document, current_path, page_routes)
    dart_script = PRISM_DART_SCRIPT.search(document)
    if dart_script and "/assets/prism/components/prism-clike.min.js" not in document:
        document = (
            document[: dart_script.start()]
            + PRISM_CLIKE_TAG
            + "\n"
            + document[dart_script.start() :]
        )
    document = document.replace(str(workspace_root), "")

    forbidden = ("file://", "CHIRON_COURSE_UPDATES", "chiron-ide-launcher.js", "localhost:8765")
    for token in forbidden:
        if token in document:
            raise ValueError(f"Course HTML still contains forbidden reference: {token}")
    if re.search(r"<script\b[^>]*\bsrc\s*=\s*['\"]https?://", document, re.IGNORECASE):
        raise ValueError(f"External script reference remains in course page: {current_path}")
    if str(workspace_root) in document:
        raise ValueError(f"Absolute workspace path remains in course page: {current_path}")
    if len(document.encode("utf-8")) > MAX_BODY_BYTES:
        raise ValueError(f"Course page exceeds Firestore document size limit: {current_path}")
    return document


def _stable_id(route):
    return "page-" + hashlib.sha256(route.encode("utf-8")).hexdigest()[:16]


def build_documents(course_root, workspace_root, approved_sources):
    course_root = Path(course_root).resolve()
    workspace_root = Path(workspace_root).resolve()
    project_root = _project_root(course_root)
    if not course_root.is_relative_to(workspace_root):
        raise ValueError("Course root must be inside the workspace root")
    _validate_runtime_assets(project_root)
    candidates = _candidate_pages(course_root)
    reachable = _reachable_pages(course_root, candidates)
    sources = _source_catalog(approved_sources, workspace_root)

    page_routes = {
        relative: "/" if relative == "index.html" else f"/{relative}"
        for relative in reachable
    }
    found_sources = set()
    documents = []
    for relative, (_, raw, title) in reachable.items():
        route = page_routes[relative]
        body = _sanitize_html(
            raw,
            relative,
            course_root,
            workspace_root,
            page_routes,
            sources,
            found_sources,
        )
        documents.append(
            {
                "id": _stable_id(route),
                "route": route,
                "contentType": "text/html",
                "title": title or relative,
                "body": body,
            }
        )

    approved_paths = set(sources)
    unapproved = found_sources - approved_paths
    unreferenced = approved_paths - found_sources
    if unapproved:
        raise ValueError(f"unapproved file target(s): {', '.join(sorted(unapproved))}")
    if unreferenced:
        raise ValueError(f"approved source not linked by a reachable page: {', '.join(sorted(unreferenced))}")

    for relative, source in sources.items():
        try:
            raw = source["path"].read_bytes()
        except OSError as error:
            raise ValueError(f"missing approved source: {relative}") from error
        if len(raw) > MAX_BODY_BYTES:
            raise ValueError(f"source exceeds Firestore document size limit: {relative}")
        try:
            body = raw.decode("utf-8")
        except UnicodeDecodeError as error:
            raise ValueError(f"binary or non-UTF-8 approved source: {relative}") from error
        if "\x00" in body:
            raise ValueError(f"binary source is not allowed: {relative}")
        body = _sanitize_source_text(body, workspace_root)
        body = body.replace("http://gitlab.samir.co.id", "https://gitlab.samir.co.id")
        body = body.replace(str(workspace_root), "")
        if len(body.encode("utf-8")) > MAX_BODY_BYTES:
            raise ValueError(f"source exceeds Firestore document size limit: {relative}")
        documents.append(
            {
                "id": source["id"],
                "route": source["route"],
                "contentType": "text/plain",
                "title": PurePosixPath(relative).name,
                "body": body,
            }
        )

    if len({document["id"] for document in documents}) != len(documents):
        raise ValueError("Duplicate Firestore document IDs")
    if len({document["route"] for document in documents}) != len(documents):
        raise ValueError("Duplicate course routes")
    return sorted(documents, key=lambda document: document["route"])


def write_bundle(documents, output):
    if not documents:
        raise ValueError("Cannot write an empty Firestore bundle")
    output = Path(output).resolve()
    hosting_dist = _project_root(Path(__file__).resolve().parents[2] / "courses" / "samir-mobile-master") / "firebase-site" / "dist"
    if output.is_relative_to(hosting_dist.resolve()):
        raise ValueError("Private Firestore bundle must stay outside Hosting dist")
    if output.exists():
        raise FileExistsError(f"Bundle output already exists: {output}")

    routes = {document["route"]: document["id"] for document in documents}
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("x", encoding="utf-8") as bundle:
        bundle.write(
            json.dumps(
                {"collection": "courseManifest", "id": MANIFEST_ID, "routes": routes},
                ensure_ascii=False,
                separators=(",", ":"),
            )
            + "\n"
        )
        for document in documents:
            bundle.write(
                json.dumps(
                    {"collection": "courseContent", **document},
                    ensure_ascii=False,
                    separators=(",", ":"),
                )
                + "\n"
            )
    return output


def main():
    project_root = Path(__file__).resolve().parents[2]
    parser = argparse.ArgumentParser(description="Build a private Firestore bundle for Chiron courses.")
    parser.add_argument("--course-root", type=Path, default=project_root / "courses" / "samir-mobile-master")
    parser.add_argument("--workspace-root", type=Path, default=project_root.parent)
    parser.add_argument("--approved-sources", type=Path, default=project_root / "firebase-site" / "source-files.json")
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()

    documents = build_documents(args.course_root, args.workspace_root, args.approved_sources)
    output = write_bundle(documents, args.output)
    print(f"Built private bundle with {len(documents)} content documents and one route manifest: {output}")


if __name__ == "__main__":
    main()
