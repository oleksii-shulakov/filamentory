// Applies Filamentory's native settings to the Capacitor projects in android/ and ios/.
// Safe to run any number of times; run it after `npx cap add …` or after changing the version.
//
//   npm run native:config
//
// Version comes from package.json: "version" (shown to users) and "build" (store build number, bump every upload).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import xcode from 'xcode'

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const VERSION = pkg.version
const BUILD = Number(pkg.build ?? 1)
const SCHEME = 'filamentory'

const edit = (path, fn) => {
  if (!existsSync(path)) return console.log('skip (missing):', path)
  const before = readFileSync(path, 'utf8')
  const after = fn(before)
  if (after !== before) writeFileSync(path, after)
  console.log(after !== before ? 'updated:' : 'ok:', path)
}
const once = (s, marker, insert) => (s.includes(marker) ? s : insert(s))

// ---------------------------------------------------------------- Android
edit('android/app/src/main/AndroidManifest.xml', (s) => {
  s = once(s, 'android.permission.NFC', (x) =>
    x.replace(
      '<uses-permission android:name="android.permission.INTERNET" />',
      `<uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.NFC" />
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-feature android:name="android.hardware.nfc" android:required="false" />
    <uses-feature android:name="android.hardware.camera" android:required="false" />`,
    ),
  )
  s = once(s, `android:scheme="${SCHEME}"`, (x) =>
    x.replace(
      /(<category android:name="android.intent.category.LAUNCHER" \/>\s*<\/intent-filter>)/,
      `$1

            <!-- Deep link: ${SCHEME}://open#spool=<id> (QR codes, links) -->
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="${SCHEME}" />
            </intent-filter>

            <!-- Tapping a spool NFC sticker opens the app even when it is closed -->
            <intent-filter>
                <action android:name="android.nfc.action.NDEF_DISCOVERED" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:scheme="${SCHEME}" />
            </intent-filter>`,
    ),
  )
  return s
})

edit('android/app/build.gradle', (s) => {
  s = once(s, 'keystore.properties', (x) =>
    x.replace(
      "apply plugin: 'com.android.application'\n",
      `apply plugin: 'com.android.application'

// Release signing: android/keystore.properties (never commit it, never lose the keystore).
def keystorePropertiesFile = rootProject.file("keystore.properties")
def keystoreProperties = new Properties()
if (keystorePropertiesFile.exists()) {
    keystoreProperties.load(new FileInputStream(keystorePropertiesFile))
}
`,
    ),
  )
  s = once(s, 'signingConfigs {', (x) =>
    x.replace(
      '    buildTypes {\n        release {\n',
      `    signingConfigs {
        release {
            if (keystorePropertiesFile.exists()) {
                storeFile file(keystoreProperties['storeFile'])
                storePassword keystoreProperties['storePassword']
                keyAlias keystoreProperties['keyAlias']
                keyPassword keystoreProperties['keyPassword']
            }
        }
    }
    buildTypes {
        release {
            if (keystorePropertiesFile.exists()) signingConfig signingConfigs.release
`,
    ),
  )
  s = s.replace(/versionCode \d+/, `versionCode ${BUILD}`).replace(/versionName "[^"]*"/, `versionName "${VERSION}"`)
  return s
})

edit('android/.gitignore', (s) => once(s, 'keystore.properties', (x) => x.trimEnd() + '\n\n# release signing\nkeystore.properties\n*.jks\n*.keystore\n'))

// ---------------------------------------------------------------- iOS
const plistKeys = {
  NFCReaderUsageDescription: 'Reads and writes NFC tags on filament spools.',
  NSCameraUsageDescription:
    'Uses the camera to scan spool boxes and labels (barcode and printed colour code) so their material and colour are filled in for you. Images stay on your device.',
  NSPhotoLibraryUsageDescription: 'Lets you pick photos of spool labels to recognise their material and colour. Photos stay on your device.',
}
/** Apple Developer team (Oleksii Shulakov, individual). */
const TEAM_ID = '2J424CKG68'
edit('ios/App/App/Info.plist', (s) => {
  let add = ''
  for (const [k, v] of Object.entries(plistKeys)) {
    const re = new RegExp(`(<key>${k}</key>\\s*<string>)[^<]*(</string>)`)
    if (re.test(s)) s = s.replace(re, `$1${v}$2`) // keep wording current
    else add += `\t<key>${k}</key>\n\t<string>${v}</string>\n`
  }
  if (!s.includes('<key>ITSAppUsesNonExemptEncryption</key>')) add += '\t<key>ITSAppUsesNonExemptEncryption</key>\n\t<false/>\n'
  if (!s.includes('<key>CFBundleURLTypes</key>'))
    add += `\t<key>CFBundleURLTypes</key>\n\t<array>\n\t\t<dict>\n\t\t\t<key>CFBundleURLName</key>\n\t\t\t<string>${SCHEME}</string>\n\t\t\t<key>CFBundleURLSchemes</key>\n\t\t\t<array>\n\t\t\t\t<string>${SCHEME}</string>\n\t\t\t</array>\n\t\t</dict>\n\t</array>\n`
  if (!s.includes('<key>CFBundleLocalizations</key>'))
    add += '\t<key>CFBundleLocalizations</key>\n\t<array>\n\t\t<string>en</string>\n\t\t<string>uk</string>\n\t</array>\n'
  if (!add) return s
  const i = s.lastIndexOf('</dict>')
  return s.slice(0, i) + add + s.slice(i)
})

// Only TAG: since the iOS 26 SDK App Store Connect rejects "NDEF" here (TAG covers NDEF reading/writing).
const ENTITLEMENTS = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>com.apple.developer.nfc.readersession.formats</key>
	<array>
		<string>TAG</string>
	</array>
</dict>
</plist>
`
// No tracking, no data collected by the app itself. Capacitor ships its own manifest for the APIs it uses.
const PRIVACY = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>NSPrivacyTracking</key>
	<false/>
	<key>NSPrivacyTrackingDomains</key>
	<array/>
	<key>NSPrivacyCollectedDataTypes</key>
	<array/>
	<key>NSPrivacyAccessedAPITypes</key>
	<array/>
</dict>
</plist>
`
if (existsSync('ios/App/App')) {
  writeFileSync('ios/App/App/App.entitlements', ENTITLEMENTS)
  writeFileSync('ios/App/App/PrivacyInfo.xcprivacy', PRIVACY)

  const pbxPath = 'ios/App/App.xcodeproj/project.pbxproj'
  const proj = xcode.project(pbxPath).parseSync()
  const group = proj.findPBXGroupKey({ name: 'App' }) ?? proj.findPBXGroupKey({ path: 'App' })
  const has = (name) => Object.values(proj.pbxFileReferenceSection()).some((f) => typeof f === 'object' && String(f.path).replace(/"/g, '') === name)
  // fix references written by an earlier run of this script
  for (const f of Object.values(proj.pbxFileReferenceSection())) {
    if (typeof f !== 'object') continue
    for (const k of ['fileEncoding', 'explicitFileType']) if (f[k] === undefined || f[k] === 'undefined') delete f[k]
  }
  if (!has('PrivacyInfo.xcprivacy')) proj.addResourceFile('PrivacyInfo.xcprivacy', {}, group)
  if (!has('App.entitlements')) proj.addFile('App.entitlements', group)
  for (const [k, v] of Object.entries({
    CODE_SIGN_ENTITLEMENTS: 'App/App.entitlements',
    MARKETING_VERSION: VERSION,
    CURRENT_PROJECT_VERSION: String(BUILD),
    DEVELOPMENT_TEAM: TEAM_ID,
    CODE_SIGN_STYLE: 'Automatic',
  }))
    proj.updateBuildProperty(k, v, null, 'App')
  // The xcode library leaves placeholder attributes on new file references: write what Xcode itself writes.
  const out = proj
    .writeSync()
    .replace(/ fileEncoding = undefined;| explicitFileType = undefined;| includeInIndex = 0;/g, '')
    .replace(/(path = "?PrivacyInfo\.xcprivacy"?; sourceTree = "<group>";) lastKnownFileType = unknown;/, '$1 lastKnownFileType = text.xml;')
    .replace(/(path = "?App\.entitlements"?; sourceTree = "<group>";) lastKnownFileType = unknown;/, '$1 lastKnownFileType = text.plist.entitlements;')
  writeFileSync(pbxPath, out)
  console.log('updated:', pbxPath, `(version ${VERSION}, build ${BUILD}, entitlements, privacy manifest)`)
}

// ------------------------------------------------- iOS Swift packages without symlinks
// Capacitor points every Swift package at ios/App/CapApp-SPM/symlinks/capacitor-ios, a symlink into node_modules.
// Copying the project (zip, cloud folders, some file shares) turns that symlink into a plain file and Xcode then
// fails with "Missing package product 'CapApp-SPM'". Point all of them straight at node_modules instead.
if (existsSync('ios/App/CapApp-SPM/Package.swift')) {
  const SYM = 'symlinks/capacitor-ios'
  edit('ios/App/CapApp-SPM/Package.swift', (s) => s.replace(`path: "${SYM}"`, 'path: "../../../node_modules/@capacitor/ios"'))
  const app = readFileSync('ios/App/CapApp-SPM/Package.swift', 'utf8')
  for (const m of app.matchAll(/path: "\.\.\/\.\.\/\.\.\/node_modules\/(@[^/"]+\/[^"]+|[^@"][^"]*)"/g)) {
    const pkgDir = `node_modules/${m[1]}`
    if (m[1] === '@capacitor/ios' || !existsSync(`${pkgDir}/Package.swift`)) continue
    // from node_modules/<scope>/<name> (or node_modules/<name>) up to node_modules/@capacitor/ios
    const up = m[1].startsWith('@') ? '../../@capacitor/ios' : '../@capacitor/ios'
    edit(`${pkgDir}/Package.swift`, (s) => s.replace(/path: "[^"]*symlinks\/capacitor-ios"/, `path: "${up}"`))
  }
  console.log('ok: Swift package paths point at node_modules (no symlinks needed)')
}
