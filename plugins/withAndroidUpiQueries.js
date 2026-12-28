const { withAndroidManifest } = require('@expo/config-plugins');

const UPI_PACKAGES = [
  'com.google.android.apps.nbu.paisa.user', // Google Pay
  'com.phonepe.app', // PhonePe
  'net.one97.paytm', // Paytm
  'in.org.npci.upiapp', // BHIM
  'com.dreamplug.androidapp', // CRED
];

/**
 * Expo config plugin adding Android 11+ `<queries>` declarations for UPI payment intents
 * and popular Indian UPI apps so `Linking.canOpenURL()` can probe them safely.
 */
module.exports = function withAndroidUpiQueries(config) {
  return withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest;
    if (!manifest.queries) {
      manifest.queries = [];
    }

    const existingPackages = new Set();
    let hasUpiIntent = false;

    for (const q of manifest.queries) {
      if (Array.isArray(q.package)) {
        for (const p of q.package) {
          if (p.$?.['android:name']) existingPackages.add(p.$['android:name']);
        }
      }
      if (Array.isArray(q.intent)) {
        for (const intent of q.intent) {
          const dataList = intent.data ?? [];
          if (dataList.some((d) => d.$?.['android:scheme'] === 'upi')) {
            hasUpiIntent = true;
          }
        }
      }
    }

    const newPackages = UPI_PACKAGES.filter((pkg) => !existingPackages.has(pkg)).map((pkg) => ({
      $: { 'android:name': pkg },
    }));

    const newIntents = hasUpiIntent
      ? []
      : [
          {
            action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
            data: [{ $: { 'android:scheme': 'upi', 'android:host': 'pay' } }],
          },
        ];

    if (newPackages.length > 0 || newIntents.length > 0) {
      manifest.queries.push({
        ...(newPackages.length > 0 ? { package: newPackages } : {}),
        ...(newIntents.length > 0 ? { intent: newIntents } : {}),
      });
    }

    return modConfig;
  });
};
