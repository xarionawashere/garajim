package com.garajim.wear;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;
import android.text.TextUtils;
import android.widget.Toast;

import androidx.core.content.FileProvider;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;

/** Wear OS güncelleme denetimi; APK, release SHA-256 listesi ve GitHub asset özetiyle doğrulanır. */
public final class WearUpdateManager {
    private static final String API = "https://api.github.com/repos/xarionawashere/garajim/releases/latest";
    private static final String RELEASE_PAGE = "https://github.com/xarionawashere/garajim/releases/latest";
    private static final String PREFS = "garajim_wear_updates";
    private static final String LAST_PROMPT = "last_prompt_tag";
    private static final String PENDING_APK = "pending_apk";
    private static final long CHECK_INTERVAL_MS = 12L * 60L * 60L * 1000L;
    private static final long ATTEMPT_INTERVAL_MS = 10L * 60L * 1000L;
    private static volatile boolean checking = false;
    private static volatile boolean testMenuShown = false;

    private WearUpdateManager() {}

    /** Debug derlemelerinde gerçek indirme yapmadan güncelleme penceresini sınamak için. */
    public static void showTestMenu(Activity activity) {
        if (!isUsable(activity) || testMenuShown) return;
        testMenuShown = true;
        new AlertDialog.Builder(activity)
                .setTitle("Garajım Saat · Güncelleme testi")
                .setMessage("Bu menü yalnızca test derlemesinde görünür. Test penceresi gerçek APK indirmez.")
                .setCancelable(true)
                .setNegativeButton("Kapat", (d, w) -> { })
                .setNeutralButton("Gerçek kontrol", (d, w) -> checkIfNeeded(activity))
                .setPositiveButton("Örnek güncelleme", (d, w) -> showTestUpdateDialog(activity))
                .show();
    }

    private static void showTestUpdateDialog(Activity activity) {
        if (!isUsable(activity)) return;
        new AlertDialog.Builder(activity)
                .setTitle("Garajım Saat için güncelleme hazır · TEST")
                .setMessage("Bu bir arayüz denemesidir.\n\nYüklü sürüm: " + installedVersion(activity)
                        + "\nÖrnek yeni sürüm: v99.0.0\n\nGerçek APK indirilmez ve kurulum başlatılmaz.")
                .setCancelable(true)
                .setNegativeButton("Daha sonra", (d, w) -> { })
                .setPositiveButton("Kapat", (d, w) -> { })
                .show();
    }

    public static void checkIfNeeded(Activity activity) {
        if (!isUsable(activity) || checking) return;
        SharedPreferences prefs = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        long now = System.currentTimeMillis();
        if (now - prefs.getLong("last_check_ms", 0L) < CHECK_INTERVAL_MS) return;
        if (now - prefs.getLong("last_attempt_ms", 0L) < ATTEMPT_INTERVAL_MS) return;

        synchronized (WearUpdateManager.class) {
            if (checking) return;
            checking = true;
            prefs.edit().putLong("last_attempt_ms", now).apply();
        }

        new Thread(() -> {
            JSONObject release = null;
            try {
                release = getJson(API);
            } catch (Exception ignored) {
                // Ağ hatasında uygulama kullanılmaya devam eder; sonraki kontrol tekrar dener.
            }
            final JSONObject result = release;
            activity.runOnUiThread(() -> {
                checking = false;
                if (!isUsable(activity) || result == null) return;
                prefs.edit().putLong("last_check_ms", System.currentTimeMillis()).apply();
                if (result.optBoolean("draft", true) || result.optBoolean("prerelease", true)) return;

                String tag = result.optString("tag_name", "");
                if (tag.isEmpty() || compareVersions(tag, installedVersion(activity)) <= 0) return;
                if (tag.equals(prefs.getString(LAST_PROMPT, ""))) return;

                JSONArray assets = result.optJSONArray("assets");
                String apkName = null, apkUrl = null, apkDigest = "", sumsUrl = null;
                if (assets != null) {
                    for (int i = 0; i < assets.length(); i++) {
                        JSONObject asset = assets.optJSONObject(i);
                        if (asset == null) continue;
                        String name = asset.optString("name", "");
                        String url = asset.optString("browser_download_url", "");
                        if (name.startsWith("Garajim-WearOS-") && name.endsWith(".apk") && !url.isEmpty()) {
                            apkName = name;
                            apkUrl = url;
                            apkDigest = asset.optString("digest", "");
                        } else if ("SHA256SUMS.txt".equals(name) && !url.isEmpty()) {
                            sumsUrl = url;
                        } else if (sumsUrl == null && name.endsWith("SHA256SUMS.txt") && !url.isEmpty()) {
                            sumsUrl = url;
                        }
                    }
                }
                if (apkName == null || apkUrl == null
                        || (sumsUrl == null && normalizeDigest(apkDigest).isEmpty())) return;
                showUpdateDialog(activity, tag, result.optString("body", ""), apkName, apkUrl, sumsUrl, apkDigest);
            });
        }, "garajim-wear-update-check").start();
    }

    /**
     * İzin ekranından dönüşte bekleyen kurulumu sürdürür.
     * true dönerse bu dönüşte yeni bir kontrol başlatılmamalıdır.
     */
    public static boolean resumePendingInstall(Activity activity) {
        if (!isUsable(activity)) return false;
        SharedPreferences prefs = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String path = prefs.getString(PENDING_APK, "");
        if (path.isEmpty()) return false;
        File file = new File(path);
        if (!file.isFile() || file.length() == 0) {
            prefs.edit().remove(PENDING_APK).apply();
            return false;
        }
        if (Build.VERSION.SDK_INT >= 26 && !activity.getPackageManager().canRequestPackageInstalls()) {
            return true;
        }
        prefs.edit().remove(PENDING_APK).apply();
        launchInstaller(activity, file);
        return true;
    }

    private static void showUpdateDialog(Activity activity, String tag, String notes,
                                         String apkName, String apkUrl, String sumsUrl, String apkDigest) {
        if (!isUsable(activity)) return;
        String summary = notes == null ? "" : notes.trim();
        if (summary.length() > 900) summary = summary.substring(0, 900) + "…";
        String message = "Yüklü sürüm: " + installedVersion(activity) + "\nYeni sürüm: " + tag
                + (summary.isEmpty() ? "" : "\n\nYenilikler:\n" + summary)
                + "\n\nSaat APK'sı indirilecek ve doğrulanacak. Kurulum, saatinin izin verdiği Android kurulum ekranında onaylanır.";
        new AlertDialog.Builder(activity)
                .setTitle("Garajım Saat için güncelleme hazır")
                .setMessage(message)
                .setCancelable(true)
                .setNegativeButton("Daha sonra", (d, w) ->
                        activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(LAST_PROMPT, tag).apply())
                .setPositiveButton("Güncelle", (d, w) -> downloadAndInstall(activity, tag, apkName, apkUrl, sumsUrl, apkDigest))
                .setOnCancelListener(d ->
                        activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(LAST_PROMPT, tag).apply())
                .show();
    }

    private static void downloadAndInstall(Activity activity, String tag, String apkName,
                                           String apkUrl, String sumsUrl, String apkDigest) {
        if (!isUsable(activity)) return;
        AlertDialog progress = new AlertDialog.Builder(activity)
                .setTitle("Garajım Saat güncelleniyor")
                .setMessage("Saat APK'sı indiriliyor ve SHA-256 ile doğrulanıyor…")
                .setCancelable(false)
                .create();
        progress.show();

        new Thread(() -> {
            File downloaded = null;
            String failure = null;
            try {
                String sums = "";
                if (!TextUtils.isEmpty(sumsUrl)) {
                    try { sums = getText(sumsUrl); } catch (Exception ignored) { }
                }
                String expected = expectedHash(sums, apkName);
                // GitHub Releases API tarafından hesaplanan digest, isimler checksum listesiyle
                // uyuşmadığında ikinci doğrulama kaynağıdır; hash doğrulaması hiçbir zaman atlanmaz.
                if (expected.isEmpty()) expected = normalizeDigest(apkDigest);
                if (expected.isEmpty()) throw new Exception("Release içinde bu saat APK'sı için geçerli SHA-256 özeti bulunamadı.");

                File directory = new File(activity.getFilesDir(), "updates");
                if (!directory.exists() && !directory.mkdirs()) throw new Exception("Güncelleme klasörü oluşturulamadı.");
                File temp = new File(directory, apkName + ".part");
                downloaded = new File(directory, apkName);
                if (temp.exists() && !temp.delete()) throw new Exception("Önceki geçici indirme temizlenemedi.");
                download(apkUrl, temp);
                String actual = sha256(temp);
                if (!expected.equalsIgnoreCase(actual)) {
                    temp.delete();
                    throw new Exception("Saat APK'sının SHA-256 doğrulaması başarısız. Dosya kurulmayacak.");
                }
                if (downloaded.exists() && !downloaded.delete()) throw new Exception("Eski APK dosyası temizlenemedi.");
                if (!temp.renameTo(downloaded)) throw new Exception("İndirilen APK son konumuna taşınamadı.");
            } catch (Exception e) {
                failure = e.getMessage() == null ? "Saat güncellemesi indirilemedi." : e.getMessage();
            }

            final File finalFile = downloaded;
            final String finalFailure = failure;
            activity.runOnUiThread(() -> {
                if (progress.isShowing()) progress.dismiss();
                if (!isUsable(activity)) return;
                if (finalFailure != null || finalFile == null || !finalFile.isFile()) {
                    new AlertDialog.Builder(activity)
                            .setTitle("Saat güncellemesi başarısız")
                            .setMessage(finalFailure == null ? "APK dosyası bulunamadı." : finalFailure)
                            .setPositiveButton("Tamam", null)
                            .show();
                    return;
                }

                SharedPreferences prefs = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
                prefs.edit().putString(PENDING_APK, finalFile.getAbsolutePath()).apply();
                if (Build.VERSION.SDK_INT >= 26 && !activity.getPackageManager().canRequestPackageInstalls()) {
                    new AlertDialog.Builder(activity)
                            .setTitle("Kurulum izni gerekli")
                            .setMessage("Saatin bu uygulamadan APK kurulmasına izin vermiyorsa kurulum doğrudan açılamayabilir. İzin ekranı mevcutsa açıp geri dön; desteklenmiyorsa Release sayfasından saat APK'sını manuel yüklemen gerekir.")
                            .setCancelable(false)
                            .setNegativeButton("Daha sonra", (d, w) -> {
                                prefs.edit().remove(PENDING_APK).putString(LAST_PROMPT, tag).apply();
                            })
                            .setPositiveButton("Ayarları aç", (d, w) -> {
                                try {
                                    Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                            Uri.parse("package:" + activity.getPackageName()));
                                    activity.startActivity(intent);
                                } catch (Exception e) {
                                    prefs.edit().remove(PENDING_APK).apply();
                                    showReleaseFallback(activity, "Bu saatte uygulama içinden APK kurulum izni açılamadı.");
                                }
                            })
                            .show();
                } else {
                    prefs.edit().remove(PENDING_APK).apply();
                    launchInstaller(activity, finalFile);
                }
            });
        }, "garajim-wear-update-download").start();
    }

    private static void launchInstaller(Activity activity, File apk) {
        try {
            Uri uri = FileProvider.getUriForFile(activity, activity.getPackageName() + ".fileprovider", apk);
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            activity.startActivity(intent);
        } catch (Exception e) {
            showReleaseFallback(activity, "Saatinin Android kurulum ekranı bu yükleme yöntemini desteklemiyor olabilir.");
        }
    }

    private static void showReleaseFallback(Activity activity, String reason) {
        if (!isUsable(activity)) return;
        new AlertDialog.Builder(activity)
                .setTitle("Saat kurulumu açılamadı")
                .setMessage(reason + "\n\nSaat APK'sını GitHub Release sayfasından indirip desteklenen bir yöntemle saate yükleyebilirsin.")
                .setPositiveButton("Release sayfasını aç", (d, w) -> {
                    try {
                        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(RELEASE_PAGE));
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        activity.startActivity(intent);
                    } catch (Exception ignored) {
                        Toast.makeText(activity, "Release sayfası bu saatte açılamadı. Telefonundan GitHub Release sayfasını aç.", Toast.LENGTH_LONG).show();
                    }
                })
                .setNegativeButton("Kapat", null)
                .show();
    }

    private static boolean isUsable(Activity activity) {
        return activity != null && !activity.isFinishing() && !activity.isDestroyed();
    }

    private static JSONObject getJson(String address) throws Exception {
        return new JSONObject(getText(address));
    }

    private static String getText(String address) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        connection.setConnectTimeout(12000);
        connection.setReadTimeout(20000);
        connection.setInstanceFollowRedirects(true);
        connection.setRequestProperty("User-Agent", "Garajim-WearOS-Updater");
        if (address.contains("api.github.com")) {
            connection.setRequestProperty("Accept", "application/vnd.github+json");
        }
        try {
            int status = connection.getResponseCode();
            if (status < 200 || status >= 300) throw new Exception("GitHub isteği başarısız oldu (HTTP " + status + ").");
            try (InputStream input = new BufferedInputStream(connection.getInputStream());
                 BufferedReader reader = new BufferedReader(new InputStreamReader(input, "UTF-8"))) {
                StringBuilder body = new StringBuilder();
                String line;
                while ((line = reader.readLine()) != null) body.append(line).append('\n');
                return body.toString();
            }
        } finally {
            connection.disconnect();
        }
    }

    private static void download(String address, File target) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        connection.setConnectTimeout(15000);
        connection.setReadTimeout(30000);
        connection.setInstanceFollowRedirects(true);
        connection.setRequestProperty("User-Agent", "Garajim-WearOS-Updater");
        try {
            int status = connection.getResponseCode();
            if (status < 200 || status >= 300) throw new Exception("APK indirilemedi (HTTP " + status + ").");
            try (InputStream input = new BufferedInputStream(connection.getInputStream());
                 FileOutputStream output = new FileOutputStream(target)) {
                byte[] buffer = new byte[8192];
                int count;
                long total = 0L;
                while ((count = input.read(buffer)) != -1) {
                    total += count;
                    if (total > 150L * 1024L * 1024L) throw new Exception("APK beklenenden büyük; indirme durduruldu.");
                    output.write(buffer, 0, count);
                }
                if (total < 1024L) throw new Exception("İndirilen APK dosyası eksik veya geçersiz.");
            }
        } catch (Exception e) {
            target.delete();
            throw e;
        } finally {
            connection.disconnect();
        }
    }

    private static String expectedHash(String sums, String fileName) {
        if (sums == null || fileName == null) return "";
        for (String line : sums.split("\\r?\\n")) {
            String trimmed = line.trim();
            if (!trimmed.endsWith(fileName)) continue;
            String[] parts = trimmed.split("\\s+");
            if (parts.length >= 2 && parts[0].matches("(?i)[0-9a-f]{64}")) return parts[0].toLowerCase(Locale.US);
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
        try (InputStream input = new FileInputStream(file)) {
            byte[] buffer = new byte[8192];
            int count;
            while ((count = input.read(buffer)) != -1) digest.update(buffer, 0, count);
        }
        StringBuilder result = new StringBuilder();
        for (byte value : digest.digest()) result.append(String.format(Locale.US, "%02x", value & 0xff));
        return result.toString();
    }

    private static String installedVersion(Context context) {
        try {
            PackageInfo info = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
            return info.versionName == null ? "0.0.0" : info.versionName;
        } catch (Exception e) {
            return "0.0.0";
        }
    }

    private static int compareVersions(String remoteTag, String currentVersion) {
        String[] remote = remoteTag.replaceFirst("^[vV]", "").split("[^0-9]+");
        String[] current = currentVersion.replaceFirst("^[vV]", "").split("[^0-9]+");
        int count = Math.max(remote.length, current.length);
        for (int i = 0; i < count; i++) {
            long a = i < remote.length && !remote[i].isEmpty() ? parseLong(remote[i]) : 0L;
            long b = i < current.length && !current[i].isEmpty() ? parseLong(current[i]) : 0L;
            if (a != b) return a > b ? 1 : -1;
        }
        return 0;
    }

    private static long parseLong(String value) {
        try { return Long.parseLong(value); } catch (Exception e) { return 0L; }
    }
}
