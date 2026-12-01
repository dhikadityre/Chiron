import { doc, getDoc } from "firebase/firestore";

import { isAllowedUser } from "./auth.js";

const ROUTE_ORIGIN = "https://chiron.invalid";
const DOCUMENT_ID = /^(?:page|source)-[a-f0-9]{16}$/;

export function resolveRouteDocumentId(route, manifest) {
  if (typeof route !== "string") {
    return null;
  }

  let pathname;
  try {
    const url = new URL(route, ROUTE_ORIGIN);
    if (url.origin !== ROUTE_ORIGIN) {
      return null;
    }
    pathname = url.pathname;
  } catch {
    return null;
  }

  const routes = manifest?.routes;
  if (!routes || !Object.hasOwn(routes, pathname)) {
    return null;
  }

  const id = routes[pathname];
  return typeof id === "string" && DOCUMENT_ID.test(id) ? id : null;
}

export function escapePlainText(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export async function loadRoute(route, user, db) {
  if (!isAllowedUser(user)) {
    throw new Error("access-denied");
  }

  const manifestSnapshot = await getDoc(doc(db, "courseManifest", "routes"));
  if (!manifestSnapshot.exists()) {
    throw new Error("manifest-not-found");
  }

  const documentId = resolveRouteDocumentId(route, manifestSnapshot.data());
  if (!documentId) {
    throw new Error("course-route-not-found");
  }

  const contentSnapshot = await getDoc(doc(db, "courseContent", documentId));
  if (!contentSnapshot.exists()) {
    throw new Error("course-content-not-found");
  }

  const content = contentSnapshot.data();
  if (
    typeof content.title !== "string" ||
    typeof content.body !== "string" ||
    !["text/html", "text/plain"].includes(content.contentType)
  ) {
    throw new Error("invalid-course-content");
  }

  return {
    id: contentSnapshot.id,
    route: content.route,
    contentType: content.contentType,
    title: content.title,
    body: content.body,
  };
}
