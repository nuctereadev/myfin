package ir.myfin.app;

import static org.junit.Assert.*;

import org.junit.Test;

public class MyFinDbSecurityTest {

    @Test
    public void rejectsUnsafeBackupNames() {
        assertFalse(MyFinDbPlugin.isSafeBackupFileName(null));
        assertFalse(MyFinDbPlugin.isSafeBackupFileName(""));
        assertFalse(MyFinDbPlugin.isSafeBackupFileName("../evil.db"));
        assertFalse(MyFinDbPlugin.isSafeBackupFileName("sub/backup.db"));
        assertFalse(MyFinDbPlugin.isSafeBackupFileName(".hidden.db"));
        assertFalse(MyFinDbPlugin.isSafeBackupFileName("backup.sqlite"));
        assertFalse(MyFinDbPlugin.isSafeBackupFileName("backup.db;rm -rf"));
    }

    @Test
    public void acceptsValidBackupNames() {
        assertTrue(MyFinDbPlugin.isSafeBackupFileName("myfin-backup.db"));
        assertTrue(MyFinDbPlugin.isSafeBackupFileName("pre-migration-v1-to-v2-20261225.db"));
        assertTrue(MyFinDbPlugin.isSafeBackupFileName("manual_01.db"));
    }

    @Test
    public void formatsDeterministicDeviceIdWithPrefix() {
        String idA = MyFinDbPlugin.formatDeviceId("ir.myfin.app:abc123");
        String idB = MyFinDbPlugin.formatDeviceId("ir.myfin.app:abc123");
        String idOther = MyFinDbPlugin.formatDeviceId("ir.myfin.app:xyz999");
        assertEquals(idA, idB);
        assertNotEquals(idA, idOther);
        assertTrue(idA.startsWith("MYFIN-ANDROID-"));
        assertEquals(46, idA.length());
    }

    @Test
    public void validatesSecureStorageKeys() {
        assertFalse(SecureStorageManager.isValidKey(null));
        assertFalse(SecureStorageManager.isValidKey(""));
        assertFalse(SecureStorageManager.isValidKey("../secret"));
        assertFalse(SecureStorageManager.isValidKey("key with spaces"));
        assertTrue(SecureStorageManager.isValidKey("myfin:auth:refresh-token.v1"));
        assertTrue(SecureStorageManager.isValidPrefix("myfin:auth:"));
        assertFalse(SecureStorageManager.isValidPrefix("bad/prefix"));
    }

    @Test
    public void encryptsAndBindsSecurePayloadToKeyAad() throws Exception {
        byte[] rawKey = new byte[32];
        byte[] iv = new byte[12];
        for (int i = 0; i < rawKey.length; i++) rawKey[i] = (byte) (i + 7);
        for (int i = 0; i < iv.length; i++) iv[i] = (byte) (i + 19);
        javax.crypto.SecretKey secret = new javax.crypto.spec.SecretKeySpec(rawKey, "AES");

        String slot = "myfin:auth:tokens";
        String plaintext = "{\"refreshToken\":\"mfr1.secret.value\"}";
        String encrypted = SecureStorageManager.encryptPayload(secret, slot, plaintext, iv);
        assertFalse(encrypted.contains("mfr1.secret.value"));
        assertEquals(plaintext, SecureStorageManager.decryptPayload(secret, slot, encrypted));

        // Transplanting ciphertext to another key slot must fail GCM AAD authentication.
        boolean rejectedDifferentSlot = false;
        try {
            SecureStorageManager.decryptPayload(secret, "myfin:license:v2", encrypted);
        } catch (Exception expected) {
            rejectedDifferentSlot = true;
        }
        assertTrue(rejectedDifferentSlot);

        // Tampering with encoded ciphertext must fail authentication.
        String tampered = encrypted.substring(0, encrypted.length() - 2) + "AA";
        boolean rejectedTamper = false;
        try {
            SecureStorageManager.decryptPayload(secret, slot, tampered);
        } catch (Exception expected) {
            rejectedTamper = true;
        }
        assertTrue(rejectedTamper);
    }
}
