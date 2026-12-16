package net.camvoryx.watcher;

import android.os.Handler;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import org.json.JSONObject;
import java.util.concurrent.TimeUnit;
import java.util.function.BiConsumer;

final class WatcherSignal {
    private static final OkHttpClient HTTP = Gateway.HTTP.newBuilder()
            .readTimeout(0, TimeUnit.SECONDS).pingInterval(45, TimeUnit.SECONDS).build();
    private final WatcherStore store;
    private final Handler main;
    private final BiConsumer<String, JSONObject> events;
    private final Runnable reconnect = this::connect;
    private WebSocket socket;
    private boolean enabled;
    private boolean ready;
    private int attempts;

    WatcherSignal(WatcherStore store, Handler main, BiConsumer<String, JSONObject> events) {
        this.store = store;
        this.main = main;
        this.events = events;
    }

    void start() { enabled = true; connect(); }

    void stop() {
        enabled = false;
        ready = false;
        attempts = 0;
        main.removeCallbacks(reconnect);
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
                            attempts = 0;
                            ready = true;
                            WatcherStore.log("Ubuntu kontrol bağlantısı kuruldu.");
                            events.accept("server", WatcherStore.json("online", true));
                        } else events.accept("signal", event);
                    } catch (Exception ignored) {}
                });
            }
            @Override public void onClosing(WebSocket current, int code, String reason) { main.post(() -> disconnected(current, false)); }
            @Override public void onClosed(WebSocket current, int code, String reason) { main.post(() -> disconnected(current, false)); }
            @Override public void onFailure(WebSocket current, Throwable failure, Response response) {
                main.post(() -> disconnected(current, response != null && response.code() == 401));
            }
        });
    }

    private void disconnected(WebSocket current, boolean unauthorized) {
        if (socket != current) return;
        socket = null;
        current.cancel();
        ready = false;
        WatcherStore.log("Ubuntu kontrol bağlantısı koptu.");
        events.accept("server", WatcherStore.json("online", false, "unauthorized", unauthorized));
        if (enabled) main.postDelayed(reconnect, Math.min(60, 2 << Math.min(attempts++, 5)) * 1000L);
    }
}
