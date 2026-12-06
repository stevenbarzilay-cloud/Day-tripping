package app.daytripping.book;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.ext.SdkExtensions;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.GeolocationPermissions;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.io.File;
import java.util.ArrayList;
import java.util.List;

/** The Daytripping book in a full-screen WebView. All the book's behaviour lives in the web app (assets/www). */
public class MainActivity extends Activity {
    private static final int REQUEST_FILES = 11;
    private static final int REQUEST_LOCATION = 12;
    private static final int REQUEST_PICK = 14;
    private static final int REQUEST_SHOT = 15;
    private static final int PAPER = 0xFFECE3D0;
    private static final int MAX_PICK = 30;

    /** The activity on screen, so work that finishes in the background reaches the page that is showing now. */
    private static volatile MainActivity current;

    private FrameLayout frame;
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private GeolocationPermissions.Callback geoCallback;
    private String geoOrigin;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        current = this;
        frame = new FrameLayout(this);
        frame.setBackgroundColor(PAPER);
        setContentView(frame);
        startBook();
        final Context app = getApplicationContext();
        final String shot = memory().getString("shot_name", null);
        PhotoIntake.WORKER.execute(new Runnable() {
            @Override public void run() { PhotoIntake.tidy(app, shot); }
        });
    }

    private SharedPreferences memory() {
        return getSharedPreferences("activity", Context.MODE_PRIVATE);
    }

    private void startBook() {
        web = new WebView(this);
        web.setBackgroundColor(PAPER);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        frame.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setGeolocationEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setUserAgentString(settings.getUserAgentString() + " DaytrippingApp/2");

        web.addJavascriptInterface(new AppBridge(this), "DaytrippingApp");
        web.setWebViewClient(new BookClient());
        web.setWebChromeClient(new BookChrome());
        web.loadUrl(AssetServer.START_URL);
    }

    private final class BookClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            return AssetServer.serve(MainActivity.this, request.getUrl());
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (AssetServer.isAppUrl(uri)) return false;
            String scheme = uri.getScheme();
            if ("http".equals(scheme) || "https".equals(scheme) || "mailto".equals(scheme) || "tel".equals(scheme)) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
                } catch (ActivityNotFoundException none) {
                    // nothing on the phone can open it; the book stays where it is
                }
            }
            return true;   // never navigate away from the book itself
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            // The page's process ended (for example the phone ran out of memory). Everything is saved on the
            // device already, so start the book again instead of closing the app.
            Toast.makeText(MainActivity.this, R.string.reloading, Toast.LENGTH_SHORT).show();
            frame.removeView(web);
            web.destroy();
            startBook();
            return true;
        }
    }

    private final class BookChrome extends WebChromeClient {
        @Override
        public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
            if (!AssetServer.isAppOrigin(origin)) {
                callback.invoke(origin, false, false);
            } else if (hasLocationPermission()) {
                callback.invoke(origin, true, false);
            } else {
                if (geoCallback != null) geoCallback.invoke(geoOrigin, false, false);
                geoCallback = callback;
                geoOrigin = origin;
                requestPermissions(new String[] { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }, REQUEST_LOCATION);
            }
        }

        /** A plain file field, if the page ever shows one: the phone's picker, every chosen file returned. */
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = callback;
            try {
                startActivityForResult(params.createIntent(), REQUEST_FILES);
            } catch (ActivityNotFoundException none) {
                fileCallback = null;
                Toast.makeText(MainActivity.this, R.string.no_file_picker, Toast.LENGTH_LONG).show();
                callback.onReceiveValue(null);
            }
            return true;
        }
    }

    boolean hasLocationPermission() {
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        if (requestCode != REQUEST_LOCATION || geoCallback == null) return;
        boolean granted = false;
        for (int i = 0; i < results.length; i++) granted |= results[i] == PackageManager.PERMISSION_GRANTED;
        geoCallback.invoke(geoOrigin, granted, false);
        geoCallback = null;
        geoOrigin = null;
    }

    /* ───────────── Photos: the phone's own picker and camera (asked for by the page through AppBridge) ───────────── */

    /** True when this phone offers the modern photo picker (Android 13, or 11–12 with the picker update). */
    private static boolean hasPhotoPicker() {
        if (Build.VERSION.SDK_INT >= 33) return true;
        if (Build.VERSION.SDK_INT >= 30) {
            try {
                return SdkExtensions.getExtensionVersion(Build.VERSION_CODES.R) >= 2;
            } catch (Throwable unknown) {
                return false;
            }
        }
        return false;
    }

    /** Opens the photo picker; several photos can be chosen at once. Runs on the screen's thread. */
    void pickPhotos(String day) {
        memory().edit().putString("pick_day", day).commit();
        if (hasPhotoPicker()) {
            Intent pick = new Intent(MediaStore.ACTION_PICK_IMAGES);
            pick.setType("image/*");
            int limit = MAX_PICK;
            try {
                limit = Math.min(MAX_PICK, MediaStore.getPickImagesMaxLimit());
            } catch (Throwable older) {
                // keep MAX_PICK, which every picker accepts
            }
            pick.putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, limit);
            try {
                startActivityForResult(pick, REQUEST_PICK);
                return;
            } catch (ActivityNotFoundException none) {
                // fall through to the documents picker
            }
        }
        Intent get = new Intent(Intent.ACTION_GET_CONTENT);
        get.setType("image/*");
        get.addCategory(Intent.CATEGORY_OPENABLE);
        get.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        try {
            startActivityForResult(get, REQUEST_PICK);
        } catch (ActivityNotFoundException none) {
            Toast.makeText(this, R.string.no_file_picker, Toast.LENGTH_LONG).show();
            notifyPage("{\"type\":\"nopicker\"}");
        }
    }

    /** Opens the camera app, which writes the picture into the app's private shots folder. Runs on the screen's thread. */
    void takePhoto(String day) {
        String name = "shot-" + System.currentTimeMillis() + ".jpg";
        Uri uri = ShotProvider.uriFor(name);
        // remembered on disk: Android may close the app while the camera is open
        memory().edit().putString("shot_name", name).putString("shot_day", day).commit();
        Intent shot = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
        shot.putExtra(MediaStore.EXTRA_OUTPUT, uri);
        shot.setClipData(ClipData.newRawUri("", uri));
        shot.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            startActivityForResult(shot, REQUEST_SHOT);
        } catch (ActivityNotFoundException | SecurityException none) {
            memory().edit().remove("shot_name").remove("shot_day").commit();
            notifyPage("{\"type\":\"nocamera\"}");
        }
    }

    boolean cameraAvailable() {
        PackageManager pm = getPackageManager();
        return pm.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)
                && new Intent(MediaStore.ACTION_IMAGE_CAPTURE).resolveActivity(pm) != null;
    }

    private void finishShot(int resultCode) {
        SharedPreferences m = memory();
        String name = m.getString("shot_name", null), day = m.getString("shot_day", "");
        m.edit().remove("shot_name").remove("shot_day").commit();
        if (!ShotProvider.validName(name)) return;
        File file = new File(ShotProvider.dir(this), name);
        if (resultCode != RESULT_OK || !file.isFile() || file.length() == 0) {
            file.delete();
            notifyPage("{\"type\":\"cancelled\"}");
            return;
        }
        List<PhotoIntake.Source> sources = new ArrayList<PhotoIntake.Source>();
        List<String> names = new ArrayList<String>();
        sources.add(PhotoIntake.fromFile(file));
        names.add(name);
        prepareInBackground(sources, names, day, file);
    }

    private void finishPick(int resultCode, Intent data) {
        String day = memory().getString("pick_day", "");
        List<Uri> uris = new ArrayList<Uri>();
        if (resultCode == RESULT_OK && data != null) {
            ClipData clip = data.getClipData();   // several photos arrive here, not in getData()
            if (clip != null) {
                for (int i = 0; i < clip.getItemCount(); i++) {
                    Uri u = clip.getItemAt(i).getUri();
                    if (u != null && !uris.contains(u)) uris.add(u);
                }
            }
            if (uris.isEmpty() && data.getData() != null) uris.add(data.getData());
        }
        if (uris.isEmpty()) {
            notifyPage("{\"type\":\"cancelled\"}");
            return;
        }
        List<PhotoIntake.Source> sources = new ArrayList<PhotoIntake.Source>();
        List<String> names = new ArrayList<String>();
        for (Uri u : uris) {
            sources.add(PhotoIntake.fromUri(getContentResolver(), u));
            names.add(displayName(u));
        }
        prepareInBackground(sources, names, day, null);
    }

    private String displayName(Uri uri) {
        Cursor c = null;
        try {
            c = getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null);
            if (c != null && c.moveToFirst() && c.getString(0) != null) return c.getString(0);
        } catch (Exception unknown) {
            // a name is a nicety
        } finally {
            if (c != null) c.close();
        }
        return "photo.jpg";
    }

    private void prepareInBackground(final List<PhotoIntake.Source> sources, final List<String> names, final String day, final File done) {
        final Context app = getApplicationContext();
        final int total = sources.size();
        notifyPage("{\"type\":\"busy\",\"done\":0,\"total\":" + total + "}");
        PhotoIntake.WORKER.execute(new Runnable() {
            @Override public void run() {
                int failed = 0;
                for (int i = 0; i < total; i++) {
                    long writtenAt = done != null ? done.lastModified() : 0L;   // a photo just taken: when the camera wrote it
                    if (PhotoIntake.prepare(app, sources.get(i), day, names.get(i), writtenAt) == null) failed++;
                    if (i + 1 < total) notifyCurrent("{\"type\":\"busy\",\"done\":" + (i + 1) + ",\"total\":" + total + "}");
                }
                if (done != null) done.delete();
                notifyCurrent("{\"type\":\"ready\",\"failed\":" + failed + "}");
            }
        });
    }

    /** Tells the page (window.dtNativePhotos) how the photos are doing. Safe from any thread. */
    void notifyPage(final String json) {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                if (web != null && !isDestroyed()) web.evaluateJavascript("window.dtNativePhotos&&window.dtNativePhotos(" + json + ")", null);
            }
        });
    }

    private static void notifyCurrent(String json) {
        MainActivity a = current;
        if (a != null) a.notifyPage(json);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQUEST_SHOT) { finishShot(resultCode); return; }
        if (requestCode == REQUEST_PICK) { finishPick(resultCode, data); return; }
        if (requestCode != REQUEST_FILES) {
            super.onActivityResult(requestCode, resultCode, data);
            return;
        }
        if (fileCallback == null) return;
        Uri[] picked = null;
        if (resultCode == RESULT_OK && data != null) {
            List<Uri> uris = new ArrayList<Uri>();
            ClipData clip = data.getClipData();
            if (clip != null) for (int i = 0; i < clip.getItemCount(); i++) if (clip.getItemAt(i).getUri() != null) uris.add(clip.getItemAt(i).getUri());
            if (uris.isEmpty() && data.getData() != null) uris.add(data.getData());
            if (!uris.isEmpty()) picked = uris.toArray(new Uri[0]);
        }
        fileCallback.onReceiveValue(picked);
        fileCallback = null;
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        // The book decides first (it closes an open dialog); otherwise the app closes like any other.
        web.evaluateJavascript("(function(){return !!(window.dtBack && window.dtBack());})()", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String handled) {
                if (!"true".equals(handled)) finish();
            }
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        current = this;
        web.onResume();
    }

    @Override
    protected void onPause() {
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (current == this) current = null;
        if (fileCallback != null) { fileCallback.onReceiveValue(null); fileCallback = null; }
        frame.removeView(web);
        web.destroy();
        web = null;
        super.onDestroy();
    }
}
