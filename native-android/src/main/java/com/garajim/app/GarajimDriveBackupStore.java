package com.garajim.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.system.ErrnoException;
import android.system.Os;

import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.TimeUnit;

/**
 * A small, native-only Google Drive v3 client for Garajım.
 *
 * The OAuth access token stays in memory and is never written to localStorage,
 * SharedPreferences, a log, or a backup file. Only the file IDs, version token,
 * scheduling preferences and a staged local snapshot are persisted.
 */
final class GarajimDriveBackupStore {
    static final String DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
    static final String FOLDER_NAME = "Garajım Yedekleri";
    static final String CANONICAL_NAME = "Garajim-Senkron.json";
    static final String WORK_NAME = "garajim-drive-auto-backup";
    private static final String PREFS = "garajim_drive_backup";
    private static final String KEY_ENABLED = "enabled";
    private static final String KEY_INTERVAL_DAYS = "interval_days";
    private static final String KEY_FOLDER_ID = "folder_id";
    private static final String KEY_FILE_ID = "sync_file_id";
    private static final String KEY_EXPECTED_VERSION = "expected_version";
    private static final String KEY_LAST_DIGEST = "last_digest";
    private static final String KEY_LAST_SYNC = "last_sync_ms";
    private static final String KEY_LAST_SNAPSHOT = "last_snapshot_ms";
    private static final String KEY_AUTH_REQUIRED = "auth_required";
    private static final String KEY_CONFLICT = "conflict_pending";
    private static final String KEY_STAGE_INVALID = "stage_invalid";
    private static final String KEY_STAGE_INVALID_REASON = "stage_invalid_reason";
    private static final String SNAPSHOT_FILE = "garajim-drive-latest.json";
    private static final long DAY_MS = 24L * 60L * 60L * 1000L;
    private static final int CONNECT_TIMEOUT_MS = 15_000;
    private static final int READ_TIMEOUT_MS = 30_000;

    private GarajimDriveBackupStore() { }

    static final class DriveApiException extends IOException {
        final int statusCode;
        final String responseBody;
        DriveApiException(int statusCode, String message, String responseBody) {
            super(message);
            this.statusCode = statusCode;
            this.responseBody = responseBody == null ? "" : responseBody;
        }
    }

    private static final class HttpResult {
        final int statusCode;
        final String body;
        final String etag;
        HttpResult(int statusCode, String body, String etag) {
            this.statusCode = statusCode;
            this.body = body == null ? "" : body;
            this.etag = etag;
        }
    }

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static JSONObject status(Context context) {
        SharedPreferences p = prefs(context);
        JSONObject out = new JSONObject();
        try {
            out.put("ok", true);
            out.put("enabled", p.getBoolean(KEY_ENABLED, false));
            out.put("intervalDays", p.getInt(KEY_INTERVAL_DAYS, 7));
            out.put("folderId", p.getString(KEY_FOLDER_ID, ""));
            out.put("fileId", p.getString(KEY_FILE_ID, ""));
            out.put("lastSyncAt", p.getLong(KEY_LAST_SYNC, 0L));
            out.put("lastSnapshotAt", p.getLong(KEY_LAST_SNAPSHOT, 0L));
            out.put("authRequired", p.getBoolean(KEY_AUTH_REQUIRED, false));
            out.put("conflictPending", p.getBoolean(KEY_CONFLICT, false));
            out.put("stageInvalid", p.getBoolean(KEY_STAGE_INVALID, false));
            out.put("stageInvalidReason", p.getString(KEY_STAGE_INVALID_REASON, ""));
        } catch (Exception ignored) { }
        return out;
    }

    static void markAuthRequired(Context context, boolean required) {
        prefs(context).edit().putBoolean(KEY_AUTH_REQUIRED, required).apply();
    }

    static void markConflict(Context context, boolean conflict) {
        prefs(context).edit().putBoolean(KEY_CONFLICT, conflict).apply();
    }

    static JSONObject configure(Context context, JSONObject payload) {
        Context app = context.getApplicationContext();
        boolean enabled = payload.optBoolean("enabled", false);
        int days = payload.optInt("intervalDays", 7);
        if (days != 1 && days != 3 && days != 7 && days != 14 && days != 30) days = 7;
        prefs(app).edit()
            .putBoolean(KEY_ENABLED, enabled)
            .putInt(KEY_INTERVAL_DAYS, days)
            .putBoolean(KEY_AUTH_REQUIRED, false)
            .apply();

        try {
            WorkManager manager = WorkManager.getInstance(app);
            if (!enabled) {
                manager.cancelUniqueWork(WORK_NAME);
            } else {
                Constraints constraints = new Constraints.Builder()
                    .setRequiredNetworkType(NetworkType.CONNECTED)
                    .build();
                PeriodicWorkRequest request = new PeriodicWorkRequest.Builder(
                    GarajimDriveAutoBackupWorker.class, days, TimeUnit.DAYS)
                    .setConstraints(constraints)
                    .build();
                manager.enqueueUniquePeriodicWork(WORK_NAME, ExistingPeriodicWorkPolicy.UPDATE, request);
            }
            JSONObject result = status(app);
            result.put("scheduled", enabled);
            result.put("message", enabled
                ? "Drive otomatik yedeklemesi etkin. Android çalışma zamanına göre zamanı geciktirebilir."
                : "Drive arka plan yedeklemesi durduruldu.");
            return result;
        } catch (Exception error) {
            JSONObject result = new JSONObject();
            try {
                result.put("ok", false);
                result.put("code", "SCHEDULER_ERROR");
                result.put("message", "Drive zamanlayıcısı kurulamadı: " + safeMessage(error));
            } catch (Exception ignored) { }
            return result;
        }
    }

    static JSONObject invalidateStage(Context context) {
        prefs(context.getApplicationContext()).edit()
            .putBoolean(KEY_STAGE_INVALID, true)
            .putString(KEY_STAGE_INVALID_REASON, "Son tam yedek hazırlanıyor; eski kuyruk geçici olarak gönderilmeyecek.")
            .apply();
        // Wait for any already-running scheduled/API operation to leave the critical section.
        // Since the invalid flag is set first, any worker entering afterward will skip upload.
        synchronized (GarajimDriveBackupStore.class) { }
        JSONObject out = new JSONObject();
        try {
            out.put("ok", true);
            out.put("stageInvalid", true);
        } catch (Exception ignored) { }
        return out;
    }

    static synchronized JSONObject stage(Context context, JSONObject payload) {
        Context app = context.getApplicationContext();
        SharedPreferences p = prefs(app);
        // Fail closed: if parsing or disk writing fails, a previous snapshot must not be
        // mistaken for the newest local state by the scheduled worker.
        p.edit().putBoolean(KEY_STAGE_INVALID, true)
            .putString(KEY_STAGE_INVALID_REASON, "Yeni tam yedek güvenli şekilde hazırlanamadı.")
            .apply();
        String json = payload.optString("data", "");
        try {
            validateBackup(json);
            writeSnapshot(app, json);
            p.edit().putBoolean(KEY_STAGE_INVALID, false).remove(KEY_STAGE_INVALID_REASON).apply();
            JSONObject out = new JSONObject();
            out.put("ok", true);
            out.put("staged", true);
            out.put("bytes", utf8Length(json));
            return out;
        } catch (Exception error) {
            p.edit().putBoolean(KEY_STAGE_INVALID, true)
                .putString(KEY_STAGE_INVALID_REASON, safeMessage(error)).apply();
            return errorResult("STAGE_FAILED", "Yerel Drive kuyruğu güncellenemedi: " + safeMessage(error));
        }
    }

    /** Entry point for foreground commands after Google authorization has succeeded. */
    static synchronized JSONObject execute(Context context, String token, String command, JSONObject payload) throws Exception {
        Context app = context.getApplicationContext();
        if ("list".equals(command)) return listBackups(app, token);
        if ("download".equals(command)) return downloadBackup(app, token, payload.optString("fileId", ""));
        if ("sync".equals(command)) {
            String json = payload.optBoolean("useStagedSnapshot", false) ? readSnapshot(app) : payload.optString("data", "");
            if (json == null || json.trim().isEmpty()) return errorResult("NO_LOCAL_SNAPSHOT", "Gönderilecek yerel tam yedek bulunamadı.");
            if (prefs(app).getBoolean(KEY_STAGE_INVALID, false)) {
                return errorResult("STAGE_INVALID", "En yeni yerel tam yedek hazırlanamadı; eski bir kopya Drive'a gönderilmedi.");
            }
            validateBackup(json);
            if (!payload.optBoolean("useStagedSnapshot", false)) {
                writeSnapshot(app, json);
                prefs(app).edit().putBoolean(KEY_STAGE_INVALID, false).remove(KEY_STAGE_INVALID_REASON).apply();
            }
            return syncCanonical(app, token, json, payload.optBoolean("force", false));
        }
        if ("snapshot".equals(command)) {
            String json;
            if (payload.optBoolean("preserveOnly", false)) {
                // Preserve remote bytes as a dated Drive snapshot without touching the
                // current local queue or its stage-validity state.
                json = payload.optString("data", "");
                validateBackup(json);
            } else if (payload.optBoolean("useStagedSnapshot", false)) {
                if (prefs(app).getBoolean(KEY_STAGE_INVALID, false)) {
                    return errorResult("STAGE_INVALID", "En yeni yerel tam yedek hazırlanamadı; tarihli kopya oluşturulmadı.");
                }
                json = readSnapshot(app);
            } else {
                json = payload.optString("data", "");
                prefs(app).edit().putBoolean(KEY_STAGE_INVALID, true)
                    .putString(KEY_STAGE_INVALID_REASON, "Tam yedek hazırlanıyor; eski kuyruk geçici olarak gönderilmeyecek.").apply();
                validateBackup(json);
                writeSnapshot(app, json);
                prefs(app).edit().putBoolean(KEY_STAGE_INVALID, false).remove(KEY_STAGE_INVALID_REASON).apply();
            }
            if (json == null || json.trim().isEmpty()) return errorResult("NO_LOCAL_SNAPSHOT", "Tarihli yedek için yerel paket bulunamadı.");
            String kind = payload.optString("kind", "manual");
            JSONObject saved = createSnapshot(app, token, json, !"auto".equals(kind));
            if ("auto".equals(kind) && saved.optBoolean("ok")) {
                prefs(app).edit().putLong(KEY_LAST_SNAPSHOT, System.currentTimeMillis()).apply();
            }
            return saved;
        }
        if ("scheduled".equals(command)) {
            return runScheduledBackup(app, token);
        }
        return errorResult("UNKNOWN_COMMAND", "Bilinmeyen Google Drive işlemi.");
    }

    static synchronized JSONObject runScheduledBackup(Context context, String token) throws Exception {
        Context app = context.getApplicationContext();
        SharedPreferences p = prefs(app);
        if (!p.getBoolean(KEY_ENABLED, false)) return errorResult("DISABLED", "Drive eşitlemesi kapalı.");
        if (p.getBoolean(KEY_CONFLICT, false)) {
            return errorResult("CONFLICT", "Drive senkron dosyasında kaynak çakışması var; arka plan görevi üzerine yazmadı.");
        }
        if (p.getBoolean(KEY_STAGE_INVALID, false)) {
            return errorResult("STAGE_INVALID", p.getString(KEY_STAGE_INVALID_REASON,
                "En yeni yerel tam yedek doğrulanamadı; eski kuyruk Drive'a gönderilmedi."));
        }
        String json = readSnapshot(app);
        if (json == null || json.trim().isEmpty()) {
            return errorResult("NO_LOCAL_SNAPSHOT", "Henüz Google Drive'a gönderilecek yerel kopya yok.");
        }
        validateBackup(json);

        JSONObject sync = syncCanonical(app, token, json, false);
        if (!sync.optBoolean("ok", false)) {
            if ("CONFLICT".equals(sync.optString("code"))) markConflict(app, true);
            return sync;
        }
        // The queue may have been invalidated while a network operation was in flight.
        // Never take a dated backup from a snapshot that was superseded during that run.
        if (p.getBoolean(KEY_STAGE_INVALID, false)) {
            return errorResult("STAGE_INVALID", p.getString(KEY_STAGE_INVALID_REASON,
                "Yerel tam yedek değişti; eski kuyruktan tarihli yedek oluşturulmadı."));
        }

        int days = p.getInt(KEY_INTERVAL_DAYS, 7);
        long last = p.getLong(KEY_LAST_SNAPSHOT, 0L);
        long now = System.currentTimeMillis();
        if (last > 0 && now - last < days * DAY_MS) {
            JSONObject skipped = new JSONObject();
            skipped.put("ok", true);
            skipped.put("snapshotSkipped", true);
            skipped.put("nextDueAt", last + days * DAY_MS);
            return skipped;
        }

        JSONObject saved = createSnapshot(app, token, json, false);
        if (saved.optBoolean("ok", false)) {
            p.edit().putLong(KEY_LAST_SNAPSHOT, now).apply();
            saved.put("scheduled", true);
        }
        return saved;
    }

    private static synchronized JSONObject syncCanonical(Context context, String token, String json, boolean force) throws Exception {
        Context app = context.getApplicationContext();
        validateBackup(json);
        SharedPreferences p = prefs(app);
        if (p.getBoolean(KEY_STAGE_INVALID, false)) {
            return errorResult("STAGE_INVALID", p.getString(KEY_STAGE_INVALID_REASON,
                "En yeni yerel tam yedek geçersiz; eski kuyruk Drive'a gönderilmedi."));
        }
        JSONObject folder = ensureFolder(app, token);
        String folderId = folder.getString("id");
        JSONObject metadata = findCanonicalMetadata(app, token, folderId);
        String expected = p.getString(KEY_EXPECTED_VERSION, "");
        String incomingDigest = sha256(json);
        String fileId = p.getString(KEY_FILE_ID, "");

        if (metadata != null) {
            fileId = metadata.getString("id");
            String currentVersion = versionToken(metadata.optString("_etag", ""), metadata.optString("modifiedTime", ""));
            p.edit().putString(KEY_FILE_ID, fileId).putString(KEY_FOLDER_ID, folderId).apply();

            if (!force) {
                if (expected.isEmpty() || currentVersion.isEmpty() || !expected.equals(currentVersion)) {
                    markConflict(app, true);
                    JSONObject conflict = new JSONObject();
                    conflict.put("ok", false);
                    conflict.put("code", "CONFLICT");
                    conflict.put("fileId", fileId);
                    conflict.put("name", CANONICAL_NAME);
                    conflict.put("currentVersion", currentVersion);
                    conflict.put("modifiedTime", metadata.optString("modifiedTime", ""));
                    conflict.put("message", expected.isEmpty()
                        ? "Drive'da mevcut bir senkron dosyası var. Kaynağı seçmeden üzerine yazılmadı."
                        : "Drive'daki senkron dosyası cihazdan bağımsız değişmiş. Veri kaybını önlemek için üzerine yazılmadı.");
                    return conflict;
                }
                if (incomingDigest.equals(p.getString(KEY_LAST_DIGEST, ""))) {
                    markConflict(app, false);
                    p.edit().putLong(KEY_LAST_SYNC, System.currentTimeMillis()).apply();
                    JSONObject unchanged = new JSONObject();
                    unchanged.put("ok", true);
                    unchanged.put("unchanged", true);
                    unchanged.put("fileId", fileId);
                    unchanged.put("name", CANONICAL_NAME);
                    unchanged.put("etag", currentVersion);
                    unchanged.put("modifiedTime", metadata.optString("modifiedTime", ""));
                    unchanged.put("webViewLink", metadata.optString("webViewLink", ""));
                    unchanged.put("message", "Drive dosyası zaten güncel.");
                    return unchanged;
                }
            }
            try {
                if (p.getBoolean(KEY_STAGE_INVALID, false)) {
                    return errorResult("STAGE_INVALID", p.getString(KEY_STAGE_INVALID_REASON,
                        "Yerel tam yedek değişti; Drive güncellemesi güvenlik için durduruldu."));
                }
                HttpResult updated = updateMedia(token, fileId, json,
                    (!force && currentVersion.startsWith("\"")) ? currentVersion : null);
                JSONObject after = metadataForId(app, token, fileId);
                String newVersion = after == null ? versionToken(updated.etag, "") :
                    versionToken(after.optString("_etag", ""), after.optString("modifiedTime", ""));
                p.edit()
                    .putString(KEY_FILE_ID, fileId)
                    .putString(KEY_FOLDER_ID, folderId)
                    .putString(KEY_EXPECTED_VERSION, newVersion)
                    .putString(KEY_LAST_DIGEST, incomingDigest)
                    .putLong(KEY_LAST_SYNC, System.currentTimeMillis())
                    .putBoolean(KEY_AUTH_REQUIRED, false)
                    .putBoolean(KEY_CONFLICT, false)
                    .apply();
                JSONObject out = after == null ? new JSONObject() : after;
                out.put("ok", true);
                out.put("fileId", fileId);
                out.put("name", CANONICAL_NAME);
                out.put("etag", newVersion);
                out.put("message", "Google Drive senkron dosyası güncellendi.");
                return out;
            } catch (DriveApiException error) {
                if (error.statusCode == 412) {
                    markConflict(app, true);
                    JSONObject conflict = new JSONObject();
                    conflict.put("ok", false);
                    conflict.put("code", "CONFLICT");
                    conflict.put("message", "Drive dosyası eşitleme sırasında başka bir yerde değişti. Üzerine yazılmadı.");
                    return conflict;
                }
                throw error;
            }
        }

        // No canonical file exists yet, so creating one is safe. If a file did exist
        // but local metadata was lost, findCanonicalMetadata returns it and the conflict
        // path above prevents an accidental overwrite.
        if (p.getBoolean(KEY_STAGE_INVALID, false)) {
            return errorResult("STAGE_INVALID", p.getString(KEY_STAGE_INVALID_REASON,
                "Yerel tam yedek değişti; Drive dosyası oluşturulmadı."));
        }
        JSONObject created = createMediaFile(token, folderId, CANONICAL_NAME, json);
        fileId = created.getString("id");
        JSONObject after = metadataForId(app, token, fileId);
        String newVersion = after == null ? created.optString("_etag", "") :
            versionToken(after.optString("_etag", ""), after.optString("modifiedTime", ""));
        p.edit()
            .putString(KEY_FOLDER_ID, folderId)
            .putString(KEY_FILE_ID, fileId)
            .putString(KEY_EXPECTED_VERSION, newVersion)
            .putString(KEY_LAST_DIGEST, incomingDigest)
            .putLong(KEY_LAST_SYNC, System.currentTimeMillis())
            .putBoolean(KEY_AUTH_REQUIRED, false)
            .putBoolean(KEY_CONFLICT, false)
            .apply();
        JSONObject out = after == null ? created : after;
        out.put("ok", true);
        out.put("fileId", fileId);
        out.put("name", CANONICAL_NAME);
        out.put("etag", newVersion);
        out.put("message", "Ana senkron dosyası Google Drive'da oluşturuldu.");
        return out;
    }

    private static JSONObject listBackups(Context context, String token) throws Exception {
        Context app = context.getApplicationContext();
        JSONObject folder = findFolder(app, token);
        JSONArray files = new JSONArray();
        if (folder != null) {
            String folderId = folder.getString("id");
            prefs(app).edit().putString(KEY_FOLDER_ID, folderId).apply();
            JSONObject response = listFiles(token, "'" + folderId.replace("'", "\\'") + "' in parents and trashed = false");
            JSONArray listed = response.optJSONArray("files");
            if (listed != null) {
                List<JSONObject> sorted = new ArrayList<>();
                for (int i = 0; i < listed.length(); i++) {
                    JSONObject item = listed.optJSONObject(i);
                    if (item != null) sorted.add(item);
                }
                Collections.sort(sorted, new Comparator<JSONObject>() {
                    @Override public int compare(JSONObject a, JSONObject b) {
                        return b.optString("modifiedTime", "").compareTo(a.optString("modifiedTime", ""));
                    }
                });
                for (JSONObject item : sorted) {
                    if (!item.optString("name", "").endsWith(".json")) continue;
                    files.put(item);
                    if (CANONICAL_NAME.equals(item.optString("name"))) {
                        prefs(app).edit().putString(KEY_FILE_ID, item.optString("id", "")).apply();
                    }
                }
            }
        }
        JSONObject out = new JSONObject();
        out.put("ok", true);
        out.put("folder", folder == null ? JSONObject.NULL : folder);
        out.put("files", files);
        out.put("folderName", FOLDER_NAME);
        out.put("canonicalName", CANONICAL_NAME);
        return out;
    }

    private static JSONObject downloadBackup(Context context, String token, String fileId) throws Exception {
        if (fileId == null || fileId.trim().isEmpty()) return errorResult("MISSING_FILE_ID", "Drive dosya kimliği eksik.");
        Context app = context.getApplicationContext();
        JSONObject metadata = metadataForId(app, token, fileId);
        if (metadata == null) return errorResult("FILE_NOT_FOUND", "Drive dosyası bulunamadı veya erişilemiyor.");
        HttpResult content = request("GET", "https://www.googleapis.com/drive/v3/files/" + urlPath(fileId) + "?alt=media",
            token, null, null, null);
        validateBackup(content.body);
        String name = metadata.optString("name", "");
        if (CANONICAL_NAME.equals(name)) {
            SharedPreferences p = prefs(app);
            String version = versionToken(metadata.optString("_etag", ""), metadata.optString("modifiedTime", ""));
            p.edit()
                .putString(KEY_FILE_ID, fileId)
                .putString(KEY_FOLDER_ID, firstParent(metadata.optJSONArray("parents"), p.getString(KEY_FOLDER_ID, "")))
                .putString(KEY_EXPECTED_VERSION, version)
                .putString(KEY_LAST_DIGEST, sha256(content.body))
                .putBoolean(KEY_CONFLICT, false)
                .putBoolean(KEY_AUTH_REQUIRED, false)
                .apply();
        }
        JSONObject out = new JSONObject();
        out.put("ok", true);
        out.put("data", content.body);
        out.put("file", metadata);
        out.put("etag", metadata.optString("_etag", ""));
        out.put("message", "Drive yedeği indirildi ve biçimi doğrulandı.");
        return out;
    }

    private static JSONObject createSnapshot(Context context, String token, String json, boolean manual) throws Exception {
        Context app = context.getApplicationContext();
        JSONObject folder = ensureFolder(app, token);
        String folderId = folder.getString("id");
        String prefix = manual ? "Garajim-Manuel-Yedek-" : "Garajim-Otomatik-Yedek-";
        String stamp = manual
            ? new SimpleDateFormat("yyyy-MM-dd-HH-mm-ss", Locale.US).format(new Date())
            : new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
        String name = prefix + stamp + ".json";
        JSONObject existing = findFileByName(app, token, folderId, name);
        JSONObject saved;
        if (existing != null) {
            HttpResult updated = updateMedia(token, existing.getString("id"), json, null);
            JSONObject after = metadataForId(app, token, existing.getString("id"));
            saved = after == null ? existing : after;
            if (!updated.body.isEmpty()) saved.put("_updateResponse", updated.body);
        } else {
            saved = createMediaFile(token, folderId, name, json);
        }
        trimSnapshots(app, token, folderId, manual ? "Garajim-Manuel-Yedek-" : "Garajim-Otomatik-Yedek-", manual ? 10 : 20);
        JSONObject out = new JSONObject(saved.toString());
        out.put("ok", true);
        out.put("manual", manual);
        out.put("message", manual ? "Drive'a manuel tam yedek kaydedildi." : "Zamanlanmış Drive yedeği kaydedildi.");
        return out;
    }

    private static JSONObject ensureFolder(Context context, String token) throws Exception {
        JSONObject found = findFolder(context, token);
        if (found != null) {
            prefs(context).edit().putString(KEY_FOLDER_ID, found.optString("id", "")).apply();
            return found;
        }
        JSONObject metadata = new JSONObject();
        metadata.put("name", FOLDER_NAME);
        metadata.put("mimeType", "application/vnd.google-apps.folder");
        HttpResult response = request("POST", "https://www.googleapis.com/drive/v3/files?fields=id,name,mimeType,modifiedTime,webViewLink",
            token, "application/json; charset=UTF-8", metadata.toString().getBytes(StandardCharsets.UTF_8), null);
        JSONObject folder = new JSONObject(response.body);
        if (response.etag != null) folder.put("_etag", response.etag);
        prefs(context).edit().putString(KEY_FOLDER_ID, folder.optString("id", "")).apply();
        return folder;
    }

    private static JSONObject findFolder(Context context, String token) throws Exception {
        String stored = prefs(context).getString(KEY_FOLDER_ID, "");
        if (!stored.isEmpty()) {
            try {
                JSONObject meta = metadataForId(context, token, stored);
                if (meta != null && "application/vnd.google-apps.folder".equals(meta.optString("mimeType"))) return meta;
            } catch (DriveApiException ignored) { }
            prefs(context).edit().remove(KEY_FOLDER_ID).apply();
        }
        JSONObject response = listFiles(token, "name = '" + FOLDER_NAME.replace("'", "\\'") +
            "' and mimeType = 'application/vnd.google-apps.folder' and trashed = false");
        JSONArray files = response.optJSONArray("files");
        if (files == null) return null;
        for (int i = 0; i < files.length(); i++) {
            JSONObject item = files.optJSONObject(i);
            if (item != null && FOLDER_NAME.equals(item.optString("name"))) {
                prefs(context).edit().putString(KEY_FOLDER_ID, item.optString("id", "")).apply();
                return item;
            }
        }
        return null;
    }

    private static JSONObject findCanonicalMetadata(Context context, String token, String folderId) throws Exception {
        SharedPreferences p = prefs(context);
        String id = p.getString(KEY_FILE_ID, "");
        if (!id.isEmpty()) {
            try {
                JSONObject meta = metadataForId(context, token, id);
                if (meta != null && CANONICAL_NAME.equals(meta.optString("name"))) return meta;
            } catch (DriveApiException ignored) { }
            p.edit().remove(KEY_FILE_ID).remove(KEY_EXPECTED_VERSION).remove(KEY_LAST_DIGEST).apply();
        }
        JSONObject response = listFiles(token, "'" + folderId.replace("'", "\\'") + "' in parents and name = '" +
            CANONICAL_NAME + "' and trashed = false");
        JSONArray files = response.optJSONArray("files");
        if (files == null) return null;
        for (int i = 0; i < files.length(); i++) {
            JSONObject item = files.optJSONObject(i);
            if (item != null && CANONICAL_NAME.equals(item.optString("name"))) {
                // Do not set the expected version here: without a prior download or explicit
                // upload choice this file is treated as an unresolved source-selection conflict.
                return metadataForId(context, token, item.optString("id", ""));
            }
        }
        return null;
    }

    private static JSONObject findFileByName(Context context, String token, String folderId, String name) throws Exception {
        JSONObject response = listFiles(token, "'" + folderId.replace("'", "\\'") + "' in parents and name = '" +
            name.replace("'", "\\'") + "' and trashed = false");
        JSONArray files = response.optJSONArray("files");
        if (files == null) return null;
        for (int i = 0; i < files.length(); i++) {
            JSONObject item = files.optJSONObject(i);
            if (item != null && name.equals(item.optString("name"))) return item;
        }
        return null;
    }

    private static JSONObject listFiles(String token, String query) throws Exception {
        String url = "https://www.googleapis.com/drive/v3/files?q=" + urlQuery(query) +
            "&spaces=drive&pageSize=100&orderBy=modifiedTime%20desc&fields=" +
            urlQuery("files(id,name,mimeType,modifiedTime,webViewLink,size,parents)");
        HttpResult response = request("GET", url, token, null, null, null);
        return new JSONObject(response.body);
    }

    private static JSONObject metadataForId(Context context, String token, String fileId) throws Exception {
        if (fileId == null || fileId.trim().isEmpty()) return null;
        HttpResult response;
        try {
            response = request("GET", "https://www.googleapis.com/drive/v3/files/" + urlPath(fileId) +
                "?fields=" + urlQuery("id,name,mimeType,modifiedTime,webViewLink,size,parents,trashed"),
                token, null, null, null);
        } catch (DriveApiException error) {
            if (error.statusCode == 404) return null;
            throw error;
        }
        JSONObject out = new JSONObject(response.body);
        if (response.etag != null) out.put("_etag", response.etag);
        return out;
    }

    private static JSONObject createMediaFile(String token, String folderId, String name, String json) throws Exception {
        String boundary = "garajim_" + Long.toHexString(System.nanoTime());
        JSONObject metadata = new JSONObject();
        metadata.put("name", name);
        metadata.put("mimeType", "application/json");
        JSONArray parents = new JSONArray();
        parents.put(folderId);
        metadata.put("parents", parents);

        ByteArrayOutputStream body = new ByteArrayOutputStream();
        writeUtf8(body, "--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n");
        writeUtf8(body, metadata.toString());
        writeUtf8(body, "\r\n--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n");
        writeUtf8(body, json);
        writeUtf8(body, "\r\n--" + boundary + "--\r\n");

        HttpResult response = request("POST",
            "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=" +
                urlQuery("id,name,mimeType,modifiedTime,webViewLink,size,parents"),
            token, "multipart/related; boundary=" + boundary, body.toByteArray(), null);
        JSONObject file = new JSONObject(response.body);
        if (response.etag != null) file.put("_etag", response.etag);
        return file;
    }

    private static HttpResult updateMedia(String token, String fileId, String json, String ifMatch) throws Exception {
        return request("PATCH", "https://www.googleapis.com/upload/drive/v3/files/" + urlPath(fileId) +
            "?uploadType=media&fields=" + urlQuery("id,name,mimeType,modifiedTime,webViewLink,size,parents"),
            token, "application/json; charset=UTF-8", json.getBytes(StandardCharsets.UTF_8), ifMatch);
    }

    private static void trimSnapshots(Context context, String token, String folderId, String prefix, int keep) throws Exception {
        JSONObject response = listFiles(token, "'" + folderId.replace("'", "\\'") + "' in parents and trashed = false");
        JSONArray files = response.optJSONArray("files");
        if (files == null) return;
        List<JSONObject> snapshots = new ArrayList<>();
        for (int i = 0; i < files.length(); i++) {
            JSONObject file = files.optJSONObject(i);
            if (file != null && file.optString("name", "").startsWith(prefix) && file.optString("name", "").endsWith(".json")) {
                snapshots.add(file);
            }
        }
        Collections.sort(snapshots, new Comparator<JSONObject>() {
            @Override public int compare(JSONObject a, JSONObject b) {
                return b.optString("modifiedTime", "").compareTo(a.optString("modifiedTime", ""));
            }
        });
        for (int i = keep; i < snapshots.size(); i++) {
            String id = snapshots.get(i).optString("id", "");
            if (!id.isEmpty()) {
                try {
                    request("DELETE", "https://www.googleapis.com/drive/v3/files/" + urlPath(id), token, null, null, null);
                } catch (Exception ignored) { }
            }
        }
    }

    private static HttpResult request(String method, String url, String token, String contentType,
                                      byte[] body, String ifMatch) throws Exception {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(url).openConnection();
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(READ_TIMEOUT_MS);
            connection.setRequestMethod(method);
            connection.setRequestProperty("Accept", "application/json");
            if (token != null && !token.isEmpty()) connection.setRequestProperty("Authorization", "Bearer " + token);
            if (contentType != null) connection.setRequestProperty("Content-Type", contentType);
            if (ifMatch != null && !ifMatch.isEmpty()) connection.setRequestProperty("If-Match", ifMatch);
            if (body != null) {
                connection.setDoOutput(true);
                connection.setFixedLengthStreamingMode(body.length);
                try (OutputStream output = connection.getOutputStream()) { output.write(body); }
            }
            int status = connection.getResponseCode();
            InputStream stream = status >= 200 && status < 400 ? connection.getInputStream() : connection.getErrorStream();
            String responseBody = stream == null ? "" : readFully(stream);
            String etag = connection.getHeaderField("ETag");
            if (status < 200 || status >= 300) {
                String message = "Google Drive API hatası (HTTP " + status + ")";
                try {
                    JSONObject error = new JSONObject(responseBody).optJSONObject("error");
                    if (error != null && !error.optString("message", "").isEmpty()) message += ": " + error.optString("message");
                } catch (Exception ignored) { }
                throw new DriveApiException(status, message, responseBody);
            }
            return new HttpResult(status, responseBody, etag);
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private static synchronized void writeSnapshot(Context context, String json) throws Exception {
        validateBackup(json);
        File target = new File(context.getFilesDir(), SNAPSHOT_FILE);
        File temporary = new File(context.getFilesDir(), SNAPSHOT_FILE + ".tmp");
        byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
        try (FileOutputStream output = new FileOutputStream(temporary)) {
            output.write(bytes);
            output.flush();
            output.getFD().sync();
        }
        try {
            // POSIX rename atomically replaces the previous file on the same filesystem.
            // If this fails, keep the previous good snapshot rather than deleting it first.
            Os.rename(temporary.getAbsolutePath(), target.getAbsolutePath());
        } catch (ErrnoException error) {
            temporary.delete();
            throw new IOException("Yerel kuyruk atomik güncellenemedi; önceki kopya korundu.", error);
        }
    }

    static synchronized String readSnapshot(Context context) throws Exception {
        File file = new File(context.getFilesDir(), SNAPSHOT_FILE);
        if (!file.exists() || !file.isFile()) return null;
        try (FileInputStream input = new FileInputStream(file)) {
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int read;
            while ((read = input.read(buffer)) != -1) output.write(buffer, 0, read);
            String json = new String(output.toByteArray(), StandardCharsets.UTF_8);
            validateBackup(json);
            return json;
        }
    }

    private static void validateBackup(String json) throws Exception {
        if (json == null || json.trim().isEmpty()) throw new IOException("Yedek verisi boş.");
        // Reject oversized input before JSONObject parses it and creates additional in-memory copies.
        if (utf8Length(json) > 20L * 1024L * 1024L) {
            throw new IOException("Google Drive yedeği 20 MB sınırını aşıyor. Fotoğraf boyutlarını küçült veya yerel JSON yedeğini kullan.");
        }
        JSONObject root = new JSONObject(json);
        if (!"garajim".equals(root.optString("app")) || root.optJSONArray("vehicles") == null) {
            throw new IOException("Yedek biçimi geçersiz; Drive'a bu dosya gönderilmedi.");
        }
    }

    private static long utf8Length(String value) {
        long length = 0;
        for (int i = 0; i < value.length(); i++) {
            char ch = value.charAt(i);
            if (ch <= 0x7f) length++;
            else if (ch <= 0x7ff) length += 2;
            else if (Character.isHighSurrogate(ch) && i + 1 < value.length() && Character.isLowSurrogate(value.charAt(i + 1))) {
                length += 4;
                i++;
            } else length += 3;
            if (length > 20L * 1024L * 1024L) return length;
        }
        return length;
    }

    private static String readFully(InputStream input) throws IOException {
        try (InputStream stream = input; ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int read;
            while ((read = stream.read(buffer)) != -1) output.write(buffer, 0, read);
            return new String(output.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    private static void writeUtf8(OutputStream output, String text) throws IOException {
        output.write(text.getBytes(StandardCharsets.UTF_8));
    }

    private static String sha256(String value) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
        StringBuilder out = new StringBuilder(digest.length * 2);
        for (byte b : digest) out.append(String.format(Locale.US, "%02x", b & 0xff));
        return out.toString();
    }

    private static String versionToken(String etag, String modifiedTime) {
        if (etag != null && !etag.isEmpty()) return etag;
        return modifiedTime == null ? "" : modifiedTime;
    }

    private static String firstParent(JSONArray parents, String fallback) {
        if (parents != null && parents.length() > 0) return parents.optString(0, fallback);
        return fallback;
    }

    private static String urlQuery(String value) throws Exception {
        return URLEncoder.encode(value, "UTF-8");
    }

    private static String urlPath(String value) throws Exception {
        return URLEncoder.encode(value, "UTF-8").replace("+", "%20");
    }

    private static String safeMessage(Throwable error) {
        String message = error == null ? "" : error.getMessage();
        if (message == null || message.trim().isEmpty()) return "beklenmeyen hata";
        return message.length() > 240 ? message.substring(0, 240) : message;
    }

    static JSONObject errorResult(String code, String message) {
        JSONObject out = new JSONObject();
        try {
            out.put("ok", false);
            out.put("code", code);
            out.put("message", message);
        } catch (Exception ignored) { }
        return out;
    }
}
