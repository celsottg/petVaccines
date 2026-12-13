// Run after :app:processDebugManifest and :app:processReleaseManifest.
const assert = require('node:assert/strict');
const { XML } = require('expo/config-plugins');

async function check(variant) {
  const release = variant === 'release';
  const task = release ? 'processReleaseManifest' : 'processDebugManifest';
  const path = `android/app/build/intermediates/merged_manifests/${variant}/${task}/AndroidManifest.xml`;
  const { manifest } = await XML.readXMLAsync({ path });
  const names = (entries) => entries.map((entry) => entry.$['android:name']);
  const permissions = names([...manifest['uses-permission'], ...(manifest['uses-permission-sdk-23'] ?? [])]);
  assert.equal(permissions.includes('android.permission.INTERNET'), !release, variant + ' INTERNET');
  const app = manifest.application[0];
  const startup = app.provider.find((item) => item.$['android:name'] === 'androidx.startup.InitializationProvider');
  const initializers = names(startup['meta-data']);
  assert(initializers.includes('androidx.lifecycle.ProcessLifecycleInitializer'), variant + ' lifecycle');
  if (release) {
    assert(!initializers.includes('androidx.emoji2.text.EmojiCompatInitializer'), 'release downloads emoji');
    assert.equal(app.$['android:allowBackup'], 'false');
  }
  console.log(variant, 'manifest OK');
}

Promise.all([check('debug'), check('release')]).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
