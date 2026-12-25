// يجهّز ملفات الويب ومشروع أندرويد أو iOS. مجلدات android و ios تتولد من هنا وما تنرفع على git
import { cpSync, rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
process.chdir(import.meta.dirname);

const run = c => execSync(c, { stdio: 'inherit' });
const edit = (file, find, repl) => {
  const s = readFileSync(file, 'utf8');
  if (s.includes(repl)) return;
  if (!s.includes(find)) throw new Error(`${file}: ما لگيت "${find}"`);
  writeFileSync(file, s.replace(find, repl));
};
const target = process.argv[2];

if (target === 'www') {
  rmSync('www', { recursive: true, force: true });
  cpSync('../web', 'www', { recursive: true });
  rmSync('www/sw.js');
  cpSync('node_modules/@capacitor/core/dist/capacitor.js', 'www/capacitor.js');
  // Capacitor يحقن سكربت داخل الصفحة، والـ CSP يمنعه
  writeFileSync('www/index.html', readFileSync('www/index.html', 'utf8').replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\n/, ''));
} else {
  if (!existsSync(target)) run(`npx cap add ${target}`);
  run(`npx cap sync ${target}`);
  if (target === 'android') {
    cpSync('native/res', 'android/app/src/main/res', { recursive: true });
    // الأيقونة المتكيفة الافتراضية تغطي على أيقونتنا
    rmSync('android/app/src/main/res/mipmap-anydpi-v26', { recursive: true, force: true });
    cpSync('native/MainActivity.java', 'android/app/src/main/java/iq/saydaliyati/pos/MainActivity.java');
    edit('android/app/src/main/AndroidManifest.xml', '<uses-permission android:name="android.permission.INTERNET" />',
      '<uses-permission android:name="android.permission.INTERNET" />\n    <uses-permission android:name="android.permission.CAMERA" />\n    <uses-feature android:name="android.hardware.camera" android:required="false" />');
  } else {
    cpSync('native/ios-icon.png', 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png');
    const delegate = 'ios/App/App/AppDelegate.swift';
    if (!readFileSync(delegate, 'utf8').includes('PrinterPlugin')) writeFileSync(delegate, readFileSync(delegate, 'utf8') + readFileSync('native/Printer.swift', 'utf8'));
    edit('ios/App/App/CapacitorView.swift', '        CAPBridgeViewController()', '        MainViewController()');
    edit('ios/App/App/Info.plist', '<dict>', '<dict>\n\t<key>NSCameraUsageDescription</key>\n\t<string>الكاميرا لقراءة باركود الأدوية</string>');
  }
}
