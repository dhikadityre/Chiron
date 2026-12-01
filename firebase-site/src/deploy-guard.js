export function assertProductionBuild(buildConfig) {
  if (buildConfig?.useEmulators === true) {
    throw new Error("Firebase Hosting deploy refused: emulator build cannot be deployed.");
  }
  if (buildConfig?.useEmulators !== false) {
    throw new Error("Firebase Hosting deploy refused: build is missing an explicit production configuration.");
  }

  const projectId = buildConfig.firebaseConfig?.projectId;
  if (typeof projectId !== "string" || projectId.trim() === "") {
    throw new Error("Firebase Hosting deploy refused: production Firebase project ID is missing.");
  }
  if (projectId.startsWith("demo-")) {
    throw new Error("Firebase Hosting deploy refused: demo Firebase projects cannot be deployed.");
  }
}
