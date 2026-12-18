package com.garajim.app;

import android.content.pm.ApplicationInfo;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Rect;
import android.graphics.RectF;
import android.os.Handler;
import android.os.Looper;
import android.util.LruCache;
import android.view.Surface;

import androidx.annotation.NonNull;
import androidx.car.app.AppManager;
import androidx.car.app.CarAppService;
import androidx.car.app.CarContext;
import androidx.car.app.Screen;
import androidx.car.app.Session;
import androidx.car.app.model.Action;
import androidx.car.app.model.ActionStrip;
import androidx.car.app.model.CarColor;
import androidx.car.app.model.Distance;
import androidx.car.app.model.Header;
import androidx.car.app.model.Pane;
import androidx.car.app.model.PaneTemplate;
import androidx.car.app.model.Row;
import androidx.car.app.model.Template;
import androidx.car.app.navigation.NavigationManager;
import androidx.car.app.navigation.NavigationManagerCallback;
import androidx.car.app.navigation.model.NavigationTemplate;
import androidx.car.app.navigation.model.RoutingInfo;
import androidx.car.app.navigation.model.Step;
import androidx.car.app.navigation.model.TravelEstimate;
import androidx.car.app.navigation.model.Trip;
import androidx.car.app.validation.HostValidator;
import androidx.lifecycle.DefaultLifecycleObserver;
import androidx.lifecycle.LifecycleOwner;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Android Auto projection entry point for Garajim's existing phone navigation.
 *
 * This screen consumes a validated, bounded snapshot produced by the existing
 * WebView navigation session. It does not independently start a route or claim
 * that an inactive/stale phone session is still navigating.
 */
public final class GarajimCarAppService extends CarAppService {
    @NonNull
    @Override
    public HostValidator createHostValidator() {
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            return HostValidator.ALLOW_ALL_HOSTS_VALIDATOR;
        }
        return new HostValidator.Builder(this)
                .addAllowedHosts(androidx.car.app.R.array.hosts_allowlist_sample)
                .build();
    }

    @NonNull
    @Override
    public Session onCreateSession() {
        return new GarajimCarSession();
    }
}

final class GarajimCarSession extends Session {
    @NonNull
    @Override
    public Screen onCreateScreen(@NonNull android.content.Intent intent) {
        return new GarajimCarNavigationScreen(getCarContext());
    }
}

final class GarajimCarNavigationScreen extends Screen {
    private static final String PREFS = "garajim_car_navigation";
    private static final String STATE_KEY = "state_json";
    private static final long MAX_STATE_AGE_MS = 90_000L;

    private final SharedPreferences preferences;
    private final SharedPreferences.OnSharedPreferenceChangeListener preferenceListener;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final GarajimCarMapRenderer mapRenderer;
    private final NavigationManager navigationManager;
    private boolean navigationStarted;
    private boolean hostStopped;

    GarajimCarNavigationScreen(@NonNull CarContext carContext) {
        super(carContext);
        preferences = carContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        hostStopped = preferences.getBoolean("host_stopped", false);
        navigationManager = carContext.getCarService(NavigationManager.class);
        navigationManager.setNavigationManagerCallback(new NavigationManagerCallback() {
            @Override
            public void onStopNavigation() {
                // The host owns this stop request. Do not resume cluster/turn updates
                // until the phone route itself ends and a new route is started.
                hostStopped = true;
                preferences.edit().putBoolean("host_stopped", true).apply();
                navigationStarted = false;
                mainHandler.post(GarajimCarNavigationScreen.this::invalidate);
            }
        });
        mapRenderer = new GarajimCarMapRenderer(carContext);
        carContext.getCarService(AppManager.class).setSurfaceCallback(mapRenderer);

        preferenceListener = (prefs, key) -> {
            if (STATE_KEY.equals(key)) {
                JSONObject state = readState();
                mapRenderer.updateState(state);
                mainHandler.post(() -> {
                    syncNavigationManager(state);
                    invalidate();
                });
            }
        };
        preferences.registerOnSharedPreferenceChangeListener(preferenceListener);
        getLifecycle().addObserver(new DefaultLifecycleObserver() {
            @Override
            public void onDestroy(@NonNull LifecycleOwner owner) {
                preferences.unregisterOnSharedPreferenceChangeListener(preferenceListener);
                mapRenderer.close();
                if (navigationStarted) {
                    try { navigationManager.navigationEnded(); } catch (RuntimeException ignored) { }
                    navigationStarted = false;
                }
                try { navigationManager.clearNavigationManagerCallback(); } catch (RuntimeException ignored) { }
            }
        });
        mapRenderer.updateState(readState());
    }

    @NonNull
    @Override
    public Template onGetTemplate() {
        JSONObject state = readState();
        mapRenderer.updateState(state);
        syncNavigationManager(state);

        if (!isActiveAndFresh(state)) {
            Pane pane = new Pane.Builder()
                    .addRow(new Row.Builder()
                            .setTitle("Aktif rota bulunamadı.")
                            .addText("Telefonda Garajım'ı açıp navigasyonu başlat. Rota başladığında yönlendirme burada görünür.")
                            .build())
                    .addRow(new Row.Builder()
                            .setTitle("Veri güvenliği")
                            .addText("Eski veya bağlantısı kesilmiş yönlendirme verisi aktif rota gibi gösterilmez.")
                            .build())
                    .build();
            Header header = new Header.Builder()
                    .setTitle("Garajım")
                    .setStartHeaderAction(Action.APP_ICON)
                    .build();
            return new PaneTemplate.Builder(pane)
                    .setHeader(header)
                    .build();
        }

        String instruction = safeText(state.optString("instruction", "Rotayı takip et"), "Rotayı takip et", 160);
        double stepDistance = boundedNumber(state.optDouble("stepDistanceM", 0), 0, 1_000_000);
        double remaining = boundedNumber(state.optDouble("remainingM", 0), 0, 20_000_000);
        long etaSeconds = (long) boundedNumber(state.optDouble("etaSec", 0), 0, 7 * 24 * 60 * 60);
        long arrivalAt = System.currentTimeMillis() + etaSeconds * 1000L;

        Step currentStep = new Step.Builder(instruction).build();
        TravelEstimate destinationEstimate = new TravelEstimate.Builder(
                Distance.create(remaining, Distance.UNIT_METERS),
                androidx.car.app.model.DateTimeWithZone.create(arrivalAt, TimeZone.getDefault()))
                .setRemainingTimeSeconds(etaSeconds)
                .build();
        RoutingInfo routingInfo = new RoutingInfo.Builder()
                .setCurrentStep(currentStep, Distance.create(stepDistance, Distance.UNIT_METERS))
                .build();

        Action refresh = new Action.Builder()
                .setTitle("Yenile")
                .setOnClickListener(this::invalidate)
                .build();
        return new NavigationTemplate.Builder()
                .setNavigationInfo(routingInfo)
                .setDestinationTravelEstimate(destinationEstimate)
                .setActionStrip(new ActionStrip.Builder().addAction(refresh).build())
                .setBackgroundColor(CarColor.SECONDARY)
                .build();
    }

    private JSONObject readState() {
        try {
            String raw = preferences.getString(STATE_KEY, "");
            if (raw == null || raw.isEmpty() || raw.length() > 220_000) return new JSONObject();
            return new JSONObject(raw);
        } catch (Exception ignored) {
            return new JSONObject();
        }
    }

    private boolean isActiveAndFresh(JSONObject state) {
        if (hostStopped || !state.optBoolean("active", false)) return false;
        long updatedAt = state.optLong("updatedAt", 0);
        long age = System.currentTimeMillis() - updatedAt;
        return updatedAt > 0 && age >= -5_000 && age <= MAX_STATE_AGE_MS
                && state.optJSONArray("routePoints") != null
                && state.optJSONArray("routePoints").length() >= 2;
    }

    private void syncNavigationManager(JSONObject state) {
        boolean phoneRouteActive = state.optBoolean("active", false)
                && state.optLong("updatedAt", 0) > 0
                && System.currentTimeMillis() - state.optLong("updatedAt", 0) <= MAX_STATE_AGE_MS
                && state.optJSONArray("routePoints") != null
                && state.optJSONArray("routePoints").length() >= 2;
        if (!phoneRouteActive && hostStopped) {
            hostStopped = false;
            preferences.edit().putBoolean("host_stopped", false).apply();
        }
        boolean active = isActiveAndFresh(state);
        try {
            if (active && !navigationStarted) {
                navigationManager.navigationStarted();
                navigationStarted = true;
            } else if (!active && navigationStarted) {
                navigationManager.navigationEnded();
                navigationStarted = false;
            }
            if (!active || !navigationStarted) return;

            String instruction = safeText(state.optString("instruction", "Rotayı takip et"), "Rotayı takip et", 160);
            double stepDistance = boundedNumber(state.optDouble("stepDistanceM", 0), 0, 1_000_000);
            double remaining = boundedNumber(state.optDouble("remainingM", 0), 0, 20_000_000);
            long etaSeconds = (long) boundedNumber(state.optDouble("etaSec", 0), 0, 7 * 24 * 60 * 60);
            long now = System.currentTimeMillis();
            Step step = new Step.Builder(instruction).build();
            TravelEstimate stepEstimate = new TravelEstimate.Builder(
                    Distance.create(stepDistance, Distance.UNIT_METERS),
                    androidx.car.app.model.DateTimeWithZone.create(now + Math.max(0, etaSeconds) * 1000L, TimeZone.getDefault()))
                    .setRemainingTimeSeconds(Math.max(0, etaSeconds))
                    .build();
            navigationManager.updateTrip(new Trip.Builder().addStep(step, stepEstimate).build());
        } catch (RuntimeException ignored) {
            // A host can temporarily reject updates during lifecycle transitions.
        }
    }

    private static String safeText(String value, String fallback, int max) {
        String text = value == null ? "" : value.trim();
        if (text.isEmpty()) text = fallback;
        return text.length() > max ? text.substring(0, max) : text;
    }

    private static double boundedNumber(double value, double min, double max) {
        return Double.isFinite(value) ? Math.max(min, Math.min(max, value)) : min;
    }
}

/**
 * Lightweight OSM tile renderer for the NavigationTemplate surface.
 * Tiles are fetched only for the visible viewport, cached on disk and in memory,
 * and displayed with required attribution. If offline, the route overlay remains
 * visible on a neutral background instead of blocking the car UI.
 */
final class GarajimCarMapRenderer implements androidx.car.app.SurfaceCallback {
    private static final int ZOOM = 15;
    private static final int TILE_SIZE = 256;
    private static final long TILE_MAX_AGE_MS = 7L * 24 * 60 * 60 * 1000;
    private final Context context;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService tileExecutor = Executors.newFixedThreadPool(2);
    private final LruCache<String, Bitmap> tileCache = new LruCache<>(48);
    private final Set<String> inFlight = Collections.synchronizedSet(new HashSet<>());
    private final Map<String, Long> failedAt = Collections.synchronizedMap(new HashMap<>());
    private final File tileDirectory;
    private volatile JSONObject state = new JSONObject();
    private volatile Surface surface;
    private volatile int surfaceWidth;
    private volatile int surfaceHeight;
    private final Object drawLock = new Object();

    GarajimCarMapRenderer(Context context) {
        this.context = context.getApplicationContext();
        tileDirectory = new File(this.context.getCacheDir(), "garajim-osm-tiles");
        if (!tileDirectory.exists()) tileDirectory.mkdirs();
    }

    void updateState(JSONObject next) {
        state = next == null ? new JSONObject() : next;
        draw();
    }

    @Override
    public void onSurfaceAvailable(@NonNull androidx.car.app.SurfaceContainer container) {
        synchronized (drawLock) {
            Surface old = surface;
            surface = container.getSurface();
            surfaceWidth = Math.max(1, container.getWidth());
            surfaceHeight = Math.max(1, container.getHeight());
            if (old != null && old != surface) {
                try { old.release(); } catch (RuntimeException ignored) { }
            }
        }
        draw();
    }

    @Override
    public void onSurfaceDestroyed(@NonNull androidx.car.app.SurfaceContainer container) {
        synchronized (drawLock) {
            Surface old = surface;
            surface = null;
            if (old != null) {
                try { old.release(); } catch (RuntimeException ignored) { }
            }
        }
    }

    @Override
    public void onVisibleAreaChanged(@NonNull Rect visibleArea) {
        draw();
    }

    @Override
    public void onStableAreaChanged(@NonNull Rect stableArea) {
        draw();
    }

    void close() {
        synchronized (drawLock) {
            if (surface != null) {
                try { surface.release(); } catch (RuntimeException ignored) { }
                surface = null;
            }
        }
        tileExecutor.shutdownNow();
    }

    private void draw() {
        synchronized (drawLock) {
            Surface target = surface;
            if (target == null || !target.isValid()) return;
            Canvas canvas = null;
            try {
                canvas = target.lockCanvas(null);
                if (canvas == null) return;
                render(canvas, surfaceWidth, surfaceHeight, state);
            } catch (Exception ignored) {
            } finally {
                if (canvas != null) {
                    try { target.unlockCanvasAndPost(canvas); } catch (Exception ignored) { }
                }
            }
        }
    }

    private void render(Canvas canvas, int width, int height, JSONObject routeState) {
        boolean dark = (context.getResources().getConfiguration().uiMode
                & android.content.res.Configuration.UI_MODE_NIGHT_MASK)
                == android.content.res.Configuration.UI_MODE_NIGHT_YES;
        int background = dark ? Color.rgb(24, 29, 34) : Color.rgb(231, 229, 220);
        canvas.drawColor(background);

        JSONArray points = routeState.optJSONArray("routePoints");
        double currentLat = routeState.optDouble("currentLat", Double.NaN);
        double currentLng = routeState.optDouble("currentLng", Double.NaN);
        if ((!Double.isFinite(currentLat) || !Double.isFinite(currentLng)) && points != null && points.length() > 0) {
            JSONObject first = points.optJSONObject(0);
            if (first != null) {
                currentLat = first.optDouble("lat", Double.NaN);
                currentLng = first.optDouble("lng", Double.NaN);
            }
        }
        if (!Double.isFinite(currentLat) || !Double.isFinite(currentLng)
                || Math.abs(currentLat) > 85.0511 || Math.abs(currentLng) > 180) {
            drawAttribution(canvas, width, height, dark);
            return;
        }

        double worldSize = TILE_SIZE * Math.pow(2, ZOOM);
        double centerX = worldX(currentLng, worldSize);
        double centerY = worldY(currentLat, worldSize);
        int firstX = (int) Math.floor((centerX - width / 2.0) / TILE_SIZE);
        int lastX = (int) Math.floor((centerX + width / 2.0) / TILE_SIZE);
        int firstY = (int) Math.floor((centerY - height / 2.0) / TILE_SIZE);
        int lastY = (int) Math.floor((centerY + height / 2.0) / TILE_SIZE);
        int tileCount = 1 << ZOOM;
        Paint tilePaint = new Paint(Paint.FILTER_BITMAP_FLAG);
        for (int rawX = firstX; rawX <= lastX; rawX++) {
            for (int tileY = firstY; tileY <= lastY; tileY++) {
                if (tileY < 0 || tileY >= tileCount) continue;
                int wrappedX = ((rawX % tileCount) + tileCount) % tileCount;
                String key = ZOOM + "_" + wrappedX + "_" + tileY;
                Bitmap bitmap = getCachedTile(key);
                float left = (float) (rawX * (double) TILE_SIZE - (centerX - width / 2.0));
                float top = (float) (tileY * (double) TILE_SIZE - (centerY - height / 2.0));
                RectF dest = new RectF(left, top, left + TILE_SIZE, top + TILE_SIZE);
                if (bitmap != null && !bitmap.isRecycled()) {
                    canvas.drawBitmap(bitmap, null, dest, tilePaint);
                } else {
                    Paint placeholder = new Paint(Paint.ANTI_ALIAS_FLAG);
                    placeholder.setColor(dark ? Color.rgb(31, 38, 43) : Color.rgb(222, 222, 214));
                    canvas.drawRect(dest, placeholder);
                    requestTile(key, wrappedX, tileY);
                }
            }
        }

        if (points != null && points.length() >= 2) {
            Path path = new Path();
            boolean started = false;
            for (int i = 0; i < points.length(); i++) {
                JSONObject point = points.optJSONObject(i);
                if (point == null) continue;
                double lat = point.optDouble("lat", Double.NaN);
                double lng = point.optDouble("lng", Double.NaN);
                if (!Double.isFinite(lat) || !Double.isFinite(lng)
                        || Math.abs(lat) > 85.0511 || Math.abs(lng) > 180) continue;
                float x = (float) (worldX(lng, worldSize) - centerX + width / 2.0);
                float y = (float) (worldY(lat, worldSize) - centerY + height / 2.0);
                if (!started) { path.moveTo(x, y); started = true; }
                else path.lineTo(x, y);
            }
            if (started) {
                Paint outline = new Paint(Paint.ANTI_ALIAS_FLAG);
                outline.setStyle(Paint.Style.STROKE);
                outline.setStrokeWidth(15f);
                outline.setStrokeCap(Paint.Cap.ROUND);
                outline.setStrokeJoin(Paint.Join.ROUND);
                outline.setColor(Color.WHITE);
                canvas.drawPath(path, outline);

                Paint route = new Paint(Paint.ANTI_ALIAS_FLAG);
                route.setStyle(Paint.Style.STROKE);
                route.setStrokeWidth(9f);
                route.setStrokeCap(Paint.Cap.ROUND);
                route.setStrokeJoin(Paint.Join.ROUND);
                route.setColor(Color.rgb(28, 115, 224));
                canvas.drawPath(path, route);
            }
        }

        Paint current = new Paint(Paint.ANTI_ALIAS_FLAG);
        current.setColor(Color.WHITE);
        canvas.drawCircle(width / 2f, height / 2f, 13f, current);
        current.setColor(Color.rgb(21, 101, 216));
        canvas.drawCircle(width / 2f, height / 2f, 9f, current);

        double destLat = routeState.optDouble("destLat", Double.NaN);
        double destLng = routeState.optDouble("destLng", Double.NaN);
        if (Double.isFinite(destLat) && Double.isFinite(destLng)
                && Math.abs(destLat) <= 85.0511 && Math.abs(destLng) <= 180) {
            float x = (float) (worldX(destLng, worldSize) - centerX + width / 2.0);
            float y = (float) (worldY(destLat, worldSize) - centerY + height / 2.0);
            Paint marker = new Paint(Paint.ANTI_ALIAS_FLAG);
            marker.setColor(Color.WHITE);
            canvas.drawCircle(x, y, 11f, marker);
            marker.setColor(Color.rgb(211, 48, 48));
            canvas.drawCircle(x, y, 7f, marker);

            // Keep the selected destination identifiable on the car's map surface.
            String destinationName = routeState.optString("destination", "").trim();
            if (!destinationName.isEmpty() && x >= 0 && x <= width && y >= 0 && y <= height) {
                Paint labelPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
                labelPaint.setTextSize(22f);
                labelPaint.setColor(Color.WHITE);
                float maxLabelWidth = Math.max(80f, Math.min(320f, width - 24f));
                String label = destinationName;
                while (label.length() > 1 && labelPaint.measureText(label) > maxLabelWidth - 24f) {
                    label = label.substring(0, label.length() - 2) + "…";
                }
                float boxWidth = Math.min(maxLabelWidth, labelPaint.measureText(label) + 24f);
                float left = x + 15f;
                if (left + boxWidth > width - 8f) left = x - boxWidth - 15f;
                left = Math.max(8f, Math.min(left, Math.max(8f, width - boxWidth - 8f)));
                float top = y - 52f;
                if (top < 8f) top = y + 18f;
                top = Math.max(8f, Math.min(top, Math.max(8f, height - 42f)));
                RectF labelBox = new RectF(left, top, left + boxWidth, top + 34f);
                Paint labelBackground = new Paint(Paint.ANTI_ALIAS_FLAG);
                labelBackground.setColor(Color.argb(225, 15, 23, 42));
                canvas.drawRoundRect(labelBox, 8f, 8f, labelBackground);
                canvas.drawText(label, left + 12f, top + 23f, labelPaint);
            }
        }
        drawAttribution(canvas, width, height, dark);
    }

    private void drawAttribution(Canvas canvas, int width, int height, boolean dark) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setTextSize(18f);
        p.setColor(dark ? Color.WHITE : Color.DKGRAY);
        String label = "© OpenStreetMap contributors";
        canvas.drawText(label, Math.max(8, width - p.measureText(label) - 14), height - 12, p);
    }

    private Bitmap getCachedTile(String key) {
        Bitmap memory = tileCache.get(key);
        if (memory != null && !memory.isRecycled()) return memory;
        File file = new File(tileDirectory, key + ".png");
        if (!file.isFile()) return null;
        if (System.currentTimeMillis() - file.lastModified() > TILE_MAX_AGE_MS) {
            file.delete();
            return null;
        }
        Bitmap decoded = BitmapFactory.decodeFile(file.getAbsolutePath());
        if (decoded != null) tileCache.put(key, decoded);
        return decoded;
    }

    private void requestTile(String key, int x, int y) {
        long now = System.currentTimeMillis();
        Long failed = failedAt.get(key);
        if (failed != null && now - failed < 60_000) return;
        if (!inFlight.add(key)) return;
        tileExecutor.execute(() -> {
            HttpURLConnection connection = null;
            try {
                URL url = new URL("https://tile.openstreetmap.org/" + ZOOM + "/" + x + "/" + y + ".png");
                connection = (HttpURLConnection) url.openConnection();
                connection.setConnectTimeout(3500);
                connection.setReadTimeout(3500);
                connection.setRequestProperty("User-Agent", "Garajim-AndroidAuto/1.4.8 (https://github.com/xarionawashere/garajim)");
                connection.setRequestProperty("Accept", "image/png");
                int status = connection.getResponseCode();
                if (status != HttpURLConnection.HTTP_OK) throw new java.io.IOException("tile http " + status);
                Bitmap bitmap;
                try (InputStream input = connection.getInputStream()) {
                    bitmap = BitmapFactory.decodeStream(input);
                }
                if (bitmap == null) throw new java.io.IOException("invalid tile image");
                File file = new File(tileDirectory, key + ".png");
                try (FileOutputStream output = new FileOutputStream(file)) {
                    bitmap.compress(Bitmap.CompressFormat.PNG, 100, output);
                }
                file.setLastModified(System.currentTimeMillis());
                tileCache.put(key, bitmap);
                pruneTileCache();
                mainHandler.post(this::draw);
            } catch (Exception error) {
                failedAt.put(key, System.currentTimeMillis());
            } finally {
                if (connection != null) connection.disconnect();
                inFlight.remove(key);
            }
        });
    }

    private void pruneTileCache() {
        File[] files = tileDirectory.listFiles((dir, name) -> name.endsWith(".png"));
        if (files == null || files.length <= 240) return;
        List<File> list = new ArrayList<>();
        Collections.addAll(list, files);
        Collections.sort(list, Comparator.comparingLong(File::lastModified));
        for (int i = 0; i < list.size() - 200; i++) list.get(i).delete();
    }

    private static double worldX(double longitude, double worldSize) {
        return (longitude + 180.0) / 360.0 * worldSize;
    }

    private static double worldY(double latitude, double worldSize) {
        double lat = Math.max(-85.0511, Math.min(85.0511, latitude));
        double sin = Math.sin(Math.toRadians(lat));
        return (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * worldSize;
    }
}
