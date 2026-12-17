package net.camvoryx.watcher;

import android.net.ConnectivityManager;
import android.net.Network;
import android.os.Handler;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import org.json.JSONObject;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.util.function.BiConsumer;

final class WatcherSignal {
    private static final OkHttpClient HTTP = Gateway.HTTP.newBuilder()
            .readTimeout(0, TimeUnit.SECONDS).pingInterval(45, TimeUnit.SECONDS).build();
    private final WatcherStore store;
    private final Handler main;
    private final BiConsumer<String, JSONObject> events;
    private final ConnectivityManager connectivity;
    private final Runnable reconnect = this::connect;
    private final Runnable deadline = this::expire;
    private Network network;
    private final ConnectivityManager.NetworkCallback networkCallback = new ConnectivityManager.NetworkCallback() {
        @Override public void onAvailable(Network available) {
            if (!enabled) return;
            Network previous = network;
            network = available;
            if (!store.settings().optBoolean("reconnect")) return;
            boolean moved = previous != null ? !previous.equals(available) : attempts > 0 && !ready;
            if (moved && socket != null) disconnected(socket, false);
            if (socket == null) {
                main.removeCallbacks(reconnect);
                connect();
            }
        }

        @Override public void onLost(Network lost) {
            if (!enabled || !lost.equals(network)) return;
            network = null;
            if (store.settings().optBoolean("reconnect") && socket != null) disconnected(socket, false);
        }
    };
    private WebSocket socket;
    private boolean enabled;
    private boolean ready;
    private int attempts;

    WatcherSignal(WatcherStore store, Handler main, ConnectivityManager connectivity, BiConsumer<String, JSONObject> events) {
        this.store = store;
        this.main = main;
        this.connectivity = connectivity;
        this.events = events;
    }

    void start() {
        if (!enabled) {
            enabled = true;
            connectivity.registerDefaultNetworkCallback(networkCallback, main);
        }
        connect();
    }

    void stop() {
        if (enabled) connectivity.unregisterNetworkCallback(networkCallback);
        enabled = false;
        network = null;
        ready = false;
        attempts = 0;
        main.removeCallbacks(reconnect);
        main.removeCallbacks(deadline);
        WebSocket current = socket;
        socket = null;
        if (current != null) current.close(1000, "watcher idle");
    }

    void refresh() {
        if (!enabled) return;
        if (ready && socket != null) {
            ready = false;
            WebSocket previous = socket;
            socket = null;
            previous.close(1000, "refresh");
        }
        main.removeCallbacks(reconnect);
        connect();
    }

    void send(JSONObject event) { if (ready && socket != null) socket.send(event.toString()); }

    void saveSettings(JSONObject input) {
        store.saveSettings(input, UUID.randomUUID().toString());
        events.accept("watcherSettings", store.settings());
        syncSettings();
    }

    private void syncSettings() {
        String edit = store.pendingEdit();
        send(edit.isEmpty() ? WatcherStore.json("type", "watcher-settings")
                : WatcherStore.json("type", "watcher-settings", "edit", edit, "settings", store.settings()));
    }

    private void receiveSettings(JSONObject event) {
        JSONObject input = event.optJSONObject("settings");
        long version = event.optLong("version", -1);
        if (input == null || version < 0) return;
        String pending = store.pendingEdit();
        if (!pending.isEmpty() && !pending.equals(event.optString("edit"))) return;
        JSONObject previous = store.settings();
        store.saveSettings(input, "");
        JSONObject settings = store.settings();
        if (!previous.toString().equals(settings.toString())) events.accept("watcherSettings", settings);
        send(WatcherStore.json("type", "watcher-settings-applied", "version", version));
    }

    private void connect() {
        if (!enabled || socket != null) return;
        String token = store.token();
        if (token.isEmpty()) return;
        socket = HTTP.newWebSocket(new Request.Builder().url(BuildConfig.GATEWAY + "/signal")
                .header("Authorization", "Bearer " + token).build(), new WebSocketListener() {
            @Override public void onMessage(WebSocket current, String text) {
                main.post(() -> {
                    if (socket != current || !enabled) return;
                    try {
                        JSONObject event = new JSONObject(text);
                        if ("hello".equals(event.optString("type"))) {
                            main.removeCallbacks(deadline);
                            attempts = 0;
                            ready = true;
                            WatcherStore.log("Ubuntu kontrol bağlantısı kuruldu.");
                            events.accept("server", WatcherStore.json("online", true));
                            syncSettings();
                        } else if ("watcher-settings".equals(event.optString("type"))) receiveSettings(event);
                        else events.accept("signal", event);
                    } catch (Exception ignored) {}
                });
            }
            @Override public void onClosing(WebSocket current, int code, String reason) { main.post(() -> disconnected(current, false)); }
            @Override public void onClosed(WebSocket current, int code, String reason) { main.post(() -> disconnected(current, false)); }
            @Override public void onFailure(WebSocket current, Throwable failure, Response response) {
                main.post(() -> disconnected(current, response != null && response.code() == 401));
            }
        });
        main.postDelayed(deadline, 25000);
    }

    private void expire() {
        if (socket != null && !ready) disconnected(socket, false);
    }

    private void disconnected(WebSocket current, boolean unauthorized) {
        if (socket != current) return;
        socket = null;
        main.removeCallbacks(deadline);
        current.cancel();
        ready = false;
        WatcherStore.log("Ubuntu kontrol bağlantısı koptu.");
        events.accept("server", WatcherStore.json("online", false, "unauthorized", unauthorized));
        if (enabled) main.postDelayed(reconnect, Math.min(60, 2 << Math.min(attempts++, 5)) * 1000L);
    }
}
