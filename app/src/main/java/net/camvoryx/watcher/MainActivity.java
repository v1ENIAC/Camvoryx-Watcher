package net.camvoryx.watcher;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.ImageDecoder;
import android.net.ConnectivityManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.View;
import android.view.MotionEvent;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import org.json.JSONObject;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import static net.camvoryx.watcher.WatcherStore.json;

public final class MainActivity extends Activity {
    private static final String HOST = "watcher.camvoryx.invalid";
    private static final String ORIGIN = "https://" + HOST;
    private static final int MIC = 8, WALLPAPER = 9;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private WatcherStore store;
    private WatcherSignal signal;
    private WebView web;
    private boolean ready, foreground, authBusy, updateBusy, downloaded;
    private Updates.Release release;
    private PermissionRequest microphone;
    private ValueCallback<Uri[]> picker;
    private long wallpaperStamp;
    private PowerManager power;
    private final Handler automation = new Handler(Looper.getMainLooper());
    private final Runnable changeDisplay = () -> setDimmed(!dimmedState());
    private View dimLayer;
    private boolean displayCycle;
    private final PowerManager.OnThermalStatusChangedListener thermal = status -> emit("thermal", json("value", status));

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        store = new WatcherStore(this);
        signal = new WatcherSignal(store, new Handler(Looper.getMainLooper()),
                getSystemService(ConnectivityManager.class), this::signalEvent);
        power = getSystemService(PowerManager.class);
        web = new WebView(this);
        web.setBackgroundColor(0xff0d111a);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setMediaPlaybackRequiresUserGesture(false);
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        web.addJavascriptInterface(new Bridge(), "Android");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                IncidentReports.record("renderer", detail.didCrash() ? "Arayüz işlemi çöktü." : "Android, arayüz işlemini kapattı.");
                finish();
                return true;
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) { return !ORIGIN.concat("/").equals(request.getUrl().toString()); }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) { return asset(request.getUrl()); }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest request) {
                if (!foreground || !HOST.equals(request.getOrigin().getHost()) || !"https".equals(request.getOrigin().getScheme()) ||
                        !Arrays.equals(request.getResources(), new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE})) {
                    request.deny();
                } else if (allowed(Manifest.permission.RECORD_AUDIO)) {
                    request.grant(new String[]{ PermissionRequest.RESOURCE_AUDIO_CAPTURE });
                } else if (microphone == null) {
                    microphone = request;
                    ask("mic");
                } else request.deny();
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request) {
                if (microphone == request) microphone = null;
            }
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams parameters) {
                if (picker != null) picker.onReceiveValue(null);
                picker = callback;
                try {
                    startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*"), WALLPAPER);
                } catch (RuntimeException unavailable) { picker.onReceiveValue(null); picker = null; }
                return true;
            }
        });
        getWindow().setDecorFitsSystemWindows(false);
        FrameLayout frame = new FrameLayout(this);
        frame.setBackgroundColor(0xff0d111a);
        frame.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        dimLayer = new View(this);
        dimLayer.setBackgroundColor(Color.BLACK);
        dimLayer.setVisibility(View.GONE);
        dimLayer.setContentDescription("Watcher ekranını aydınlat");
        dimLayer.setOnClickListener(view -> setDimmed(false));
        frame.addView(dimLayer, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        frame.setOnApplyWindowInsetsListener((view, insets) -> {
            var bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            var keyboard = insets.getInsets(WindowInsets.Type.ime());
            view.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, keyboard.bottom));
            return insets;
        });
        setContentView(frame);
        web.loadUrl(ORIGIN + "/");
    }

    private WebResourceResponse asset(Uri uri) {
        try {
            String path = uri.getPath();
            if (!"https".equals(uri.getScheme()) || !HOST.equals(uri.getHost()) || uri.getPort() != -1 || path == null ||
                    (!"/".equals(path) && !path.matches("/[a-zA-Z0-9_.-]+"))) return missing();
            String name = "/".equals(path) ? "index.html" : path.substring(1);
            InputStream stream = "user-wallpaper.jpg".equals(name)
                    ? new FileInputStream(new File(getFilesDir(), name)) : getAssets().open("watcher/" + name);
            String type = name.endsWith(".js") ? "text/javascript" : name.endsWith(".css") ? "text/css" :
                    name.endsWith(".jpg") ? "image/jpeg" : name.endsWith(".ttf") ? "font/ttf" :
                    name.endsWith(".glsl") ? "text/plain" : "text/html";
            return new WebResourceResponse(type, "UTF-8", 200, "OK", Map.of(
                    "Content-Security-Policy", "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; media-src 'self' blob:",
                    "Cache-Control", "no-store"), stream);
        } catch (Exception error) { return missing(); }
    }

    private WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", Map.of(), new ByteArrayInputStream(new byte[0]));
    }

    private final class Bridge {
        @JavascriptInterface public void command(String action, String payload) {
            if (action == null || payload == null || payload.length() > 40_000) return;
            runOnUiThread(() -> {
                if (isDestroyed()) return;
                try { handle(action, new JSONObject(payload)); }
                catch (Exception error) { emit("message", json("text", "İşlem tamamlanamadı.")); }
            });
        }
    }

    private void handle(String action, JSONObject data) {
        if ("init".equals(action)) {
            ready = true;
            emit("init", json("version", BuildConfig.VERSION_NAME, "wallpaper", new File(getFilesDir(), "user-wallpaper.jpg").isFile()));
            showAccount();
            permissionStatus();
            emit("watcherSettings", store.settings());
            emit("thermal", json("value", power.getCurrentThermalStatus()));
            return;
        }
        if (!ready) return;
        if ("auth".equals(action)) { authenticate(data); return; }
        if (store.username().isEmpty()) return;
        switch (action) {
            case "signal" -> signal.send(data);
            case "refresh" -> signal.refresh();
            case "watcherSettings" -> signal.saveSettings(data);
            case "wifiSettings" -> {
                try { startActivity(new Intent(Settings.Panel.ACTION_WIFI)); }
                catch (android.content.ActivityNotFoundException unavailable) { startActivity(new Intent(Settings.ACTION_WIFI_SETTINGS)); }
            }
            case "permission" -> ask(data.optString("id"));
            case "fullscreen" -> setFullscreen(data.optBoolean("enabled"));
            case "finish" -> finish();
            case "verifyUpdate" -> checkUpdate(false);
            case "downloadUpdate" -> downloadUpdate();
            case "installUpdate" -> installUpdate();
            case "shareLogs" -> shareLogs();
            case "log" -> {
                String name = data.optString("event");
                if (java.util.List.of("watch", "live", "end", "reconnect", "direct-failed", "enhancement-fallback",
                        "signal-lost", "remote-interruption").contains(name)) WatcherStore.log(name);
                if ("direct-failed".equals(name) || "remote-interruption".equals(name)) {
                    IncidentReports.record("stream", "Watcher yayını beklenmedik şekilde kesildi.");
                } else if ("signal-lost".equals(name)) {
                    IncidentReports.record("connection", "İzleme sırasında Ubuntu bağlantısı koptu.");
                }
            }
            case "videoTiming" -> {
                StringBuilder timing = new StringBuilder("Video süresi");
                String[] keys = {"buffer", "decode", "rtt"};
                String[] names = {"tampon", "çözme", "ağ gidiş-dönüş"};
                for (int i = 0; i < keys.length; i++) {
                    int value = data.optInt(keys[i], -1);
                    if (value >= 0 && value <= 60000) timing.append(" · ").append(names[i]).append(' ').append(value).append(" ms");
                }
                String mode = data.optString("mode");
                if ("strong".equals(mode) || "ai".equals(mode)) timing.append(" · iyileştirme ").append(mode);
                if (timing.length() > "Video süresi".length()) WatcherStore.log(timing.toString());
            }
            case "logout" -> {
                String token = store.token();
                signal.stop();
                store.signOut();
                updateDisplayCycle();
                IncidentReports.signedOut();
                emit("account", json("username", ""));
                worker.execute(() -> { try { Gateway.post("/logout", json(), token); } catch (Exception ignored) {} });
            }
        }
    }

    private void emit(String type, JSONObject data) {
        if (ready && !isDestroyed()) web.evaluateJavascript("window.camvoryxEvent(" + JSONObject.quote(type) + "," + data + ")", null);
    }

    private void signalEvent(String type, JSONObject data) {
        emit(type, data);
        if ("watcherSettings".equals(type)) updateDisplayCycle();
    }

    private boolean dimmedState() { return dimLayer.getVisibility() == View.VISIBLE; }

    private void updateDisplayCycle() {
        displayCycle = foreground && hasWindowFocus() && !store.username().isEmpty() && store.settings().optBoolean("screen");
        if (displayCycle) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        setDimmed(false);
    }

    private void setDimmed(boolean requested) {
        automation.removeCallbacks(changeDisplay);
        boolean dimmed = displayCycle && requested;
        if (dimmed != dimmedState()) {
            dimLayer.setVisibility(dimmed ? View.VISIBLE : View.GONE);
            web.setImportantForAccessibility(dimmed ? View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS : View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
            var attributes = getWindow().getAttributes();
            attributes.screenBrightness = dimmed ? 0.01f : WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE;
            getWindow().setAttributes(attributes);
        }
        if (displayCycle) automation.postDelayed(changeDisplay,
                store.settings().optInt(dimmed ? "dimSeconds" : "visibleSeconds") * 1000L);
    }

    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (dimLayer != null) updateDisplayCycle();
    }

    @Override public boolean dispatchTouchEvent(MotionEvent event) {
        if (displayCycle && !dimmedState() && event.getActionMasked() == MotionEvent.ACTION_DOWN) setDimmed(false);
        return super.dispatchTouchEvent(event);
    }

    private void showAccount() {
        boolean authenticated = !store.token().isEmpty();
        emit("account", json("username", authenticated ? store.username() : "", "name", store.name()));
        if (authenticated && foreground) signal.start();
        updateDisplayCycle();
        if (authenticated && System.currentTimeMillis() - store.prefs.getLong("lastCheck", 0) > 24L * 60 * 60 * 1000) checkUpdate(true);
    }

    private void authenticate(JSONObject request) {
        if (authBusy || !store.token().isEmpty()) return;
        authBusy = true;
        emit("authBusy", json("busy", true));
        worker.execute(() -> {
            try {
                String name = request.optString("name").trim();
                JSONObject result = Gateway.post(request.optBoolean("register") ? "/register" : "/login",
                        json("username", request.optString("username"), "password", request.optString("password"),
                                "deviceId", store.deviceId(), "role", "watcher", "name", name.isEmpty() ? store.name() : name), "");
                store.login(result);
                IncidentReports.signedIn();
                runOnUiThread(this::showAccount);
            } catch (Exception error) {
                runOnUiThread(() -> emit("message", json("text", publicError(error, "Camvoryx sunucusuna ulaşılamadı."))));
            } finally {
                runOnUiThread(() -> { authBusy = false; emit("authBusy", json("busy", false)); });
            }
        });
    }

    private static String publicError(Exception error, String fallback) {
        String message = error.getMessage();
        return message != null && message.matches("[A-ZÇĞİÖŞÜ].{4,100}[.!]") ? message : fallback;
    }

    private boolean allowed(String permission) { return checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED; }

    private void permissionStatus() {
        emit("permissions", json("mic", allowed(Manifest.permission.RECORD_AUDIO),
                "notif", Build.VERSION.SDK_INT < 33 || allowed(Manifest.permission.POST_NOTIFICATIONS),
                "network", true, "install", getPackageManager().canRequestPackageInstalls()));
    }

    private void ask(String id) {
        if ("install".equals(id)) {
            startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName())));
            return;
        }
        String permission = "mic".equals(id) ? Manifest.permission.RECORD_AUDIO :
                "notif".equals(id) && Build.VERSION.SDK_INT >= 33 ? Manifest.permission.POST_NOTIFICATIONS : "";
        if (!permission.isEmpty() && !allowed(permission) &&
                (!store.prefs.getBoolean("permission." + id, false) || shouldShowRequestPermissionRationale(permission))) {
            store.prefs.edit().putBoolean("permission." + id, true).apply();
            requestPermissions(new String[]{ permission }, MIC);
        } else {
            if (microphone != null) { microphone.deny(); microphone = null; }
            startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
        }
    }

    @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] grants) {
        super.onRequestPermissionsResult(request, permissions, grants);
        if (microphone != null) {
            if (allowed(Manifest.permission.RECORD_AUDIO)) microphone.grant(new String[]{ PermissionRequest.RESOURCE_AUDIO_CAPTURE });
            else microphone.deny();
            microphone = null;
        }
        permissionStatus();
    }

    private void setFullscreen(boolean active) {
        WindowInsetsController controller = getWindow().getInsetsController();
        if (controller == null) return;
        controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        if (active) controller.hide(WindowInsets.Type.systemBars());
        else controller.show(WindowInsets.Type.systemBars());
    }

    @Override protected void onStart() {
        super.onStart();
        foreground = true;
        power.addThermalStatusListener(getMainExecutor(), thermal);
        if (ready && !store.token().isEmpty()) signal.start();
        emit("foreground", json("value", true));
    }

    @Override protected void onStop() {
        foreground = false;
        updateDisplayCycle();
        emit("foreground", json("value", false));
        signal.stop();
        power.removeThermalStatusListener(thermal);
        super.onStop();
    }

    @Override protected void onResume() { super.onResume(); web.onResume(); web.resumeTimers(); permissionStatus(); }
    @Override protected void onPause() { web.onPause(); super.onPause(); }
    @Override public void onBackPressed() { if (ready) emit("back", json()); else super.onBackPressed(); }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != WALLPAPER) return;
        if (picker != null) { picker.onReceiveValue(null); picker = null; }
        if (result != RESULT_OK || data == null || data.getData() == null) return;
        Uri uri = data.getData();
        worker.execute(() -> {
            File file = new File(getFilesDir(), "wallpaper.part");
            try {
                Bitmap image = ImageDecoder.decodeBitmap(ImageDecoder.createSource(getContentResolver(), uri), (decoder, info, source) -> {
                    int w = info.getSize().getWidth(), h = info.getSize().getHeight();
                    float scale = Math.min(1, 1200f / Math.max(w, h));
                    decoder.setTargetSize(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
                    decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                });
                try (FileOutputStream output = new FileOutputStream(file)) {
                    if (!image.compress(Bitmap.CompressFormat.JPEG, 85, output)) throw new IllegalStateException();
                } finally { image.recycle(); }
                if (!file.renameTo(new File(getFilesDir(), "user-wallpaper.jpg"))) throw new IllegalStateException();
                runOnUiThread(() -> emit("wallpaper", json("stamp", ++wallpaperStamp)));
            } catch (Exception error) {
                file.delete();
                runOnUiThread(() -> emit("message", json("text", "Arka plan görseli açılamadı.")));
            }
        });
    }

    private Uri shared(String name) { return Uri.parse("content://" + getPackageName() + ".files/" + name); }

    private void shareLogs() {
        String name = "Camvoryx-Watcher.log.txt";
        try (FileOutputStream file = new FileOutputStream(new File(getCacheDir(), name))) {
            file.write(("Camvoryx Watcher " + BuildConfig.VERSION_NAME + "\n" + WatcherStore.logs()).getBytes(StandardCharsets.UTF_8));
            startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_STREAM, shared(name))
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), "Watcher loglarını paylaş"));
        } catch (Exception error) { emit("message", json("text", "Log dosyası hazırlanamadı.")); }
    }

    private void checkUpdate(boolean automatic) {
        if (updateBusy) return;
        updateBusy = true;
        if (!automatic) emit("update", json("state", "checking"));
        worker.execute(() -> {
            try {
                Updates.Release found = Updates.check();
                store.prefs.edit().putLong("lastCheck", System.currentTimeMillis()).apply();
                runOnUiThread(() -> {
                    release = found;
                    downloaded = false;
                    emit("update", found == null ? json("state", "current") : json("state", "found", "version", found.name()));
                });
            } catch (Exception error) {
                if (!automatic) runOnUiThread(() -> emit("update", json("state", "error", "text", publicError(error, "Güncelleme denetlenemedi."))));
            } finally { runOnUiThread(() -> updateBusy = false); }
        });
    }

    private void downloadUpdate() {
        if (updateBusy || release == null) return;
        updateBusy = true;
        downloaded = false;
        Updates.Release version = release;
        emit("update", json("state", "download", "percent", 0));
        worker.execute(() -> {
            try {
                Updates.download(this, version, percent -> runOnUiThread(() -> emit("update", json("state", "download", "percent", percent))));
                runOnUiThread(() -> { downloaded = true; emit("update", json("state", "verified")); });
            } catch (Exception error) {
                runOnUiThread(() -> emit("update", json("state", "found", "version", version.name(), "text", publicError(error, "APK indirilemedi."))));
            } finally { runOnUiThread(() -> updateBusy = false); }
        });
    }

    private void installUpdate() {
        if (!downloaded) return;
        if (!getPackageManager().canRequestPackageInstalls()) { ask("install"); return; }
        startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(shared("update.apk"), "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
    }

    @Override protected void onDestroy() {
        signal.stop();
        worker.shutdown();
        web.removeJavascriptInterface("Android");
        web.destroy();
        super.onDestroy();
    }
}
