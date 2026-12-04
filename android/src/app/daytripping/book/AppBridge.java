package app.daytripping.book;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.IOException;
import java.io.OutputStream;

/**
 * Exposed to the page as window.DaytrippingApp: what a WebView cannot do by itself.
 *  - Files: the page hands a generated PDF over in pieces and this class writes it to the Downloads folder
 *    through MediaStore (no storage permission needed on Android 10 and later).
 *  - Photos: the phone's photo picker and camera (see MainActivity and PhotoIntake).
 *  - Location: whether it is allowed and switched on, and the settings screens to fix either.
 *  - Small things: open Waze or Google Maps, copy or share a text, the app's version.
 *
 * Every method answers with a short string: "ok" / "ok:name" or "err:reason" (or JSON where noted).
 */
final class AppBridge {
    private final MainActivity activity;
    private Uri pending;      // file being written
    private OutputStream out;
    private Uri lastSaved;    // most recent finished file
    private String lastMime;
    private String pendingMime;

    AppBridge(MainActivity activity) {
        this.activity = activity;
    }

    /* ───────────── photos ───────────── */

    @JavascriptInterface
    public String pickPhotos(final String day) {
        activity.runOnUiThread(new Runnable() {
            @Override public void run() { activity.pickPhotos(day); }
        });
        return "ok";
    }

    @JavascriptInterface
    public String takePhoto(final String day) {
        if (!activity.cameraAvailable()) return "err:nocamera";
        activity.runOnUiThread(new Runnable() {
            @Override public void run() { activity.takePhoto(day); }
        });
        return "ok";
    }

    @JavascriptInterface
    public String cameraAvailable() {
        return activity.cameraAvailable() ? "true" : "false";
    }

    /** JSON: {"items":[{id, day, w, h, name}, …]}, each one served at /__incoming/ID.jpg. */
    @JavascriptInterface
    public String pendingPhotos() {
        return PhotoIntake.pendingJson(activity.getApplicationContext());
    }

    @JavascriptInterface
    public String ackPhoto(String id) {
        return PhotoIntake.ack(activity.getApplicationContext(), id) ? "ok" : "err:id";
    }

    /* ───────────── location ───────────── */

    /** JSON: {"permission":"granted"|"denied"|"ask", "precise":bool, "enabled":bool}. */
    @JavascriptInterface
    public String locationStatus() {
        try {
            boolean fine = activity.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
            boolean coarse = activity.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
            String permission = fine || coarse ? "granted"
                    : activity.shouldShowRequestPermissionRationale(Manifest.permission.ACCESS_FINE_LOCATION) ? "denied" : "ask";
            LocationManager lm = (LocationManager) activity.getSystemService(Context.LOCATION_SERVICE);
            boolean enabled = lm == null || lm.isLocationEnabled();
            return new JSONObject().put("permission", permission).put("precise", fine).put("enabled", enabled).toString();
        } catch (Exception unknown) {
            return "{}";
        }
    }

    @JavascriptInterface
    public void openAppSettings() {
        start(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", activity.getPackageName(), null)), null);
    }

    @JavascriptInterface
    public void openLocationSettings() {
        start(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS), null);
    }

    /* ───────────── small things ───────────── */

    /** Opens a navigation app: first its own address (waze://…, google.navigation:…), else the web address. */
    @JavascriptInterface
    public String openExternal(String appUrl, String webUrl) {
        final Uri app = safeUri(appUrl, "waze", "google.navigation", "geo");
        final Uri site = safeUri(webUrl, "https");
        if (app == null && site == null) return "err:url";
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                if (app != null) {
                    try {
                        activity.startActivity(new Intent(Intent.ACTION_VIEW, app).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                        return;
                    } catch (ActivityNotFoundException notInstalled) {
                        // the web address below opens the app too when it is installed, or the browser
                    }
                }
                if (site != null) start(new Intent(Intent.ACTION_VIEW, site).addCategory(Intent.CATEGORY_BROWSABLE), null);
            }
        });
        return "ok";
    }

    private static Uri safeUri(String text, String... schemes) {
        if (text == null || text.length() > 2000) return null;
        Uri uri = Uri.parse(text);
        for (String s : schemes) if (s.equalsIgnoreCase(uri.getScheme())) return uri;
        return null;
    }

    @JavascriptInterface
    public void copyText(final String text) {
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                ClipboardManager cb = (ClipboardManager) activity.getSystemService(Context.CLIPBOARD_SERVICE);
                if (cb != null) cb.setPrimaryClip(ClipData.newPlainText("Daytripping", text == null ? "" : text));
            }
        });
    }

    @JavascriptInterface
    public void shareText(String title, String text) {
        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType("text/plain");
        send.putExtra(Intent.EXTRA_SUBJECT, title == null ? "Daytripping" : title);
        send.putExtra(Intent.EXTRA_TEXT, text == null ? "" : text);
        start(Intent.createChooser(send, title == null ? "Daytripping" : title), null);
    }

    @JavascriptInterface
    public String appVersion() {
        String webView = "";
        try {
            PackageInfo wv = WebView.getCurrentWebViewPackage();
            if (wv != null) webView = " · WebView " + wv.versionName;
        } catch (Exception unknown) {
            // the version of the page engine is a detail
        }
        try {
            PackageInfo info = activity.getPackageManager().getPackageInfo(activity.getPackageName(), 0);
            return info.versionName + " (" + info.getLongVersionCode() + ")" + webView;
        } catch (Exception unknown) {
            return "?" + webView;
        }
    }

    private void start(final Intent intent, final Integer failMessage) {
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                try {
                    activity.startActivity(intent);
                } catch (ActivityNotFoundException none) {
                    if (failMessage != null) Toast.makeText(activity, failMessage, Toast.LENGTH_LONG).show();
                }
            }
        });
    }

    /* ───────────── files (the PDF booklet) ───────────── */

    private static String cleanName(String name) {
        String n = name == null ? "" : name.replaceAll("[^A-Za-z0-9._-]", "_");
        return n.isEmpty() ? "daytripping.pdf" : n;
    }

    @JavascriptInterface
    public synchronized String begin(String name, String mime) {
        abandon();
        try {
            ContentResolver resolver = activity.getContentResolver();
            String type = (mime == null || mime.isEmpty()) ? "application/pdf" : mime;
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, cleanName(name));
            values.put(MediaStore.MediaColumns.MIME_TYPE, type);
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
            values.put(MediaStore.MediaColumns.IS_PENDING, 1);
            Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) return "err:insert";
            OutputStream stream = resolver.openOutputStream(uri);
            if (stream == null) {
                resolver.delete(uri, null, null);
                return "err:open";
            }
            pending = uri;
            pendingMime = type;
            out = stream;
            return "ok";
        } catch (Exception e) {
            abandon();
            return "err:" + e.getClass().getSimpleName();
        }
    }

    @JavascriptInterface
    public synchronized String chunk(String base64) {
        if (out == null) return "err:not-started";
        try {
            out.write(Base64.decode(base64, Base64.NO_WRAP));
            return "ok";
        } catch (Exception e) {
            abandon();
            return "err:" + e.getClass().getSimpleName();
        }
    }

    @JavascriptInterface
    public synchronized String end() {
        if (out == null || pending == null) return "err:not-started";
        ContentResolver resolver = activity.getContentResolver();
        try {
            out.flush();
            out.close();
            out = null;
            ContentValues done = new ContentValues();
            done.put(MediaStore.MediaColumns.IS_PENDING, 0);
            resolver.update(pending, done, null, null);
            lastSaved = pending;
            lastMime = pendingMime;
            pending = null;
            String shown = displayName(resolver, lastSaved);
            toast(R.string.saved_to_downloads);
            return "ok:" + shown;
        } catch (Exception e) {
            abandon();
            toast(R.string.save_failed);
            return "err:" + e.getClass().getSimpleName();
        }
    }

    @JavascriptInterface
    public synchronized void cancel() {
        abandon();
    }

    @JavascriptInterface
    public synchronized void open() {
        final Uri uri = lastSaved;
        if (uri == null) return;
        final String mime = lastMime == null ? "application/pdf" : lastMime;
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                Intent view = new Intent(Intent.ACTION_VIEW);
                view.setDataAndType(uri, mime);
                view.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                try {
                    activity.startActivity(view);
                } catch (ActivityNotFoundException none) {
                    Toast.makeText(activity, R.string.no_pdf_viewer, Toast.LENGTH_LONG).show();
                }
            }
        });
    }

    private void abandon() {
        if (out != null) {
            try { out.close(); } catch (IOException ignore) { /* already broken */ }
            out = null;
        }
        if (pending != null) {
            try { activity.getContentResolver().delete(pending, null, null); } catch (Exception ignore) { /* nothing left to clean */ }
            pending = null;
        }
    }

    private static String displayName(ContentResolver resolver, Uri uri) {
        Cursor cursor = null;
        try {
            cursor = resolver.query(uri, new String[] { MediaStore.MediaColumns.DISPLAY_NAME }, null, null, null);
            if (cursor != null && cursor.moveToFirst()) return cursor.getString(0);
        } catch (Exception ignore) {
            // the saved file is fine even when its name cannot be read back
        } finally {
            if (cursor != null) cursor.close();
        }
        return "daytripping-booklet.pdf";
    }

    private void toast(final int message) {
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                Toast.makeText(activity, message, Toast.LENGTH_LONG).show();
            }
        });
    }
}
