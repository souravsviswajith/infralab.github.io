import { access } from 'node:fs/promises';
import { constants } from 'node:fs';

const configPath = new URL('../firebase-applet-config.json', import.meta.url);

try {
  await access(configPath, constants.F_OK);
  console.error(
    'Firebase runtime configuration detected at firebase-applet-config.json. ' +
    'This file must remain local and must not be committed. Replace the exposed key in Google Cloud, ' +
    'then use a new API-restricted key in your local configuration.'
  );
  process.exit(1);
} catch (error) {
  if (error?.code === 'ENOENT') {
    console.error(
      'Firebase config is not present in this checkout. For local builds, copy ' +
      'firebase-applet-config.example.json to firebase-applet-config.json and fill it with ' +
      'the rotated, API-restricted key. Keep the populated file untracked.'
    );
    process.exit(1);
  }
  throw error;
}
