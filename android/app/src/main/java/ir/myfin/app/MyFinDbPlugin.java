package ir.myfin.app;

import android.content.SharedPreferences;
import android.database.Cursor;
import android.database.sqlite.SQLiteException;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.UUID;
import net.zetetic.database.DatabaseErrorHandler;
import net.zetetic.database.sqlcipher.SQLiteDatabase;
import net.zetetic.database.sqlcipher.SQLiteStatement;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Native bridge for the encrypted local database.
 *
 * Security rules enforced here:
 *  - SQLCipher is opened only with the passphrase from DbKeyManager.
 *  - The passphrase never goes to JavaScript, storage or logs.
 *  - A corrupted database is never deleted automatically.
 *  - Backup files are encrypted database copies in app-private storage.
 */
@CapacitorPlugin(name = "MyFinDb")
public class MyFinDbPlugin extends Plugin {

    private static final String DB_FILE_NAME = "myfin.db";
    private static final String BACKUP_DIR = "backups";
    private static final String PRE_RESTORE_FILE = "myfin.db.pre-restore";
    private static final String SAFE_FILE_NAME = "[A-Za-z0-9][A-Za-z0-9._-]{0,80}\\.db";

    /** Keep corrupt files for recovery instead of letting SQLite delete them. */
    private static final DatabaseErrorHandler CORRUPTION_HANDLER = (db, exception) -> {
        throw new SQLiteException("Local database is corrupted; the file was kept for recovery");
    };

    private final Object lock = new Object();
    private SQLiteDatabase database;
    private File dbFile;

    @Override
    public void load() {
        System.loadLibrary("sqlcipher");
        dbFile = getContext().getDatabasePath(DB_FILE_NAME);
        File parent = dbFile.getParentFile();
        if (parent != null) {
            parent.mkdirs();
        }
    }

    @PluginMethod
    public void open(PluginCall call) {
        synchronized (lock) {
            try {
                if (!isOpen()) {
                    database = openInternal();
                }
                JSObject result = new JSObject();
                result.put("open", true);
                result.put("encrypted", true);
                call.resolve(result);
            } catch (Exception error) {
                call.reject("Could not open the local database: " + safeMessage(error), "db_open_failed");
            }
        }
    }

    @PluginMethod
    public void close(PluginCall call) {
        synchronized (lock) {
            closeInternal();
            call.resolve();
        }
    }

    @PluginMethod
    public void query(PluginCall call) {
        synchronized (lock) {
            Cursor cursor = null;
            try {
                String sql = requireSql(call);
                Object[] args = readParams(call);
                SQLiteDatabase db = requireOpen();
                cursor = db.rawQuery(sql, args);
                String[] columns = cursor.getColumnNames();
                JSArray rows = new JSArray();
                while (cursor.moveToNext()) {
                    JSObject row = new JSObject();
                    for (int i = 0; i < columns.length; i++) {
                        switch (cursor.getType(i)) {
                            case Cursor.FIELD_TYPE_NULL:
                                row.put(columns[i], JSONObject.NULL);
                                break;
                            case Cursor.FIELD_TYPE_INTEGER:
                                row.put(columns[i], cursor.getLong(i));
                                break;
                            case Cursor.FIELD_TYPE_FLOAT:
                                row.put(columns[i], cursor.getDouble(i));
                                break;
                            case Cursor.FIELD_TYPE_STRING:
                                row.put(columns[i], cursor.getString(i));
                                break;
                            default:
                                throw new IllegalStateException("Unsupported column type: " + columns[i]);
                        }
                    }
                    rows.put(row);
                }
                JSObject result = new JSObject();
                result.put("rows", rows);
                call.resolve(result);
            } catch (Exception error) {
                call.reject("Query failed: " + safeMessage(error), "db_query_failed");
            } finally {
                if (cursor != null) {
                    cursor.close();
                }
            }
        }
    }

    @PluginMethod
    public void execute(PluginCall call) {
        synchronized (lock) {
            try {
                String sql = requireSql(call);
                Object[] args = readParams(call);
                SQLiteDatabase db = requireOpen();
                long changes = runStatement(db, sql, args);
                JSObject result = new JSObject();
                result.put("changes", changes);
                result.put("lastInsertRowId", 0);
                call.resolve(result);
            } catch (Exception error) {
                call.reject("Statement failed: " + safeMessage(error), "db_execute_failed");
            }
        }
    }

    @PluginMethod
    public void transaction(PluginCall call) {
        synchronized (lock) {
            try {
                JSONArray statements = call.getArray("statements");
                if (statements == null) {
                    throw new IllegalArgumentException("statements is required");
                }
                SQLiteDatabase db = requireOpen();
                db.beginTransaction();
                try {
                    for (int i = 0; i < statements.length(); i++) {
                        JSONObject statement = statements.getJSONObject(i);
                        String sql = statement.getString("sql");
                        Object[] args = toBindArgs(statement.optJSONArray("params"));
                        runStatement(db, sql, args);
                    }
                    db.setTransactionSuccessful();
                } finally {
                    db.endTransaction();
                }
                call.resolve();
            } catch (Exception error) {
                call.reject("Transaction failed: " + safeMessage(error), "db_transaction_failed");
            }
        }
    }

    @PluginMethod
    public void backup(PluginCall call) {
        synchronized (lock) {
            File temp = null;
            boolean wasOpen = false;
            try {
                String fileName = safeFileName(call.getString("fileName"));
                File backupDir = backupDir();
                File target = new File(backupDir, fileName);
                File db = requireDbFile();
                wasOpen = isOpen();
                closeInternal();
                temp = new File(backupDir, fileName + ".tmp");
                copyFile(db, temp);
                if (target.exists() && !target.delete()) {
                    throw new IOException("Could not replace the backup file");
                }
                if (!temp.renameTo(target)) {
                    throw new IOException("Could not write the backup file");
                }
                temp = null;
                if (wasOpen) {
                    database = openInternal();
                }
                JSObject result = new JSObject();
                result.put("fileName", fileName);
                result.put("bytes", target.length());
                call.resolve(result);
            } catch (Exception error) {
                if (temp != null && temp.exists()) {
                    temp.delete();
                }
                if (wasOpen && !isOpen()) {
                    try {
                        database = openInternal();
                    } catch (Exception ignored) {
                    }
                }
                call.reject("Backup failed: " + safeMessage(error), "db_backup_failed");
            }
        }
    }

    @PluginMethod
    public void restore(PluginCall call) {
        synchronized (lock) {
            boolean wasOpen = false;
            File temp = null;
            File preRestore = null;
            try {
                String fileName = safeFileName(call.getString("fileName"));
                File source = new File(backupDir(), fileName);
                if (!source.isFile()) {
                    throw new IOException("Backup file not found: " + fileName);
                }
                verifyBackupFile(source);
                File db = requireDbFile();
                wasOpen = isOpen();
                closeInternal();
                removeSidecars(db);
                preRestore = new File(db.getParentFile(), PRE_RESTORE_FILE);
                if (preRestore.exists() && !preRestore.delete()) {
                    throw new IOException("Could not replace the previous safety copy");
                }
                if (db.exists() && !db.renameTo(preRestore)) {
                    throw new IOException("Could not prepare the database file");
                }
                temp = new File(db.getParentFile(), DB_FILE_NAME + ".restore.tmp");
                copyFile(source, temp);
                if (!temp.renameTo(db)) {
                    throw new IOException("Could not install the backup");
                }
                temp = null;
                try {
                    if (wasOpen) {
                        database = openInternal();
                    }
                } catch (Exception openError) {
                    closeInternal();
                    if (db.exists()) {
                        db.delete();
                    }
                    if (preRestore.exists()) {
                        preRestore.renameTo(db);
                    }
                    preRestore = null;
                    if (wasOpen) {
                        database = openInternal();
                    }
                    throw openError;
                }
                call.resolve();
            } catch (Exception error) {
                if (temp != null && temp.exists()) {
                    temp.delete();
                }
                if (wasOpen && !isOpen()) {
                    try {
                        database = openInternal();
                    } catch (Exception ignored) {
                    }
                }
                call.reject("Restore failed: " + safeMessage(error), "db_restore_failed");
            }
        }
    }

    @PluginMethod
    public void listBackups(PluginCall call) {
        synchronized (lock) {
            try {
                File dir = backupDir();
                File[] files = dir.listFiles((d, name) -> isSafeBackupFileName(name));
                JSArray items = new JSArray();
                if (files != null) {
                    java.util.Arrays.sort(files, (a, b) -> Long.compare(b.lastModified(), a.lastModified()));
                    for (File f : files) {
                        JSObject item = new JSObject();
                        item.put("fileName", f.getName());
                        item.put("bytes", f.length());
                        item.put("modifiedAt", f.lastModified());
                        items.put(item);
                    }
                }
                JSObject result = new JSObject();
                result.put("files", items);
                call.resolve(result);
            } catch (Exception error) {
                call.reject("Could not list backups: " + safeMessage(error), "db_backup_list_failed");
            }
        }
    }

    @PluginMethod
    public void status(PluginCall call) {
        synchronized (lock) {
            JSObject result = new JSObject();
            result.put("open", isOpen());
            result.put("encrypted", true);
            result.put("fileName", DB_FILE_NAME);
            int version = 0;
            if (isOpen()) {
                Cursor cursor = null;
                try {
                    cursor = database.rawQuery("PRAGMA user_version", null);
                    if (cursor.moveToFirst()) {
                        version = cursor.getInt(0);
                    }
                } catch (Exception ignored) {
                } finally {
                    if (cursor != null) {
                        cursor.close();
                    }
                }
            }
            result.put("schemaVersion", version);
            call.resolve(result);
        }
    }

    @PluginMethod
    public void getDeviceId(PluginCall call) {
        try {
            String androidId = Settings.Secure.getString(
                getContext().getContentResolver(),
                Settings.Secure.ANDROID_ID
            );
            String packageName = getContext().getPackageName();
            if (androidId != null && !androidId.trim().isEmpty()) {
                JSObject result = new JSObject();
                result.put("deviceId", formatDeviceId(packageName + ":" + androidId.trim()));
                call.resolve(result);
                return;
            }

            SharedPreferences prefs = getContext().getSharedPreferences("myfin_device_id", 0);
            String stored = prefs.getString("device_id", null);
            if (stored == null || stored.isEmpty()) {
                stored = formatDeviceId(packageName + ":" + UUID.randomUUID());
                prefs.edit().putString("device_id", stored).apply();
            }
            JSObject result = new JSObject();
            result.put("deviceId", stored);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Could not resolve device ID: " + safeMessage(error), "device_id_failed");
        }
    }

    @PluginMethod
    public void setSecureItem(PluginCall call) {
        synchronized (lock) {
            try {
                String key = call.getString("key");
                String value = call.getString("value");
                if (!SecureStorageManager.isValidKey(key)) {
                    call.reject("Invalid secure storage key", "secure_invalid_key");
                    return;
                }
                SecureStorageManager.setItem(getContext(), key, value);
                call.resolve();
            } catch (Exception error) {
                call.reject("Could not store secure item: " + safeMessage(error), "secure_write_failed");
            }
        }
    }

    @PluginMethod
    public void getSecureItem(PluginCall call) {
        synchronized (lock) {
            try {
                String key = call.getString("key");
                if (!SecureStorageManager.isValidKey(key)) {
                    call.reject("Invalid secure storage key", "secure_invalid_key");
                    return;
                }
                String value = SecureStorageManager.getItem(getContext(), key);
                JSObject result = new JSObject();
                result.put("value", value);
                call.resolve(result);
            } catch (Exception error) {
                call.reject("Could not read secure item: " + safeMessage(error), "secure_read_failed");
            }
        }
    }

    @PluginMethod
    public void removeSecureItem(PluginCall call) {
        synchronized (lock) {
            try {
                String key = call.getString("key");
                if (!SecureStorageManager.isValidKey(key)) {
                    call.reject("Invalid secure storage key", "secure_invalid_key");
                    return;
                }
                SecureStorageManager.removeItem(getContext(), key);
                call.resolve();
            } catch (Exception error) {
                call.reject("Could not remove secure item: " + safeMessage(error), "secure_remove_failed");
            }
        }
    }

    @PluginMethod
    public void clearSecureNamespace(PluginCall call) {
        synchronized (lock) {
            try {
                String prefix = call.getString("prefix");
                if (!SecureStorageManager.isValidPrefix(prefix)) {
                    call.reject("Invalid secure storage prefix", "secure_invalid_prefix");
                    return;
                }
                int removed = SecureStorageManager.clearNamespace(getContext(), prefix);
                JSObject result = new JSObject();
                result.put("removed", removed);
                call.resolve(result);
            } catch (Exception error) {
                call.reject("Could not clear secure namespace: " + safeMessage(error), "secure_clear_failed");
            }
        }
    }

    static String formatDeviceId(String rawSeed) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(rawSeed.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder("MYFIN-ANDROID-");
            for (int i = 0; i < 16; i++) {
                hex.append(String.format("%02X", hash[i]));
            }
            return hex.toString();
        } catch (Exception ignored) {
            return "MYFIN-ANDROID-FALLBACK";
        }
    }

    @Override
    protected void handleOnPause() {
        synchronized (lock) {
            if (isOpen()) {
                Cursor cursor = null;
                try {
                    // Flush SQLite WAL pages safely before OS background suspension.
                    cursor = database.rawQuery("PRAGMA wal_checkpoint(PASSIVE)", null);
                    if (cursor.moveToFirst()) {
                        cursor.getInt(0);
                    }
                } catch (Exception ignored) {
                } finally {
                    if (cursor != null) {
                        cursor.close();
                    }
                }
            }
        }
        super.handleOnPause();
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        synchronized (lock) {
            if (isOpen()) {
                Cursor cursor = null;
                try {
                    cursor = database.rawQuery("SELECT 1", null);
                    cursor.moveToFirst();
                } catch (Exception ignored) {
                } finally {
                    if (cursor != null) {
                        cursor.close();
                    }
                }
            }
        }
    }

    @Override
    protected void handleOnDestroy() {
        synchronized (lock) {
            closeInternal();
        }
        super.handleOnDestroy();
    }

    private SQLiteDatabase openInternal() throws Exception {
        String passphrase = DbKeyManager.getOrCreatePassphrase(getContext());
        SQLiteDatabase db = SQLiteDatabase.openOrCreateDatabase(
            requireDbFile(),
            passphrase,
            null,
            CORRUPTION_HANDLER,
            null
        );
        try {
            db.setForeignKeyConstraintsEnabled(true);
            try {
                db.enableWriteAheadLogging();
            } catch (Exception ignored) {
            }
            Cursor cipher = db.rawQuery("PRAGMA cipher_version", null);
            try {
                if (!cipher.moveToFirst() || cipher.getString(0) == null || cipher.getString(0).isEmpty()) {
                    throw new SQLiteException("SQLCipher is not active");
                }
            } finally {
                cipher.close();
            }
            // Touch the schema so a wrong key fails immediately.
            Cursor check = db.rawQuery("SELECT count(*) FROM sqlite_master", null);
            check.close();
        } catch (Exception error) {
            try {
                db.close();
            } catch (Exception ignored) {
            }
            throw error;
        }
        return db;
    }

    private void verifyBackupFile(File source) throws Exception {
        String passphrase = DbKeyManager.getOrCreatePassphrase(getContext());
        SQLiteDatabase check = SQLiteDatabase.openDatabase(
            source.getAbsolutePath(),
            passphrase,
            null,
            SQLiteDatabase.OPEN_READONLY,
            CORRUPTION_HANDLER,
            null
        );
        try {
            Cursor cursor = check.rawQuery("PRAGMA integrity_check", null);
            try {
                if (!cursor.moveToFirst() || !"ok".equalsIgnoreCase(cursor.getString(0))) {
                    throw new IOException("Backup integrity check failed");
                }
            } finally {
                cursor.close();
            }
        } finally {
            check.close();
        }
    }

    private void closeInternal() {
        if (database != null) {
            try {
                if (database.isOpen()) {
                    database.close();
                }
            } finally {
                database = null;
            }
        }
    }

    private boolean isOpen() {
        return database != null && database.isOpen();
    }

    private SQLiteDatabase requireOpen() {
        if (!isOpen()) {
            throw new IllegalStateException("Database is not open");
        }
        return database;
    }

    private File requireDbFile() throws IOException {
        if (dbFile == null) {
            throw new IllegalStateException("Database is not initialized");
        }
        File parent = dbFile.getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs()) {
            throw new IOException("Could not create the database folder");
        }
        return dbFile;
    }

    private File backupDir() throws IOException {
        File dir = new File(getContext().getFilesDir(), BACKUP_DIR);
        if (!dir.exists() && !dir.mkdirs()) {
            throw new IOException("Could not create the backup folder");
        }
        return dir;
    }

    static boolean isSafeBackupFileName(String fileName) {
        return fileName != null && !fileName.contains("..") && fileName.matches(SAFE_FILE_NAME);
    }

    private String safeFileName(String fileName) {
        if (!isSafeBackupFileName(fileName)) {
            throw new IllegalArgumentException("Invalid backup file name");
        }
        return fileName;
    }

    private static void removeSidecars(File db) {
        for (String suffix : new String[] { "-wal", "-shm", "-journal" }) {
            File sidecar = new File(db.getParentFile(), db.getName() + suffix);
            if (sidecar.exists()) {
                sidecar.delete();
            }
        }
    }

    private static void copyFile(File source, File target) throws IOException {
        try (
            InputStream in = new FileInputStream(source);
            FileOutputStream out = new FileOutputStream(target)
        ) {
            byte[] buffer = new byte[64 * 1024];
            int read;
            while ((read = in.read(buffer)) != -1) {
                out.write(buffer, 0, read);
            }
            out.flush();
            out.getFD().sync();
        }
    }

    private String requireSql(PluginCall call) {
        String sql = call.getString("sql");
        if (sql == null || sql.trim().isEmpty()) {
            throw new IllegalArgumentException("sql is required");
        }
        return sql;
    }

    private Object[] readParams(PluginCall call) throws JSONException {
        return toBindArgs(call.getArray("params"));
    }

    private Object[] toBindArgs(JSONArray params) throws JSONException {
        if (params == null) {
            return new Object[0];
        }
        Object[] args = new Object[params.length()];
        for (int i = 0; i < params.length(); i++) {
            if (params.isNull(i)) {
                args[i] = null;
                continue;
            }
            Object value = params.get(i);
            if (value instanceof Integer) {
                args[i] = ((Integer) value).longValue();
            } else if (value instanceof Long || value instanceof Double || value instanceof String) {
                args[i] = value;
            } else {
                throw new JSONException("Unsupported parameter type at index " + i);
            }
        }
        return args;
    }

    private long runStatement(SQLiteDatabase db, String sql, Object[] args) throws Exception {
        if (args.length == 0) {
            db.execSQL(sql);
            return 0;
        }
        SQLiteStatement statement = db.compileStatement(sql);
        try {
            for (int i = 0; i < args.length; i++) {
                Object value = args[i];
                int index = i + 1;
                if (value == null) {
                    statement.bindNull(index);
                } else if (value instanceof Long) {
                    statement.bindLong(index, (Long) value);
                } else if (value instanceof Double) {
                    statement.bindDouble(index, (Double) value);
                } else if (value instanceof String) {
                    statement.bindString(index, (String) value);
                } else {
                    throw new IllegalArgumentException("Unsupported parameter at index " + i);
                }
            }
            return statement.executeUpdateDelete();
        } finally {
            statement.close();
        }
    }

    private static String safeMessage(Throwable error) {
        String message = error.getMessage();
        return message == null || message.isEmpty() ? error.getClass().getSimpleName() : message;
    }
}
