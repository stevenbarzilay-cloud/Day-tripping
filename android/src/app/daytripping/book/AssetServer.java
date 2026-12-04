package app.daytripping.book;

import android.content.Context;
import android.content.res.AssetManager;
import android.net.Uri;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Serves the book (the web app's dist/ folder, packed into the APK under assets/www) to the WebView
 * as if it lived on an https site. A real https origin keeps geolocation, storage and the browser's
 * secure-context features working exactly as they do on the hosted version, and nothing is fetched
 * over the network for the book itself.
 *
 * One more address lives here: /__incoming/ID.jpg, a photo the phone has prepared (PhotoIntake) and the
 * page has not stored yet. Only this app's own page can ask for it.
 */
final class AssetServer {
    static final String HOST = "appassets.androidplatform.net";
    static final String ORIGIN = "https://" + HOST;
    static final String START_URL = ORIGIN + "/index.html";
    private static final String ROOT = "www";

    private AssetServer() {}

    static boolean isAppUrl(Uri uri) {
        return uri != null && "https".equals(uri.getScheme()) && HOST.equalsIgnoreCase(uri.getHost());
    }

    static boolean isAppOrigin(String origin) {
        return origin != null && (origin.equals(ORIGIN) || origin.startsWith(ORIGIN + "/"));
    }

    /** Maps a URL path to an asset path, or null when it points outside the book. */
    static String assetPath(String urlPath) {
        if (urlPath == null || urlPath.isEmpty() || urlPath.equals("/")) urlPath = "/index.html";
        if (urlPath.indexOf("..") >= 0 || urlPath.indexOf('\\') >= 0) return null;
        return ROOT + urlPath;
    }

    static final String INCOMING = "/__incoming/";

    /** The photo id in /__incoming/ID.jpg, or null for any other address. */
    static String incomingId(String urlPath) {
        if (urlPath == null || !urlPath.startsWith(INCOMING) || !urlPath.endsWith(".jpg")) return null;
        String id = urlPath.substring(INCOMING.length(), urlPath.length() - 4);
        return PhotoIntake.validId(id) ? id : null;
    }

    static String mimeFor(String path) {
        int dot = path.lastIndexOf('.');
        String ext = dot < 0 ? "" : path.substring(dot + 1).toLowerCase(Locale.ROOT);
        switch (ext) {
            case "html": return "text/html";
            case "js": return "text/javascript";
            case "css": return "text/css";
            case "json": case "webmanifest": return "application/json";
            case "svg": return "image/svg+xml";
            case "png": return "image/png";
            case "jpg": case "jpeg": return "image/jpeg";
            case "webp": return "image/webp";
            case "woff": return "font/woff";
            case "woff2": return "font/woff2";
            case "pdf": return "application/pdf";
            default: return "application/octet-stream";
        }
    }

    private static boolean isText(String mime) {
        return mime.startsWith("text/") || mime.equals("application/json") || mime.equals("image/svg+xml");
    }

    private static Map<String, String> headers() {
        Map<String, String> h = new HashMap<String, String>();
        h.put("Cache-Control", "no-cache");
        h.put("X-Content-Type-Options", "nosniff");
        return h;
    }

    /** Returns null for anything that is not the book itself, so map tiles and routes use the network as usual. */
    static WebResourceResponse serve(Context context, Uri uri) {
        if (!isAppUrl(uri)) return null;
        String id = incomingId(uri.getPath());
        if (id != null) {
            File photo = PhotoIntake.incomingFile(context, id);
            try {
                Map<String, String> h = headers();
                h.put("Cache-Control", "no-store");
                return new WebResourceResponse("image/jpeg", null, 200, "OK", h, new FileInputStream(photo));
            } catch (IOException gone) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", headers(), new ByteArrayInputStream(new byte[0]));
            }
        }
        AssetManager assets = context.getAssets();
        String path = assetPath(uri.getPath());
        if (path != null) {
            try {
                InputStream in = assets.open(path, AssetManager.ACCESS_STREAMING);
                String mime = mimeFor(path);
                return new WebResourceResponse(mime, isText(mime) ? "utf-8" : null, 200, "OK", headers(), in);
            } catch (IOException missing) {
                // falls through to the 404 below
            }
        }
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", headers(),
                new ByteArrayInputStream(new byte[0]));
    }
}
