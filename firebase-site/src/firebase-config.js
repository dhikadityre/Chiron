import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore } from "firebase/firestore";

export async function initializeFirebase() {
  const response = await fetch("/firebase-config.json", { cache: "no-store" });
  if (!response.ok) {
    throw new Error("firebase-config-unavailable");
  }

  const settings = await response.json();
  const config = settings.firebaseConfig;
  if (
    !config ||
    typeof config.apiKey !== "string" ||
    typeof config.authDomain !== "string" ||
    typeof config.projectId !== "string" ||
    typeof config.appId !== "string"
  ) {
    throw new Error("firebase-config-invalid");
  }

  const app = initializeApp(config);
  const auth = getAuth(app);
  const db = getFirestore(app);

  if (settings.useEmulators === true) {
    const host = window.location.hostname;
    if (!host || host === "0.0.0.0") {
      throw new Error("emulator-host-invalid");
    }
    connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
    connectFirestoreEmulator(db, host, 8080);
  }

  return { auth, db };
}
