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
}
