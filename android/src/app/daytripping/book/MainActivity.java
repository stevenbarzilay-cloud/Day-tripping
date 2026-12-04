package app.daytripping.book;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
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

import java.io.IOException;
import java.io.InputStream;

/** The Daytripping book in a full-screen WebView. All the book's behaviour lives in the web app (assets/www). */
public class MainActivity extends Activity {
    private static final int REQUEST_FILES = 11;
    private static final int REQUEST_LOCATION = 12;
    private static final int REQUEST_CAMERA = 13;
    private static final int PAPER = 0xFFECE3D0;

    private FrameLayout frame;
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private GeolocationPermissions.Callback geoCallback;
    private String geoOrigin;
    private Uri cameraUri;   // the picture being taken (kept hidden by MediaStore until the camera finishes)

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        frame = new FrameLayout(this);
        frame.setBackgroundColor(PAPER);
        setContentView(frame);
        startBook();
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
        settings.setUserAgentString(settings.getUserAgentString() + " DaytrippingApp/1");

        web.addJavascriptInterface(new AppBridge(this), "DaytrippingApp");
        web.setWebViewClient(new BookClient());
        web.setWebChromeClient(new BookChrome());
        web.loadUrl(AssetServer.START_URL);
    }

    private final class BookClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            return AssetServer.serve(getAssets(), request.getUrl());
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

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = callback;
            // <input capture> means "take a picture now": open the camera app; if that is impossible fall back to the picker
            if (params.isCaptureEnabled() && startCamera()) return true;
            try {
                startActivityForResult(params.createIntent(), REQUEST_FILES);
                return true;
            } catch (ActivityNotFoundException none) {
                fileCallback = null;
                Toast.makeText(MainActivity.this, R.string.no_file_picker, Toast.LENGTH_LONG).show();
                callback.onReceiveValue(null);
                return true;
            }
        }
    }

    /** Opens the camera app; the photo is written to Pictures/Daytripping (no permission needed on Android 10+). */
    private boolean startCamera() {
        try {
            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, "daytripping-" + System.currentTimeMillis() + ".jpg");
            values.put(MediaStore.MediaColumns.MIME_TYPE, "image/jpeg");
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Daytripping");
            values.put(MediaStore.MediaColumns.IS_PENDING, 1);
            Uri uri = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
            if (uri == null) return false;
            cameraUri = uri;
            Intent shot = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            shot.putExtra(MediaStore.EXTRA_OUTPUT, uri);
            shot.setClipData(ClipData.newRawUri("", uri));
            shot.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivityForResult(shot, REQUEST_CAMERA);
            return true;
        } catch (Exception noCamera) {
            discardCameraPicture();
            return false;
        }
    }

    private void discardCameraPicture() {
        if (cameraUri == null) return;
        try { getContentResolver().delete(cameraUri, null, null); } catch (Exception ignore) { /* nothing left to remove */ }
        cameraUri = null;
    }

    /** True when the camera really wrote a picture; it is then released from MediaStore's hidden state. */
    private boolean keepCameraPicture(Uri uri) {
        InputStream in = null;
        try {
            in = getContentResolver().openInputStream(uri);
            if (in == null || in.read() < 0) return false;
            ContentValues done = new ContentValues();
            done.put(MediaStore.MediaColumns.IS_PENDING, 0);
            getContentResolver().update(uri, done, null, null);
            return true;
        } catch (Exception unreadable) {
            return false;
        } finally {
            if (in != null) { try { in.close(); } catch (IOException ignore) { /* closed anyway */ } }
        }
    }

    private boolean hasLocationPermission() {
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

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQUEST_CAMERA) {
            Uri taken = cameraUri;
            Uri[] result = null;
            if (resultCode == Activity.RESULT_OK && taken != null && keepCameraPicture(taken)) {
                result = new Uri[] { taken };
                cameraUri = null;
            } else {
                discardCameraPicture();
            }
            if (fileCallback != null) { fileCallback.onReceiveValue(result); fileCallback = null; }
            return;
        }
        if (requestCode != REQUEST_FILES) {
            super.onActivityResult(requestCode, resultCode, data);
            return;
        }
        if (fileCallback == null) return;
        Uri[] picked = resultCode == Activity.RESULT_OK ? WebChromeClient.FileChooserParams.parseResult(resultCode, data) : null;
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
        web.onResume();
    }

    @Override
    protected void onPause() {
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (fileCallback != null) { fileCallback.onReceiveValue(null); fileCallback = null; }
        discardCameraPicture();
        frame.removeView(web);
        web.destroy();
        super.onDestroy();
    }
}
