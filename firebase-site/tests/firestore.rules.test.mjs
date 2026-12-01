import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';

const projectId = 'demo-chiron-protected';
const rulesPath = new URL('../firestore.rules', import.meta.url);
const permissiveBaseline = `
  rules_version = '2';
  service cloud.firestore {
    match /databases/{database}/documents {
      match /{document=**} { allow read, write: if true; }
    }
  }
`;
const rules = (() => {
  try {
    return readFileSync(rulesPath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return permissiveBaseline;
    throw error;
  }
})();
const approvedEmails = [
  'dhikadityre.dev@gmail.com',
  'dhikaaditya1@gmail.com',
  'developer@samir.co.id',
];
const [emulatorHost, emulatorPort] = (
  process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080'
).split(':');

let environment;

before(async () => {
  environment = await initializeTestEnvironment({
    projectId,
    firestore: {
      host: emulatorHost,
      port: Number(emulatorPort),
      rules,
    },
  });
});

after(async () => {
  await environment?.cleanup();
});

beforeEach(async () => {
  await environment.clearFirestore();
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'courseManifest', 'routes'), {
      '/lesson.html': 'lesson',
    });
    await setDoc(doc(db, 'courseContent', 'lesson'), {
      route: '/lesson.html',
      body: 'private course content',
    });
  });
});

describe('Firestore course access rules', () => {
  it('denies anonymous reads of the manifest and course body', async () => {
    const db = environment.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, 'courseManifest', 'routes')));
    await assertFails(getDoc(doc(db, 'courseContent', 'lesson')));
  });

  it('allows each exact approved email only when verified', async () => {
    for (const email of approvedEmails) {
      const db = environment
        .authenticatedContext(`verified-${email}`, {
          email,
          email_verified: true,
        })
        .firestore();
      await assertSucceeds(getDoc(doc(db, 'courseManifest', 'routes')));
      await assertSucceeds(getDoc(doc(db, 'courseContent', 'lesson')));
    }
  });

  it('denies a verified email outside the allowlist', async () => {
    const db = environment
      .authenticatedContext('wrong-email', {
        email: 'someone@example.com',
        email_verified: true,
      })
      .firestore();
    await assertFails(getDoc(doc(db, 'courseManifest', 'routes')));
    await assertFails(getDoc(doc(db, 'courseContent', 'lesson')));
  });

  it('denies an allowlisted email without a verified-email claim', async () => {
    const db = environment
      .authenticatedContext('unverified', {
        email: approvedEmails[0],
        email_verified: false,
      })
      .firestore();
    await assertFails(getDoc(doc(db, 'courseManifest', 'routes')));
    await assertFails(getDoc(doc(db, 'courseContent', 'lesson')));
  });

  it('denies listing either protected collection', async () => {
    const db = environment
      .authenticatedContext('verified-list', {
        email: approvedEmails[0],
        email_verified: true,
      })
      .firestore();
    await assertFails(getDocs(collection(db, 'courseManifest')));
    await assertFails(getDocs(collection(db, 'courseContent')));
  });

  it('denies client create, update, and delete operations', async () => {
    const db = environment
      .authenticatedContext('verified-write', {
        email: approvedEmails[0],
        email_verified: true,
      })
      .firestore();
    await assertFails(setDoc(doc(db, 'courseContent', 'new'), { body: 'injected' }));
    await assertFails(updateDoc(doc(db, 'courseContent', 'lesson'), { body: 'changed' }));
    await assertFails(deleteDoc(doc(db, 'courseContent', 'lesson')));
  });

  it('denies reads from every unmatched path', async () => {
    const db = environment
      .authenticatedContext('verified-unknown', {
        email: approvedEmails[0],
        email_verified: true,
      })
      .firestore();
    await assertFails(getDoc(doc(db, 'profiles', 'private')));
  });
});
