import {
  isSignInWithEmailLink,
  sendSignInLinkToEmail,
  signInWithEmailLink,
  signOut,
} from "firebase/auth";

export const ALLOWED_EMAILS = Object.freeze([
  "dhikadityre.dev@gmail.com",
  "dhikaaditya1@gmail.com",
  "developer@samir.co.id",
]);

const allowedEmails = new Set(ALLOWED_EMAILS);

export function isAllowedEmail(email) {
  return typeof email === "string" && allowedEmails.has(email.trim().toLowerCase());
}

export function isAllowedUser(user) {
  return Boolean(user && user.emailVerified === true && isAllowedEmail(user.email));
}

export async function sendLoginLink(auth, email, continueUrl) {
  const address = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!isAllowedEmail(address)) {
    throw new Error("email-not-allowed");
  }

  await sendSignInLinkToEmail(auth, address, {
    url: continueUrl,
    handleCodeInApp: true,
  });
}

export async function resolveSignInLink(auth, url, email) {
  const address = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!isSignInWithEmailLink(auth, url)) {
    throw new Error("invalid-sign-in-link");
  }
  if (!isAllowedEmail(address)) {
    throw new Error("email-not-allowed");
  }

  const credential = await signInWithEmailLink(auth, address, url);
  if (!isAllowedUser(credential.user)) {
    await signOut(auth);
    throw new Error("email-not-verified");
  }

  return credential.user;
}
