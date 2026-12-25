package ir.myfin.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.security.KeyStore;
import java.security.SecureRandom;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Owns the SQLCipher passphrase. The passphrase is random, encrypted with a
 * non-exportable AES-256 key that lives in the Android Keystore, and stored
 * only as ciphertext in app-private preferences. The plain passphrase never
 * leaves this class and is never logged, stored in JavaScript or sent to the
 * WebView.
 */
final class DbKeyManager {

    private static final String ANDROID_KEYSTORE = "AndroidKeyStore";
    private static final String KEY_ALIAS = "myfin.db.passphrase.v1";
    private static final String PREFS_NAME = "myfin_db_key";
    private static final String PREF_IV = "iv_v1";
    private static final String PREF_DATA = "data_v1";
    private static final String TRANSFORMATION = "AES/GCM/NoPadding";
    private static final int GCM_TAG_BITS = 128;
    private static final int PASSPHRASE_BYTES = 32;

    private DbKeyManager() {}

    /** Returns the existing passphrase or creates and stores a new one. */
    static synchronized String getOrCreatePassphrase(Context context) throws Exception {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String storedIv = prefs.getString(PREF_IV, null);
        String storedData = prefs.getString(PREF_DATA, null);

        if (storedIv != null && storedData != null) {
            byte[] iv = Base64.decode(storedIv, Base64.NO_WRAP);
            byte[] data = Base64.decode(storedData, Base64.NO_WRAP);
            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), new GCMParameterSpec(GCM_TAG_BITS, iv));
            return toHex(cipher.doFinal(data));
        }

        byte[] passphrase = new byte[PASSPHRASE_BYTES];
        new SecureRandom().nextBytes(passphrase);

        Cipher cipher = Cipher.getInstance(TRANSFORMATION);
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey());
        byte[] iv = cipher.getIV();
        byte[] data = cipher.doFinal(passphrase);

        boolean saved = prefs
            .edit()
            .putString(PREF_IV, Base64.encodeToString(iv, Base64.NO_WRAP))
            .putString(PREF_DATA, Base64.encodeToString(data, Base64.NO_WRAP))
            .commit();
        if (!saved) {
            throw new IllegalStateException("Could not store the database key material");
        }
        return toHex(passphrase);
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

    private static String toHex(byte[] bytes) {
        StringBuilder builder = new StringBuilder(bytes.length * 2);
        for (byte value : bytes) {
            builder.append(String.format("%02x", value));
        }
        return builder.toString();
    }
}
