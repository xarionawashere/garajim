package com.garajim.app;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.Scope;
import com.google.android.gms.tasks.Tasks;

import org.json.JSONObject;

import java.util.Collections;
import java.util.concurrent.TimeUnit;

/**
 * Periodic, network-constrained snapshot worker. It never opens an authorization
 * consent screen in the background: if Google requires interaction, the app is
 * marked as needing authorization and the next visible app session can reconnect.
 */
public final class GarajimDriveAutoBackupWorker extends Worker {
    public GarajimDriveAutoBackupWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        Context context = getApplicationContext();
        if (!context.getSharedPreferences("garajim_drive_backup", Context.MODE_PRIVATE)
                .getBoolean("enabled", false)) {
            return Result.success();
        }

        try {
            AuthorizationRequest request = AuthorizationRequest.builder()
                .setRequestedScopes(Collections.singletonList(new Scope(GarajimDriveBackupStore.DRIVE_SCOPE)))
                .build();
            AuthorizationResult authorization = Tasks.await(
                Identity.getAuthorizationClient(context).authorize(request), 25, TimeUnit.SECONDS);

            if (authorization == null || authorization.hasResolution()) {
                GarajimDriveBackupStore.markAuthRequired(context, true);
                return Result.failure();
            }
            String token = authorization.getAccessToken();
            if (token == null || token.trim().isEmpty()) {
                GarajimDriveBackupStore.markAuthRequired(context, true);
                return Result.failure();
            }

            JSONObject result = GarajimDriveBackupStore.runScheduledBackup(context, token);
            if (result.optBoolean("ok", false)) {
                GarajimDriveBackupStore.markAuthRequired(context, false);
                return Result.success();
            }
            String code = result.optString("code", "");
            if ("CONFLICT".equals(code)) {
                GarajimDriveBackupStore.markConflict(context, true);
                return Result.failure();
            }
            if ("AUTH_REQUIRED".equals(code)) {
                GarajimDriveBackupStore.markAuthRequired(context, true);
                return Result.failure();
            }
            if ("STAGE_INVALID".equals(code)) {
                // Deliberately skip this interval. Never upload an older snapshot as if it
                // represented current local records; a foreground retry may repair the stage.
                return Result.success();
            }
            return Result.retry();
        } catch (GarajimDriveBackupStore.DriveApiException apiError) {
            if (apiError.statusCode == 401) {
                GarajimDriveBackupStore.markAuthRequired(context, true);
                return Result.failure();
            }
            if (apiError.statusCode == 403 || apiError.statusCode == 404 || apiError.statusCode == 412) {
                if (apiError.statusCode == 412) GarajimDriveBackupStore.markConflict(context, true);
                return Result.failure();
            }
            return Result.retry();
        } catch (Exception error) {
            return Result.retry();
        }
    }
}
