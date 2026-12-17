package net.camvoryx.watcher;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import org.json.JSONException;
import org.json.JSONObject;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.UUID;

final class WatcherStore {
    private static final String KEY = "camvoryx.watcher.session";
    private static final ArrayDeque<String> LOG = new ArrayDeque<>();
    final SharedPreferences prefs;

    WatcherStore(Context context) { prefs = context.getSharedPreferences("watcher", Context.MODE_PRIVATE); }
    String username() { return prefs.getString("username", ""); }
    String name() { return prefs.getString("name", "Watcher " + android.os.Build.MODEL); }

    String deviceId() {
        String id = prefs.getString("deviceId", "");
        if (id.isEmpty()) {
            id = UUID.randomUUID().toString();
            prefs.edit().putString("deviceId", id).commit();
        }
        return id;
    }

    void signOut() { prefs.edit().remove("session").remove("username").remove("settings").remove("settingsEdit").apply(); }

    static JSONObject settings(JSONObject input) {
        return json("reconnect", input.optBoolean("reconnect", true), "screen", input.optBoolean("screen", false),
                "visibleSeconds", Math.max(5, Math.min(3600, input.optInt("visibleSeconds", 120))),
                "dimSeconds", Math.max(5, Math.min(3600, input.optInt("dimSeconds", 60))));
    }

    JSONObject settings() {
        try { return settings(new JSONObject(prefs.getString("settings", "{}"))); }
        catch (JSONException malformed) { return settings(json()); }
    }

    String pendingEdit() { return prefs.getString("settingsEdit", ""); }

    void saveSettings(JSONObject input, String edit) {
        prefs.edit().putString("settings", settings(input).toString()).putString("settingsEdit", edit).apply();
    }

    private SecretKey key() throws Exception {
        KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
        keys.load(null);
        if (keys.containsAlias(KEY)) return (SecretKey) keys.getKey(KEY, null);
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }

    void login(JSONObject data) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key());
        String sealed = Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP) + "." +
                Base64.encodeToString(cipher.doFinal(data.getString("token").getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
        prefs.edit().putString("session", sealed).putString("username", data.getString("username"))
                .putString("name", data.getString("name")).commit();
    }

    String token() {
        String sealed = prefs.getString("session", "");
        if (sealed.isEmpty()) return "";
        try {
            String[] fields = sealed.split("\\.");
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(fields[0], Base64.NO_WRAP)));
            return new String(cipher.doFinal(Base64.decode(fields[1], Base64.NO_WRAP)), StandardCharsets.UTF_8);
        } catch (Exception error) { return ""; }
    }

    static JSONObject json(Object... entries) {
        JSONObject json = new JSONObject();
        try { for (int i = 0; i < entries.length; i += 2) json.put((String) entries[i], entries[i + 1]); }
        catch (JSONException error) { throw new IllegalArgumentException(error); }
        return json;
    }

    static synchronized void log(String entry) {
        if (LOG.size() == 250) LOG.removeFirst();
        LOG.add(Instant.now() + " " + entry);
        IncidentReports.checkpoint(WatcherStore::logs);
    }

    static synchronized String logs() { return String.join("\n", LOG); }
}
