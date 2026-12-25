package ir.myfin.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Hardware-backed AES-256-GCM key/value storage for Android authentication tokens,
 * device binding metadata, monotonic clock watermark, and signed licenses.
 *
 * Security invariants:
 *  - Uses non-exportable AES-256 key inside AndroidKeyStore ("myfin.auth.storage.v1").
 *  - Binds the storage key name as GCM Additional Authenticated Data (AAD) so ciphertext
 *    cannot be transplanted from one key slot to another.
 *  - Never writes plaintext values to SharedPreferences, localStorage, or logs.
 */
final class SecureStorageManager {

    private static final String ANDROID_KEYSTORE = "AndroidKeyStore";
    private static final String KEY_ALIAS = "myfin.auth.storage.v1";
    private static final String PREFS_NAME = "myfin_secure_vault";
    private static final String TRANSFORMATION = "AES/GCM/NoPadding";
    private static final String PAYLOAD_PREFIX = "v1:";
    private static final int GCM_IV_BYTES = 12;
    private static final int GCM_TAG_BITS = 128;
    private static final String SAFE_KEY_PATTERN = "^[A-Za-z0-9._:-]{1,64}$";

    private SecureStorageManager() {}

    static boolean isValidKey(String key) {
        return key != null && key.matches(SAFE_KEY_PATTERN);
    }

    static boolean isValidPrefix(String prefix) {
        return prefix != null && prefix.matches("^[A-Za-z0-9._:-]{1,48}$");
    }

    static synchronized void setItem(Context context, String key, String value) throws Exception {
        if (!isValidKey(key)) {
            throw new IllegalArgumentException("Invalid secure storage key");
        }
        if (value == null) {
            removeItem(context, key);
            return;
        }
        byte[] iv = new byte[GCM_IV_BYTES];
        new SecureRandom().nextBytes(iv);
        String encoded = encryptPayload(getOrCreateKey(), key, value, iv);
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        boolean ok = prefs.edit().putString(key, encoded).commit();
        if (!ok) {
            throw new IllegalStateException("Could not persist encrypted item");
        }
    }

    static synchronized String getItem(Context context, String key) throws Exception {
        if (!isValidKey(key)) {
            throw new IllegalArgumentException("Invalid secure storage key");
        }
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String encoded = prefs.getString(key, null);
        if (encoded == null || encoded.isEmpty()) {
            return null;
        }
        return decryptPayload(getOrCreateKey(), key, encoded);
    }

    static synchronized void removeItem(Context context, String key) {
        if (!isValidKey(key)) {
            throw new IllegalArgumentException("Invalid secure storage key");
        }
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().remove(key).commit();
    }

    static synchronized int clearNamespace(Context context, String prefix) {
        if (!isValidPrefix(prefix)) {
            throw new IllegalArgumentException("Invalid secure storage namespace prefix");
        }
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        Map<String, ?> all = prefs.getAll();
        List<String> toRemove = new ArrayList<>();
        for (String existingKey : all.keySet()) {
            if (existingKey != null && existingKey.startsWith(prefix)) {
                toRemove.add(existingKey);
            }
        }
        if (toRemove.isEmpty()) {
            return 0;
        }
        SharedPreferences.Editor editor = prefs.edit();
        for (String k : toRemove) {
            editor.remove(k);
        }
        editor.commit();
        return toRemove.size();
    }

    static String encryptPayload(SecretKey secretKey, String storageKey, String plaintext, byte[] iv)
        throws Exception {
        if (!isValidKey(storageKey)) {
            throw new IllegalArgumentException("Invalid secure storage key");
        }
        if (iv == null || iv.length != GCM_IV_BYTES) {
            throw new IllegalArgumentException("AES-GCM requires a 12-byte IV");
        }
        Cipher cipher = Cipher.getInstance(TRANSFORMATION);
        cipher.init(Cipher.ENCRYPT_MODE, secretKey, new GCMParameterSpec(GCM_TAG_BITS, iv));
        cipher.updateAAD(storageKey.getBytes(StandardCharsets.UTF_8));
        byte[] ciphertext = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));
        return (
            PAYLOAD_PREFIX +
            Base64.getEncoder().encodeToString(iv) +
            ":" +
            Base64.getEncoder().encodeToString(ciphertext)
        );
    }

    static String decryptPayload(SecretKey secretKey, String storageKey, String encoded)
        throws Exception {
        if (!isValidKey(storageKey)) {
            throw new IllegalArgumentException("Invalid secure storage key");
        }
        if (encoded == null || !encoded.startsWith(PAYLOAD_PREFIX)) {
            throw new IllegalArgumentException("Malformed secure storage payload");
        }
        String rest = encoded.substring(PAYLOAD_PREFIX.length());
        int split = rest.indexOf(':');
        if (split <= 0 || split >= rest.length() - 1) {
            throw new IllegalArgumentException("Malformed secure storage payload");
        }
        byte[] iv = Base64.getDecoder().decode(rest.substring(0, split));
        byte[] ciphertext = Base64.getDecoder().decode(rest.substring(split + 1));
        Cipher cipher = Cipher.getInstance(TRANSFORMATION);
        cipher.init(Cipher.DECRYPT_MODE, secretKey, new GCMParameterSpec(GCM_TAG_BITS, iv));
        cipher.updateAAD(storageKey.getBytes(StandardCharsets.UTF_8));
        byte[] plaintext = cipher.doFinal(ciphertext);
        return new String(plaintext, StandardCharsets.UTF_8);
    }

    private static SecretKey getOrCreateKey() throws Exception {
        KeyStore keyStore = KeyStore.getInstance(ANDROID_KEYSTORE);
        keyStore.load(null);
        java.security.Key existing = keyStore.getKey(KEY_ALIAS, null);
        if (existing instanceof SecretKey) {
            return (SecretKey) existing;
        }
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE);
        generator.init(
            new KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .setUserAuthenticationRequired(false)
                .build()
        );
        return generator.generateKey();
    }
}
