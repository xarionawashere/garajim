package com.garajim.app;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;
import android.database.Cursor;
import org.json.JSONObject;
import java.io.InputStream;
import java.security.MessageDigest;

/** Safe, resumable APK update handling for the phone app. */
public final class GarajimUpdateManager {
    private static final String PREFS = "garajim_update_state";
    private static final String APK_MIME = "application/vnd.android.package-archive";

    private GarajimUpdateManager() { }

    public static String getInstalledVersion(Context context) {
        try {
            PackageInfo info = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
            return info.versionName == null ? "0.0.0" : info.versionName;
        } catch (Exception ignored) {
            return "0.0.0";
        }
    }

    public static boolean canInstallUnknownApps(Context context) {
        if (Build.VERSION.SDK_INT < 26) return true;
        try { return context.getPackageManager().canRequestPackageInstalls(); }
        catch (Exception ignored) { return false; }
    }

    public static String startUpdateDownload(Context context, String url, String fileName, String expectedSha256) {
        try {
            if (url == null || fileName == null || expectedSha256 == null)
                return statusJson("error", "Güncelleme bilgileri eksik.");
            String cleanHash = expectedSha256.trim().replaceFirst("(?i)^sha256:", "");
            if (!cleanHash.matches("(?i)^[0-9a-f]{64}$"))
                return statusJson("error", "SHA-256 özeti geçersiz; indirme başlatılmadı.");
            if (!fileName.matches("Garajim-Telefon-v[0-9]+\\.[0-9]+\\.[0-9]+\\.apk"))
                return statusJson("error", "Telefon APK dosya adı beklenen biçimde değil.");

            Uri source = Uri.parse(url);
            String version = fileName.substring("Garajim-Telefon-v".length(), fileName.length() - ".apk".length());
            String expectedPath = "/xarionawashere/garajim/releases/download/v" + version + "/" + fileName;
            if (!"https".equalsIgnoreCase(source.getScheme())
                    || !"github.com".equalsIgnoreCase(source.getHost())
                    || source.getPort() != -1 || source.getUserInfo() != null
                    || source.getQuery() != null || !expectedPath.equals(source.getPath())) {
                return statusJson("error", "Güvenilir GitHub Release indirme adresi doğrulanamadı.");
            }

            DownloadManager manager = (DownloadManager) context.getSystemService(Context.DOWNLOAD_SERVICE);
            if (manager == null) return statusJson("error", "Android indirme servisi kullanılamıyor.");
            SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            long oldId = prefs.getLong("download_id", -1L);
            if (oldId > 0L) {
                try { manager.remove(oldId); } catch (Exception ignored) { }
            }

            DownloadManager.Request request = new DownloadManager.Request(source);
            request.setTitle("Garajım " + version + " güncellemesi");
            request.setDescription("Garajım telefon güncellemesi indiriliyor.");
            request.setMimeType(APK_MIME);
            request.setAllowedOverMetered(true);
            request.setAllowedOverRoaming(false);
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setDestinationInExternalFilesDir(context, Environment.DIRECTORY_DOWNLOADS, fileName);
            long id = manager.enqueue(request);
            prefs.edit().putLong("download_id", id)
                    .putString("sha256", cleanHash.toLowerCase(java.util.Locale.US))
                    .putString("version", version).putString("file_name", fileName)
                    .putBoolean("verified", false).putBoolean("installer_prompted", false).apply();
            JSONObject response = new JSONObject();
            response.put("status", "started");
            response.put("version", version);
            return response.toString();
        } catch (Exception e) {
            return statusJson("error", "APK indirme işlemi başlatılamadı.");
        }
    }

    public static String getUpdateDownloadStatus(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        long id = prefs.getLong("download_id", -1L);
        if (id <= 0L) return statusJson("idle", "");
        DownloadManager manager = (DownloadManager) context.getSystemService(Context.DOWNLOAD_SERVICE);
        if (manager == null) return statusJson("error", "Android indirme servisi kullanılamıyor.");
        Cursor cursor = null;
        try {
            cursor = manager.query(new DownloadManager.Query().setFilterById(id));
            if (cursor == null || !cursor.moveToFirst()) {
                clearState(prefs);
                return statusJson("error", "İndirme kaydı bulunamadı. Lütfen tekrar deneyin.");
            }
            int code = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
            long downloaded = cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
            long total = cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
            if (code == DownloadManager.STATUS_FAILED) {
                int reason = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON));
                try { manager.remove(id); } catch (Exception ignored) { }
                clearState(prefs);
                return statusJson("error", "APK indirilemedi (Android kodu " + reason + "). İnternetini kontrol edip tekrar dene.");
            }

            JSONObject response = new JSONObject();
            response.put("version", prefs.getString("version", ""));
            response.put("downloaded", Math.max(0L, downloaded));
            response.put("total", Math.max(0L, total));
            response.put("installerPrompted", prefs.getBoolean("installer_prompted", false));
            if (code == DownloadManager.STATUS_SUCCESSFUL) {
                Uri fileUri = manager.getUriForDownloadedFile(id);
                if (fileUri == null) {
                    clearState(prefs);
                    response.put("status", "error");
                    response.put("message", "İndirilen APK dosyası açılamadı. Lütfen yeniden indir.");
                    return response.toString();
                }
                if (!prefs.getBoolean("verified", false)) {
                    String expected = prefs.getString("sha256", "");
                    String actual;
                    try { actual = calculateSha256(context, fileUri); }
                    catch (Exception e) { actual = ""; }
                    if (expected.isEmpty() || actual.isEmpty() || !expected.equalsIgnoreCase(actual)) {
                        try { manager.remove(id); } catch (Exception ignored) { }
                        clearState(prefs);
                        response.put("status", "error");
                        response.put("message", "APK SHA-256 doğrulamasından geçemedi. Güvenlik için kurulum engellendi.");
                        return response.toString();
                    }
                    prefs.edit().putBoolean("verified", true).apply();
                }
                response.put("status", "verified");
                response.put("message", "APK indirildi ve SHA-256 özeti doğrulandı.");
                return response.toString();
            }
            response.put("status", code == DownloadManager.STATUS_PENDING ? "pending" : "downloading");
            response.put("message", code == DownloadManager.STATUS_PAUSED ? "İndirme Android tarafından geçici olarak duraklatıldı." : "");
            return response.toString();
        } catch (Exception e) {
            return statusJson("error", "İndirme durumu doğrulanamadı.");
        } finally {
            if (cursor != null) try { cursor.close(); } catch (Exception ignored) { }
        }
    }

    public static String installDownloadedUpdate(Context context, Activity activity) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        long id = prefs.getLong("download_id", -1L);
        if (id <= 0L || !prefs.getBoolean("verified", false))
            return statusJson("error", "Kuruluma hazır, doğrulanmış bir APK bulunamadı.");

        if (Build.VERSION.SDK_INT >= 26 && !canInstallUnknownApps(context)) {
            try {
                Intent permission = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + context.getPackageName()));
                permission.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(permission);
                return statusJson("permission_required", "Android ayarlarından Garajım için uygulama yükleme iznini etkinleştir.");
            } catch (Exception e) {
                return statusJson("error", "Android uygulama yükleme izni ekranı açılamadı.");
            }
        }
        if (prefs.getBoolean("installer_prompted", false))
            return statusJson("awaiting_user", "Android kurulum ekranı daha önce açıldı.");

        try {
            DownloadManager manager = (DownloadManager) context.getSystemService(Context.DOWNLOAD_SERVICE);
            Uri fileUri = manager == null ? null : manager.getUriForDownloadedFile(id);
            if (fileUri == null) return statusJson("error", "İndirilen APK dosyasına erişilemiyor.");
            Intent installer = new Intent(Intent.ACTION_VIEW);
            installer.setDataAndType(fileUri, APK_MIME);
            installer.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(installer);
            prefs.edit().putBoolean("installer_prompted", true).apply();
            return statusJson("installer_opened", "Android kurulum ekranı açıldı.");
        } catch (Exception e) {
            return statusJson("error", "Android kurulum ekranı açılamadı. İndirilen APK korunuyor.");
        }
    }

    public static boolean resetInstallerPrompt(Context context) {
        try {
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("installer_prompted", false).apply();
            return true;
        } catch (Exception ignored) { return false; }
    }

    private static String statusJson(String status, String message) {
        JSONObject response = new JSONObject();
        try {
            response.put("status", status == null ? "error" : status);
            response.put("message", message == null ? "" : message);
            return response.toString();
        } catch (Exception ignored) {
            return "{\"status\":\"error\",\"message\":\"Güncelleme işlemi başarısız.\"}";
        }
    }

    private static void clearState(SharedPreferences prefs) {
        prefs.edit().remove("download_id").remove("sha256").remove("version")
                .remove("file_name").remove("verified").remove("installer_prompted").apply();
    }

    private static String calculateSha256(Context context, Uri uri) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream input = context.getContentResolver().openInputStream(uri)) {
            if (input == null) throw new java.io.IOException("APK stream unavailable");
            byte[] buffer = new byte[8192];
            int count;
            while ((count = input.read(buffer)) != -1) digest.update(buffer, 0, count);
        }
        byte[] bytes = digest.digest();
        StringBuilder hex = new StringBuilder(bytes.length * 2);
        for (byte value : bytes) hex.append(String.format(java.util.Locale.US, "%02x", value & 0xff));
        return hex.toString();
    }
}
