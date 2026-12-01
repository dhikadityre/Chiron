import {
  isSignInWithEmailLink,
  onAuthStateChanged,
  signOut,
} from "firebase/auth";

import { isAllowedEmail, isAllowedUser, resolveSignInLink, sendLoginLink } from "./auth.js";
import { escapePlainText, loadRoute } from "./content.js";
import { initializeFirebase } from "./firebase-config.js";

const loginView = document.querySelector("#login-view");
const loginForm = document.querySelector("#login-form");
const loginEmail = document.querySelector("#login-email");
const loginTitle = document.querySelector("#login-title");
const loginSubmit = document.querySelector("#login-submit");
const loginMessage = document.querySelector("#login-message");
const readerView = document.querySelector("#reader-view");
const readerTitle = document.querySelector("#reader-title");
const readerStatus = document.querySelector("#reader-status");
const readerContent = document.querySelector("#reader-content");
const appStatus = document.querySelector("#app-status");
const accountControls = document.querySelector("#account-controls");
const accountEmail = document.querySelector("#account-email");
const signOutButton = document.querySelector("#sign-out");

let auth;
let db;
let currentUser = null;
let activeFrame = null;
let activeFrameToken = null;
let loadVersion = 0;
let completingSignIn = false;

function clearReader() {
  loadVersion += 1;
  activeFrame?.remove();
  activeFrame = null;
  activeFrameToken = null;
  readerContent.replaceChildren();
  readerView.hidden = true;
  accountControls.hidden = true;
}

function renderLogin(message = "", completing = false) {
  clearReader();
  currentUser = null;
  loginView.hidden = false;
  loginTitle.textContent = completing ? "Selesaikan masuk" : "Masuk ke Chiron";
  loginSubmit.textContent = completing ? "Verifikasi tautan masuk" : "Kirim tautan masuk";
  loginEmail.autocomplete = "email";
  loginEmail.required = true;
  loginMessage.textContent = message;
  loginSubmit.disabled = !auth;
  appStatus.textContent = "";
}

function setLoginBusy(message) {
  loginMessage.textContent = message;
  loginSubmit.disabled = true;
}

function readLocalCourseState() {
  const snapshot = {};
  try {
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (key?.startsWith("chiron_anno_") || key?.startsWith("chiron_markers_")) {
        snapshot[key] = window.localStorage.getItem(key);
      }
    }
  } catch {
    return snapshot;
  }
  return snapshot;
}

function safeScriptJson(value) {
  return JSON.stringify(value)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026");
}

function makeCourseDocument(body, route, channelToken) {
  const origin = window.location.origin;
  const baseUrl = new URL(route, origin).href;
  const contentPolicy = [
    "default-src 'none'",
    `script-src 'unsafe-inline' ${origin}`,
    `style-src 'unsafe-inline' ${origin}`,
    `img-src ${origin} data:`,
    `font-src ${origin} data:`,
    "connect-src 'none'",
    `base-uri ${origin}`,
    "form-action 'none'",
    "object-src 'none'",
    "frame-src 'none'",
    "navigate-to 'self'",
  ].join("; ");
  const localState = safeScriptJson(readLocalCourseState());
  const injectedHead = `
    <meta http-equiv="Content-Security-Policy" content="${escapePlainText(contentPolicy)}">
    <base href="${escapePlainText(baseUrl)}">
    <script type="application/json" id="chiron-local-state">${localState}</script>
    <script>
      (() => {
        const channelToken = ${JSON.stringify(channelToken)};
        const seed = JSON.parse(document.querySelector("#chiron-local-state").textContent);
        const allowedKey = (key) => key.startsWith("chiron_anno_") || key.startsWith("chiron_markers_");
        const state = new Map(Object.entries(seed));
        const storage = {
          get length() { return state.size; },
          key(index) { return Array.from(state.keys())[index] ?? null; },
          getItem(key) { return state.has(String(key)) ? state.get(String(key)) : null; },
          setItem(key, value) {
            key = String(key);
            value = String(value);
            if (!allowedKey(key)) return;
            state.set(key, value);
            parent.postMessage({ channel: "chiron-reader", token: channelToken, type: "storage", operation: "set", key, value }, "*");
          },
          removeItem(key) {
            key = String(key);
            if (!allowedKey(key)) return;
            state.delete(key);
            parent.postMessage({ channel: "chiron-reader", token: channelToken, type: "storage", operation: "remove", key }, "*");
          },
          clear() {
            for (const key of Array.from(state.keys())) this.removeItem(key);
          },
        };
        Object.defineProperty(window, "localStorage", { configurable: false, value: storage });

        document.addEventListener("click", (event) => {
          const target = event.target;
          const link = target instanceof Element ? target.closest("a[href]") : null;
          if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download")) return;
          const destination = new URL(link.href, document.baseURI);
          const current = new URL(document.baseURI);
          if (destination.origin !== current.origin) return;
          if (destination.pathname === current.pathname && destination.search === current.search) return;
          event.preventDefault();
          parent.postMessage({
            channel: "chiron-reader",
            token: channelToken,
            type: "navigate",
            href: destination.pathname + destination.search + destination.hash,
          }, "*");
        });

        const hash = ${JSON.stringify(new URL(route, origin).hash)};
        if (hash) {
          document.addEventListener("DOMContentLoaded", () => {
            requestAnimationFrame(() => {
              document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView();
            });
          }, { once: true });
        }
      })();
    </script>
  `;

  if (/<head\b[^>]*>/i.test(body)) {
    return body.replace(/<head\b[^>]*>/i, (head) => `${head}${injectedHead}`);
  }
  return `<!doctype html><html lang="id"><head>${injectedHead}</head><body>${body}</body></html>`;
}

function renderCourse(course, user) {
  loginView.hidden = true;
  readerView.hidden = false;
  accountControls.hidden = false;
  accountEmail.textContent = user.email ?? "";
  readerTitle.textContent = course.title;
  readerStatus.textContent = "";
  readerContent.replaceChildren();

  if (course.contentType === "text/plain") {
    const source = document.createElement("pre");
    source.className = "source-body";
    source.innerHTML = escapePlainText(course.body);
    readerContent.append(source);
    return;
  }

  const frame = document.createElement("iframe");
  const channelToken = window.crypto.randomUUID();
  frame.id = "course-frame";
  frame.title = course.title;
  frame.setAttribute("sandbox", "allow-scripts allow-downloads");
  frame.setAttribute("referrerpolicy", "no-referrer");
  frame.srcdoc = makeCourseDocument(
    course.body,
    window.location.pathname + window.location.hash,
    channelToken,
  );
  readerContent.append(frame);
  activeFrame = frame;
  activeFrameToken = channelToken;
}

function renderReaderError(message) {
  readerContent.replaceChildren();
  activeFrame = null;
  activeFrameToken = null;
  readerStatus.textContent = message;
  readerView.hidden = false;
  loginView.hidden = true;
  accountControls.hidden = Boolean(!currentUser);
}

async function loadCurrentRoute(user) {
  const version = ++loadVersion;
  currentUser = user;
  loginView.hidden = true;
  readerView.hidden = false;
  accountControls.hidden = false;
  accountEmail.textContent = user.email ?? "";
  readerTitle.textContent = "Memuat materi";
  readerStatus.textContent = "Memeriksa akses materi…";
  readerContent.replaceChildren();
  activeFrame?.remove();
  activeFrame = null;
  activeFrameToken = null;

  try {
    const course = await loadRoute(window.location.pathname + window.location.search, user, db);
    if (version !== loadVersion || !isAllowedUser(auth.currentUser)) {
      return;
    }
    renderCourse(course, user);
  } catch (error) {
    if (version !== loadVersion) {
      return;
    }
    const message = error?.message === "course-route-not-found"
      ? "Rute materi tidak ditemukan."
      : "Materi tidak dapat dimuat. Sesi mungkin berakhir atau akses belum tersedia.";
    renderReaderError(message);
  }
}

function handleFrameMessage(event) {
  if (event.origin !== "null" || !activeFrameToken) {
    return;
  }
  const message = event.data;
  if (message?.channel !== "chiron-reader" || message.token !== activeFrameToken) {
    return;
  }

  if (message.type === "navigate" && typeof message.href === "string") {
    let destination;
    try {
      destination = new URL(message.href, window.location.origin);
    } catch {
      return;
    }
    if (destination.origin !== window.location.origin || !currentUser || !isAllowedUser(currentUser)) {
      return;
    }
    window.history.pushState(null, "", destination.pathname + destination.search + destination.hash);
    void loadCurrentRoute(currentUser);
    return;
  }

  if (message.type !== "storage" || !currentUser || !isAllowedUser(currentUser)) {
    return;
  }
  const key = message.key;
  if (
    typeof key !== "string" ||
    key.length > 512 ||
    !(key.startsWith("chiron_anno_") || key.startsWith("chiron_markers_"))
  ) {
    return;
  }
  try {
    if (message.operation === "remove") {
      window.localStorage.removeItem(key);
    } else if (
      message.operation === "set" &&
      typeof message.value === "string" &&
      message.value.length <= 500_000
    ) {
      window.localStorage.setItem(key, message.value);
    }
  } catch {
    readerStatus.textContent = "Penyimpanan lokal browser tidak tersedia; anotasi tidak tersimpan.";
  }
}

function cleanActionUrl() {
  const action = new URL(window.location.href);
  const continueUrl = action.searchParams.get("continueUrl");
  let destination = new URL("/", window.location.origin);
  if (continueUrl) {
    try {
      const candidate = new URL(continueUrl);
      if (candidate.origin === window.location.origin) {
        destination = candidate;
      }
    } catch {
      // Fall back to the site root when the action URL has no safe return route.
    }
  }
  window.history.replaceState(
    null,
    "",
    destination.pathname + destination.search + destination.hash,
  );
}

async function finishSignIn(email) {
  completingSignIn = true;
  setLoginBusy("Memverifikasi tautan masuk…");
  try {
    await resolveSignInLink(auth, window.location.href, email);
    window.sessionStorage.removeItem("chironSignInEmail");
    cleanActionUrl();
  } catch {
    window.sessionStorage.removeItem("chironSignInEmail");
    renderLogin("Tautan tidak valid, kedaluwarsa, atau email ini tidak memiliki akses.", false);
  } finally {
    completingSignIn = false;
  }
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!auth) {
    loginMessage.textContent = "Layanan autentikasi belum siap.";
    return;
  }
  const email = loginEmail.value.trim();
  const completing = isSignInWithEmailLink(auth, window.location.href);
  if (completing) {
    await finishSignIn(email);
    return;
  }
  if (!isAllowedEmail(email)) {
    loginMessage.textContent = "Email ini tidak memiliki akses ke materi.";
    return;
  }

  loginSubmit.disabled = true;
  loginMessage.textContent = "Mengirim tautan masuk…";
  try {
    const continueUrl = window.location.origin + window.location.pathname + window.location.search + window.location.hash;
    await sendLoginLink(auth, email, continueUrl);
    window.sessionStorage.setItem("chironSignInEmail", email.trim().toLowerCase());
    loginMessage.textContent = "Tautan sekali pakai telah dikirim. Buka email ini di perangkat yang sama.";
  } catch {
    loginMessage.textContent = "Tautan tidak dapat dikirim. Periksa email dan konfigurasi autentikasi.";
  } finally {
    loginSubmit.disabled = false;
  }
});

signOutButton.addEventListener("click", async () => {
  clearReader();
  loginView.hidden = false;
  loginMessage.textContent = "Keluar dari sesi…";
  loginSubmit.disabled = true;
  try {
    await signOut(auth);
    renderLogin("Sesi telah ditutup.");
  } catch {
    renderLogin("Sesi tidak dapat ditutup. Muat ulang halaman sebelum melanjutkan.");
  }
});

window.addEventListener("message", handleFrameMessage);
window.addEventListener("popstate", () => {
  if (currentUser && isAllowedUser(currentUser)) {
    void loadCurrentRoute(currentUser);
  }
});

async function start() {
  try {
    ({ auth, db } = await initializeFirebase());
  } catch {
    renderLogin("Layanan autentikasi belum siap. Coba lagi nanti.");
    return;
  }

  const isActionLink = isSignInWithEmailLink(auth, window.location.href);
  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      currentUser = null;
      if (!completingSignIn && !isActionLink) {
        renderLogin();
      }
      return;
    }
    if (!isAllowedUser(user)) {
      renderLogin("Akun ini tidak memiliki akses.");
      await signOut(auth);
      return;
    }
    await loadCurrentRoute(user);
  });

  if (isActionLink) {
    let savedEmail = "";
    try {
      savedEmail = window.sessionStorage.getItem("chironSignInEmail") ?? "";
    } catch {
      savedEmail = "";
    }
    renderLogin(
      savedEmail
        ? "Menyelesaikan autentikasi email…"
        : "Masukkan email yang menerima tautan untuk menyelesaikan masuk.",
      true,
    );
    if (savedEmail) {
      await finishSignIn(savedEmail);
    }
  } else if (!auth.currentUser) {
    renderLogin();
  }
}

void start();
