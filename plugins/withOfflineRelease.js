const path = require('node:path');
const { withDangerousMod, XML } = require('expo/config-plugins');

// Only the release source set has higher priority than the app's main manifest
// without also removing the dev client's connection to Metro.
function named(parent, tag, name) {
  const entries = (parent[tag] ??= []);
  let entry = entries.find((item) => item.$?.['android:name'] === name);
  if (!entry) {
    entry = { $: { 'android:name': name } };
    entries.push(entry);
  }
  return entry;
}

async function writeReleaseManifest(androidRoot) {
  const file = path.join(androidRoot, 'app/src/release/AndroidManifest.xml');
  const { manifest } = await XML.readXMLAsync({
    path: file,
    fallback: '<manifest xmlns:android="http://schemas.android.com/apk/res/android"/>',
  });
  manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
  named(manifest, 'uses-permission', 'android.permission.INTERNET').$['tools:node'] = 'remove';

  // The system font provider can download emojis even without INTERNET on our app.
  // Keep the provider and every other AndroidX Startup initializer.
  const application = (manifest.application ??= [{}])[0];
  const startup = named(application, 'provider', 'androidx.startup.InitializationProvider');
  startup.$['android:authorities'] = '${applicationId}.androidx-startup';
  named(startup, 'meta-data', 'androidx.emoji2.text.EmojiCompatInitializer').$['tools:node'] = 'remove';
  await XML.writeXMLAsync({ path: file, xml: { manifest } });
}

module.exports = (config) =>
  withDangerousMod(config, [
    'android',
    async (mod) => {
      await writeReleaseManifest(mod.modRequest.platformProjectRoot);
      return mod;
    },
  ]);

module.exports.writeReleaseManifest = writeReleaseManifest;
