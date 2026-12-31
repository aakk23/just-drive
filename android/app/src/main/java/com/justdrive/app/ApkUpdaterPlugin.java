package com.justdrive.app;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Native Android APK download, SHA-256 verification, and Package Installer launcher.
 * Only allows HTTPS downloads from strictly allowlisted hosts and stores APKs inside
 * app-private cache/apk_updates/ shared via FileProvider content:// URIs.
 */
@CapacitorPlugin(name = "ApkUpdater")
public class ApkUpdaterPlugin extends Plugin {

    private static final String UPDATES_DIR = "apk_updates";
    private static final int CONNECT_TIMEOUT_MS = 15_000;
    private static final int READ_TIMEOUT_MS = 60_000;
    private static final int MANIFEST_READ_TIMEOUT_MS = 15_000;
    private static final int MAX_MANIFEST_BYTES = 64 * 1024;
    private static final int MAX_REDIRECTS = 5;
    private static final long PROGRESS_THROTTLE_MS = 120L;
    private static final int BUFFER_BYTES = 32 * 1024;

    private static final Set<String> ALLOWED_HOSTS = new HashSet<>(Arrays.asList(
        "github.com",
        "objects.githubusercontent.com",
        "release-assets.githubusercontent.com",
        "just-drive-red.vercel.app"
    ));

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final AtomicBoolean cancelled = new AtomicBoolean(false);
    private volatile boolean downloadInFlight = false;

    @PluginMethod
    public void getAppInfo(PluginCall call) {
        try {
            Context ctx = getContext();
            String pkg = ctx.getPackageName();
            PackageManager pm = ctx.getPackageManager();
            PackageInfo info = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                ? pm.getPackageInfo(pkg, PackageManager.PackageInfoFlags.of(0))
                : pm.getPackageInfo(pkg, 0);
            long versionCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? info.getLongVersionCode()
                : info.versionCode;

            JSObject ret = new JSObject();
            ret.put("packageName", pkg);
            ret.put("versionName", info.versionName != null ? info.versionName : "0.0.0");
            ret.put("versionCode", versionCode);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Unable to read installed app version: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void canInstallPackages(PluginCall call) {
        boolean allowed = canRequestPackageInstalls();
        JSObject ret = new JSObject();
        ret.put("allowed", allowed);
        call.resolve(ret);
    }

    @PluginMethod
    public void openInstallPermissionSettings(PluginCall call) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Intent intent = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getContext().getPackageName())
                );
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("Unable to open install permission settings: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        cancelled.set(true);
        JSObject ret = new JSObject();
        ret.put("cancelled", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void cleanupUpdates(PluginCall call) {
        File dir = getUpdatesDir();
        deleteDirectoryContents(dir);
        call.resolve();
    }

    /**
     * Fetches the remote update manifest natively via HttpURLConnection to bypass
     * Android WebView CORS blocks on GitHub Releases redirects while enforcing our
     * strict HTTPS + allowlisted host check on every redirect hop.
     */
    @PluginMethod
    public void fetchManifest(PluginCall call) {
        final String urlStr = call.getString("url", "");
        if (!isAllowedHttpsUrl(urlStr)) {
            call.reject("Manifest URL is not permitted.", "INVALID_URL");
            return;
        }
        executor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                conn = openValidatedConnection(urlStr, "application/json, text/plain, */*", MANIFEST_READ_TIMEOUT_MS);
                int status = conn.getResponseCode();
                if (status < 200 || status >= 300) {
                    call.reject("Update server returned HTTP " + status + ".", "HTTP_ERROR");
                    return;
                }
                byte[] buffer = new byte[4096];
                java.io.ByteArrayOutputStream baos = new java.io.ByteArrayOutputStream();
                int total = 0;
                try (InputStream in = new BufferedInputStream(conn.getInputStream(), 4096)) {
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        total += read;
                        if (total > MAX_MANIFEST_BYTES) {
                            call.reject("Update manifest exceeded maximum allowed size.", "MANIFEST_TOO_LARGE");
                            return;
                        }
                        baos.write(buffer, 0, read);
                    }
                }
                JSObject ret = new JSObject();
                ret.put("statusCode", status);
                ret.put("body", baos.toString("UTF-8"));
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Unable to fetch update manifest: " + e.getMessage(), "NETWORK_ERROR", e);
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        });
    }

    @PluginMethod
    public void downloadAndVerify(PluginCall call) {
        if (downloadInFlight) {
            call.reject("A download is already in progress.", "DOWNLOAD_IN_PROGRESS");
            return;
        }
        final String urlStr = call.getString("url", "");
        final String expectedSha256 = call.getString("expectedSha256", "").toLowerCase(Locale.US).trim();
        final long expectedSize = call.getLong("expectedFileSize", 0L);
        final String rawFileName = call.getString("fileName", "just-drive-update.apk");

        if (!isAllowedHttpsUrl(urlStr)) {
            call.reject("Download URL is not permitted.", "INVALID_URL");
            return;
        }
        if (!expectedSha256.matches("^[a-f0-9]{64}$")) {
            call.reject("Invalid SHA-256 checksum in manifest.", "INVALID_CHECKSUM_FORMAT");
            return;
        }

        final String safeName = sanitizeApkFileName(rawFileName);
        cancelled.set(false);
        downloadInFlight = true;

        executor.execute(() -> {
            File dir = getUpdatesDir();
            if (!dir.exists() && !dir.mkdirs()) {
                downloadInFlight = false;
                call.reject("Unable to create update cache directory.", "STORAGE_ERROR");
                return;
            }
            // Clear stale previous downloads before starting.
            deleteDirectoryContents(dir);

            File partFile = new File(dir, safeName + ".part");
            File targetFile = new File(dir, safeName);
            HttpURLConnection conn = null;

            try {
                if (expectedSize > 0 && dir.getUsableSpace() < expectedSize + (8L * 1024L * 1024L)) {
                    call.reject("Not enough free storage to download this update.", "INSUFFICIENT_STORAGE");
                    return;
                }

                conn = openValidatedConnection(urlStr);
                int status = conn.getResponseCode();
                if (status < 200 || status >= 300) {
                    call.reject("Update server returned HTTP " + status + ".", "HTTP_ERROR");
                    return;
                }

                long contentLength = conn.getContentLengthLong();
                long totalBytes = contentLength > 0 ? contentLength : expectedSize;
                long downloaded = 0L;
                long lastEmit = 0L;

                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                byte[] buffer = new byte[BUFFER_BYTES];

                try (
                    InputStream in = new BufferedInputStream(conn.getInputStream(), BUFFER_BYTES);
                    FileOutputStream out = new FileOutputStream(partFile)
                ) {
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        if (cancelled.get()) {
                            safeDelete(partFile);
                            call.reject("Download cancelled.", "CANCELLED");
                            return;
                        }
                        out.write(buffer, 0, read);
                        digest.update(buffer, 0, read);
                        downloaded += read;

                        long now = System.currentTimeMillis();
                        if (now - lastEmit >= PROGRESS_THROTTLE_MS || (totalBytes > 0 && downloaded >= totalBytes)) {
                            lastEmit = now;
                            emitProgress(downloaded, totalBytes);
                        }
                    }
                    out.getFD().sync();
                }

                if (expectedSize > 0 && downloaded != expectedSize) {
                    safeDelete(partFile);
                    call.reject(
                        "Downloaded file size mismatch (got " + downloaded + ", expected " + expectedSize + ").",
                        "SIZE_MISMATCH"
                    );
                    return;
                }

                String computedSha = bytesToHex(digest.digest());
                if (!computedSha.equals(expectedSha256)) {
                    safeDelete(partFile);
                    call.reject("SHA-256 integrity verification failed. Update rejected.", "CHECKSUM_MISMATCH");
                    return;
                }

                if (targetFile.exists() && !targetFile.delete()) {
                    safeDelete(partFile);
                    call.reject("Unable to replace previous update file.", "STORAGE_ERROR");
                    return;
                }
                if (!partFile.renameTo(targetFile)) {
                    safeDelete(partFile);
                    call.reject("Unable to finalize downloaded APK.", "STORAGE_ERROR");
                    return;
                }

                emitProgress(downloaded, totalBytes > 0 ? totalBytes : downloaded);

                JSObject ret = new JSObject();
                ret.put("filePath", targetFile.getAbsolutePath());
                ret.put("sha256", computedSha);
                ret.put("sizeBytes", downloaded);
                call.resolve(ret);
            } catch (IOException e) {
                safeDelete(partFile);
                if (cancelled.get()) {
                    call.reject("Download cancelled.", "CANCELLED");
                } else {
                    call.reject("Download interrupted: " + e.getMessage(), "NETWORK_ERROR", e);
                }
            } catch (Exception e) {
                safeDelete(partFile);
                call.reject("Update download failed: " + e.getMessage(), "UNKNOWN_ERROR", e);
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
                downloadInFlight = false;
            }
        });
    }

    @PluginMethod
    public void installApk(PluginCall call) {
        final String filePath = call.getString("filePath", "");
        if (filePath.isEmpty()) {
            call.reject("Missing APK file path.", "INVALID_FILE");
            return;
        }
        try {
            File updatesDir = getUpdatesDir().getCanonicalFile();
            File apkFile = new File(filePath).getCanonicalFile();
            if (!apkFile.getPath().startsWith(updatesDir.getPath() + File.separator) || !apkFile.exists()) {
                call.reject("APK file is missing or outside the update cache.", "INVALID_FILE");
                return;
            }

            if (!canRequestPackageInstalls()) {
                JSObject ret = new JSObject();
                ret.put("status", "permission_required");
                call.resolve(ret);
                return;
            }

            // Extra integrity sanity check: file is readable and non-empty.
            if (apkFile.length() <= 0) {
                call.reject("Downloaded APK file is empty.", "INVALID_FILE");
                return;
            }

            String authority = getContext().getPackageName() + ".fileprovider";
            Uri contentUri = FileProvider.getUriForFile(getContext(), authority, apkFile);

            Intent installIntent = new Intent(Intent.ACTION_VIEW);
            installIntent.setDataAndType(contentUri, "application/vnd.android.package-archive");
            installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(installIntent);

            JSObject ret = new JSObject();
            ret.put("status", "installer_launched");
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Unable to launch Android installer: " + e.getMessage(), "INSTALL_ERROR", e);
        }
    }

    private boolean canRequestPackageInstalls() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return true;
        }
        return getContext().getPackageManager().canRequestPackageInstalls();
    }

    private File getUpdatesDir() {
        return new File(getContext().getCacheDir(), UPDATES_DIR);
    }

    private void emitProgress(long downloaded, long total) {
        int pct = total > 0 ? (int) Math.min(100, Math.round((downloaded * 100.0) / total)) : 0;
        JSObject payload = new JSObject();
        payload.put("downloadedBytes", downloaded);
        payload.put("totalBytes", total);
        payload.put("percent", pct);
        notifyListeners("downloadProgress", payload);
    }

    private HttpURLConnection openValidatedConnection(String initialUrl) throws IOException {
        return openValidatedConnection(
            initialUrl,
            "application/vnd.android.package-archive, application/octet-stream",
            READ_TIMEOUT_MS
        );
    }

    private HttpURLConnection openValidatedConnection(
        String initialUrl,
        String acceptHeader,
        int readTimeoutMs
    ) throws IOException {
        String current = initialUrl;
        for (int i = 0; i <= MAX_REDIRECTS; i++) {
            if (!isAllowedHttpsUrl(current)) {
                throw new IOException("Redirect target host is not permitted.");
            }
            HttpURLConnection conn = (HttpURLConnection) new URL(current).openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(readTimeoutMs);
            conn.setRequestProperty("Accept", acceptHeader);
            conn.setRequestProperty("Cache-Control", "no-cache");
            conn.setRequestProperty("User-Agent", "JustDrive-Android-Updater/1.0");
            conn.connect();

            int code = conn.getResponseCode();
            if (code == HttpURLConnection.HTTP_MOVED_PERM
                || code == HttpURLConnection.HTTP_MOVED_TEMP
                || code == HttpURLConnection.HTTP_SEE_OTHER
                || code == 307
                || code == 308) {
                String location = conn.getHeaderField("Location");
                conn.disconnect();
                if (location == null || location.isEmpty()) {
                    throw new IOException("Redirect missing Location header.");
                }
                current = new URL(new URL(current), location).toString();
                continue;
            }
            return conn;
        }
        throw new IOException("Too many redirects while downloading update.");
    }

    private static boolean isAllowedHttpsUrl(String urlStr) {
        if (urlStr == null || urlStr.isEmpty()) {
            return false;
        }
        try {
            URL url = new URL(urlStr);
            if (!"https".equalsIgnoreCase(url.getProtocol())) {
                return false;
            }
            String host = url.getHost();
            return host != null && ALLOWED_HOSTS.contains(host.toLowerCase(Locale.US));
        } catch (Exception e) {
            return false;
        }
    }

    private static String sanitizeApkFileName(String raw) {
        String base = raw == null ? "just-drive-update.apk" : raw.replaceAll("[^a-zA-Z0-9._-]", "_");
        if (!base.endsWith(".apk")) {
            base = base + ".apk";
        }
        if (base.startsWith(".")) {
            base = "update_" + base;
        }
        return base;
    }

    private static void deleteDirectoryContents(File dir) {
        if (dir == null || !dir.exists()) {
            return;
        }
        File[] files = dir.listFiles();
        if (files == null) {
            return;
        }
        for (File f : files) {
            if (f.isFile()) {
                safeDelete(f);
            }
        }
    }

    private static void safeDelete(File file) {
        if (file != null && file.exists()) {
            //noinspection ResultOfMethodCallIgnored
            file.delete();
        }
    }

    private static String bytesToHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format(Locale.US, "%02x", b & 0xff));
        }
        return sb.toString();
    }

    @Override
    protected void handleOnDestroy() {
        cancelled.set(true);
        executor.shutdownNow();
        super.handleOnDestroy();
    }

    // Utility retained for future verification checks of already-downloaded files.
    @SuppressWarnings("unused")
    private static String computeFileSha256(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] buf = new byte[BUFFER_BYTES];
        try (FileInputStream in = new FileInputStream(file)) {
            int n;
            while ((n = in.read(buf)) != -1) {
                digest.update(buf, 0, n);
            }
        }
        return bytesToHex(digest.digest());
    }
}
