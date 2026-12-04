package app.daytripping.book;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.widget.Toast;

import java.io.IOException;
import java.io.OutputStream;

/**
 * Exposed to the page as window.DaytrippingApp. A browser can download a generated file by itself;
 * a WebView cannot, so the page hands the PDF over in pieces and this class writes it to the
 * Downloads folder through MediaStore (no storage permission needed on Android 10 and later).
 *
 * Every method answers with a short string: "ok" / "ok:name" or "err:reason".
 */
final class AppBridge {
    private final Activity activity;
    private Uri pending;      // file being written
    private OutputStream out;
    private Uri lastSaved;    // most recent finished file
    private String lastMime;
    private String pendingMime;

    AppBridge(Activity activity) {
        this.activity = activity;
    }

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
