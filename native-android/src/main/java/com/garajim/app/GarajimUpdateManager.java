package com.garajim.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;
import android.content.Context;
import androidx.core.content.FileProvider;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.BufferedInputStream;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;

public final class GarajimUpdateManager {
    private static final String API = "https://api.github.com/repos/xarionawashere/garajim/releases/latest";
    private static final String PREFS = "garajim_updates";
    private static final String LAST_PROMPT = "last_prompt_tag";
    private static final String PENDING_APK = "pending_apk";
    private static volatile boolean checking = false;
    private GarajimUpdateManager() {}
    private static volatile boolean testMenuShown = false;

    /** Debug APK'larında güncelleme arayüzünü Release yayımlamadan sınamak için. */
    public static void showTestMenu(Activity activity) {
        if (activity == null || activity.isFinishing() || activity.isDestroyed() || testMenuShown) return;
        testMenuShown = true;
        new AlertDialog.Builder(activity)
                .setTitle("Garajım · Güncelleme test aracı")
                .setMessage("Bu menü yalnızca test derlemesinde görünür. Bildirim örneği gerçek APK indirmez ve kurulum başlatmaz.")
                .setCancelable(true)
                .setNegativeButton("Kapat", (d, w) -> {})
                .setNeutralButton("Gerçek kontrol", (d, w) -> checkIfNeeded(activity))
                .setPositiveButton("Bildirim örneğini göster", (d, w) -> showTestUpdateDialog(activity))
                .show();
    }

    private static void showTestUpdateDialog(Activity activity) {
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) return;
        new AlertDialog.Builder(activity)
                .setTitle("Garajım için güncelleme hazır · TEST")
                .setMessage("Bu bir arayüz denemesidir.\n\nYüklü sürüm: " + installedVersion(activity)
                        + "\nÖrnek yeni sürüm: v99.0.0\n\nGerçek APK indirilmez; Android kurulum ekranı açılmaz.")
                .setCancelable(true)
                .setNegativeButton("Daha sonra", (d, w) -> {})
                .setPositiveButton("Kapat", (d, w) -> {})
                .show();
    }


    public static void checkIfNeeded(Activity activity) {
        if (activity == null || activity.isFinishing() || checking) return;
        SharedPreferences prefs = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        long now = System.currentTimeMillis();
        long lastSuccess = prefs.getLong("last_check_ms", 0L);
        long lastAttempt = prefs.getLong("last_attempt_ms", 0L);
        if (now - lastSuccess < 12L * 60L * 60L * 1000L) return;
        if (now - lastAttempt < 10L * 60L * 1000L) return;
        synchronized (GarajimUpdateManager.class) {
            if (checking) return;
            checking = true;
            prefs.edit().putLong("last_attempt_ms", now).apply();
        }
        new Thread(() -> {
            JSONObject release = null;
            try {
                release = getJson(API);
            } catch (Exception ignored) { }
            final JSONObject result = release;
            activity.runOnUiThread(() -> {
                checking = false;
                if (activity.isFinishing() || activity.isDestroyed()) return;
                if (result == null) return;
                prefs.edit().putLong("last_check_ms", System.currentTimeMillis()).apply();
                if (result.optBoolean("draft", true) || result.optBoolean("prerelease", true)) return;
                String tag = result.optString("tag_name", "");
                String current = installedVersion(activity);
                if (tag.isEmpty() || compareVersions(tag, current) <= 0) return;
                if (tag.equals(prefs.getString(LAST_PROMPT, ""))) return;
                JSONArray assets = result.optJSONArray("assets");
                String apkUrl = null, apkName = null, apkDigest = "", sumsUrl = null;
                if (assets != null) {
                    for (int i = 0; i < assets.length(); i++) {
                        JSONObject asset = assets.optJSONObject(i);
                        if (asset == null) continue;
                        String name = asset.optString("name", "");
                        String url = asset.optString("browser_download_url", "");
                        if (name.startsWith("Garajim-Telefon-") && name.endsWith(".apk")) {
                            apkName = name; apkUrl = url; apkDigest = asset.optString("digest", "");
                        } else if ("SHA256SUMS.txt".equals(name)) {
                            sumsUrl = url;
                        }
                    }
                }
                if (apkUrl == null || apkName == null || (sumsUrl == null && normalizeDigest(apkDigest).isEmpty())) return;
                showUpdateDialog(activity, tag, result.optString("body", ""), apkName, apkUrl, sumsUrl, apkDigest);
            });
        }, "garajim-update-check").start();
    }

    public static void resumePendingInstall(Activity activity) {
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) return;
        SharedPreferences prefs = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String path = prefs.getString(PENDING_APK, "");
        if (path.isEmpty()) return;
        File file = new File(path);
        if (!file.isFile() || file.length() == 0) {
            prefs.edit().remove(PENDING_APK).apply();
            return;
        }
        if (Build.VERSION.SDK_INT >= 26 && !activity.getPackageManager().canRequestPackageInstalls()) return;
        prefs.edit().remove(PENDING_APK).apply();
        launchInstaller(activity, file);
    }

    private static void showUpdateDialog(Activity activity, String tag, String notes,
                                         String apkName, String apkUrl, String sumsUrl, String apkDigest) {
        String summary = notes == null ? "" : notes.trim();
        if (summary.length() > 1200) summary = summary.substring(0, 1200) + "…";
        String message = "Yüklü sürüm: " + installedVersion(activity) + "\nYeni sürüm: " + tag
                + (summary.isEmpty() ? "" : "\n\nYenilikler:\n" + summary)
                + "\n\nAPK indirilecek; kurulum Android tarafından onaylanacaktır.";
        new AlertDialog.Builder(activity)
                .setTitle("Garajım için güncelleme hazır")
                .setMessage(message)
                .setCancelable(true)
                .setNegativeButton("Daha sonra", (d, w) ->
                        activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(LAST_PROMPT, tag).apply())
                .setPositiveButton("Güncelle", (d, w) -> downloadAndInstall(activity, tag, apkName, apkUrl, sumsUrl, apkDigest))
                .setOnCancelListener(d ->
                        activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(LAST_PROMPT, tag).apply())
                .show();
    }

    private static void downloadAndInstall(Activity activity, String tag, String apkName, String apkUrl, String sumsUrl, String apkDigest) {
        AlertDialog progress = new AlertDialog.Builder(activity).setTitle("Garajım güncelleniyor")
                .setMessage("Güncelleme dosyası indiriliyor ve doğrulanıyor…")
                .setCancelable(false).create();
        progress.show();
        new Thread(() -> {
            File apk = null;
            String error = null;
            try {
                String sums = "";
                if (sumsUrl != null && !sumsUrl.isEmpty()) {
                    try { sums = getText(sumsUrl); } catch (Exception ignored) { }
                }
                String expected = expectedHash(sums, apkName);
                if (expected.isEmpty()) expected = normalizeDigest(apkDigest);
                if (expected.isEmpty()) throw new Exception("Release içinde APK için SHA-256 özeti bulunamadı.");
                File dir = new File(activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "updates");
                if (!dir.exists() && !dir.mkdirs()) throw new Exception("İndirme klasörü oluşturulamadı.");
                File temp = new File(dir, apkName + ".part");
                apk = new File(dir, apkName);
                download(apkUrl, temp);
                String actual = sha256(temp);
                if (!expected.equalsIgnoreCase(actual)) {
                    temp.delete();
                    throw new Exception("APK doğrulaması başarısız oldu. Dosya kurulmayacak.");
                }
                if (apk.exists() && !apk.delete()) throw new Exception("Eski indirme dosyası temizlenemedi.");
                if (!temp.renameTo(apk)) throw new Exception("İndirilen dosya son konumuna taşınamadı.");
            } catch (Exception e) {
                error = e.getMessage() == null ? "Güncelleme indirilemedi." : e.getMessage();
            }
            final File downloaded = apk;
            final String failure = error;
            activity.runOnUiThread(() -> {
                if (progress.isShowing()) progress.dismiss();
                if (activity.isFinishing() || activity.isDestroyed()) return;
                if (failure != null || downloaded == null || !downloaded.isFile()) {
                    new AlertDialog.Builder(activity).setTitle("Güncelleme başarısız")
                            .setMessage(failure == null ? "APK dosyası bulunamadı." : failure)
                            .setPositiveButton("Tamam", null).show();
                    return;
                }
                activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(PENDING_APK, downloaded.getAbsolutePath()).apply();
                if (Build.VERSION.SDK_INT >= 26 && !activity.getPackageManager().canRequestPackageInstalls()) {
                    new AlertDialog.Builder(activity).setTitle("Kurulum izni gerekli")
                            .setMessage("Garajım güncellemesini kurabilmek için bu uygulamadan APK yükleme izni vermen gerekiyor. İzin ekranından döndüğünde kurulum yeniden açılacak.")
                            .setNegativeButton("İptal", (d, w) -> activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(PENDING_APK).apply())
                            .setPositiveButton("Ayarları aç", (d, w) -> {
                                try {
                                    Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                            Uri.parse("package:" + activity.getPackageName()));
                                    activity.startActivity(intent);
                                } catch (Exception ex) {
                                    activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(PENDING_APK).apply();
                                }
                            }).show();
                } else {
                    activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(PENDING_APK).apply();
                    launchInstaller(activity, downloaded);
                }
            });
        }, "garajim-update-download").start();
    }

    private static void launchInstaller(Activity activity, File apk) {
        try {
            Uri uri = FileProvider.getUriForFile(activity, activity.getPackageName() + ".fileprovider", apk);
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            activity.startActivity(intent);
        } catch (Exception e) {
            new AlertDialog.Builder(activity).setTitle("Kurulum açılamadı")
                    .setMessage("APK indirildi ancak Android kurulum ekranı açılamadı. Ayarlardan bilinmeyen kaynak yükleme iznini kontrol edip tekrar deneyebilirsin.")
                    .setPositiveButton("Tamam", null).show();
        }
    }

    private static JSONObject getJson(String url) throws Exception { return new JSONObject(getText(url)); }

    private static String getText(String address) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(address).openConnection();
        c.setConnectTimeout(12000); c.setReadTimeout(20000);
        c.setRequestProperty("User-Agent", "Garajim-Android-Updater");
        c.setRequestProperty("Accept", address.contains("api.github.com") ? "application/vnd.github+json" : "*/*");
        try (InputStream in = new BufferedInputStream(c.getInputStream());
             BufferedReader reader = new BufferedReader(new InputStreamReader(in, "UTF-8"))) {
            StringBuilder b = new StringBuilder(); String line;
            while ((line = reader.readLine()) != null) b.append(line).append('\n');
            return b.toString();
        } finally { c.disconnect(); }
    }

    private static void download(String address, File target) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(address).openConnection();
        c.setConnectTimeout(15000); c.setReadTimeout(30000);
        c.setRequestProperty("User-Agent", "Garajim-Android-Updater");
        try (InputStream in = new BufferedInputStream(c.getInputStream());
             OutputStream out = new java.io.FileOutputStream(target)) {
            byte[] buffer = new byte[8192]; int n; long total = 0;
            while ((n = in.read(buffer)) != -1) {
                total += n;
                if (total > 250L * 1024L * 1024L) throw new Exception("APK boyutu beklenen sınırı aştı.");
                out.write(buffer, 0, n);
            }
            out.flush();
            if (total < 1024) throw new Exception("İndirilen APK dosyası geçersiz veya eksik.");
        } catch (Exception e) { target.delete(); throw e; }
        finally { c.disconnect(); }
    }

    private static String expectedHash(String sums, String fileName) {
        if (sums == null) return "";
        for (String line : sums.split("\\r?\\n")) {
            String trimmed = line.trim();
            if (trimmed.endsWith(fileName)) {
                String[] parts = trimmed.split("\\s+");
                if (parts.length >= 2 && parts[0].matches("(?i)[0-9a-f]{64}")) return parts[0];
            }
        }
        return "";
    }

    private static String normalizeDigest(String digest) {
        if (digest == null) return "";
        String value = digest.trim().replaceFirst("(?i)^sha256:", "");
        return value.matches("(?i)[0-9a-f]{64}") ? value.toLowerCase(Locale.US) : "";
    }

    private static String sha256(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(file)) {
            byte[] buffer = new byte[8192]; int n;
            while ((n = in.read(buffer)) != -1) digest.update(buffer, 0, n);
        }
        StringBuilder out = new StringBuilder();
        for (byte b : digest.digest()) out.append(String.format(Locale.US, "%02x", b & 0xff));
        return out.toString();
    }

    private static String installedVersion(Context context) {
        try {
            PackageInfo info = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
            return info.versionName == null ? "0.0.0" : info.versionName;
        } catch (Exception e) { return "0.0.0"; }
    }

    private static int compareVersions(String remoteTag, String currentVersion) {
        String[] a = remoteTag.replaceFirst("^[vV]", "").split("[^0-9]+");
        String[] b = currentVersion.replaceFirst("^[vV]", "").split("[^0-9]+");
        int n = Math.max(a.length, b.length);
        for (int i = 0; i < n; i++) {
            long x = i < a.length && !a[i].isEmpty() ? parseLong(a[i]) : 0;
            long y = i < b.length && !b[i].isEmpty() ? parseLong(b[i]) : 0;
            if (x != y) return x > y ? 1 : -1;
        }
        return 0;
    }
    private static long parseLong(String value) {
        try { return Long.parseLong(value); } catch (Exception e) { return 0; }
    }
}
