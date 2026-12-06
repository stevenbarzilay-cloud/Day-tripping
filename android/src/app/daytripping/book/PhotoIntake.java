package app.daytripping.book;

import android.content.ContentResolver;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.media.ExifInterface;
import android.net.Uri;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Gets photos ready for the book, away from the screen's thread:
 *  - decodes them (JPEG, PNG, WebP, and HEIC from Android 9 on), reading only as many pixels as needed;
 *  - turns them upright from the camera's EXIF note (the decoder itself ignores it);
 *  - scales the long side to at most 2400 px and writes a plain JPEG, so the camera's hidden details,
 *    the location among them, stay out of the book (only the time it was taken is read, and handed to the page);
 *  - keeps the result in the app's private "incoming" folder and lists it in SharedPreferences.
 * The page takes each listed photo (served at /__incoming/ID.jpg) and only then lets it go with ack().
 * So a photo survives Android closing the app while the camera is open, or the page reloading.
 */
final class PhotoIntake {
    static final int MAX_EDGE = 2400;
    static final int QUALITY = 86;
    private static final int PAPER = 0xFFFBF6E8;
    private static final String PREFS = "photo-intake";
    private static final String KEY_PENDING = "pending";

    /** One photo at a time: a phone has memory for one big picture, not ten. */
    static final ExecutorService WORKER = Executors.newSingleThreadExecutor();

    private PhotoIntake() {}

    /** Something that can be opened more than once (size first, then pixels, then the EXIF note). */
    interface Source {
        InputStream open() throws IOException;
    }

    static Source fromUri(final ContentResolver resolver, final Uri uri) {
        return new Source() {
            @Override public InputStream open() throws IOException {
                InputStream in = resolver.openInputStream(uri);
                if (in == null) throw new FileNotFoundException(String.valueOf(uri));
                return in;
            }
        };
    }

    static Source fromFile(final File file) {
        return new Source() {
            @Override public InputStream open() throws IOException {
                return new FileInputStream(file);
            }
        };
    }

    static boolean validId(String id) {
        return id != null && id.matches("[A-Za-z0-9_-]{1,64}");
    }

    static File incomingDir(Context context) {
        File d = new File(context.getFilesDir(), "incoming");
        if (!d.isDirectory()) d.mkdirs();
        return d;
    }

    static File incomingFile(Context context, String id) {
        return validId(id) ? new File(incomingDir(context), id + ".jpg") : null;
    }

    /** The largest power of two that still leaves the long side at MAX_EDGE or more (cheap, memory-light decoding). */
    static int sampleFor(int width, int height) {
        int sample = 1;
        while (Math.max(width, height) / (sample * 2) >= MAX_EDGE) sample *= 2;
        return sample;
    }

    /** The turn (and mirror) an EXIF orientation value asks for. */
    static Matrix orientationMatrix(int orientation) {
        Matrix m = new Matrix();
        switch (orientation) {
            case ExifInterface.ORIENTATION_FLIP_HORIZONTAL: m.setScale(-1, 1); break;
            case ExifInterface.ORIENTATION_ROTATE_180: m.setRotate(180); break;
            case ExifInterface.ORIENTATION_FLIP_VERTICAL: m.setRotate(180); m.postScale(-1, 1); break;
            case ExifInterface.ORIENTATION_TRANSPOSE: m.setRotate(90); m.postScale(-1, 1); break;
            case ExifInterface.ORIENTATION_ROTATE_90: m.setRotate(90); break;
            case ExifInterface.ORIENTATION_TRANSVERSE: m.setRotate(-90); m.postScale(-1, 1); break;
            case ExifInterface.ORIENTATION_ROTATE_270: m.setRotate(-90); break;
            default: break;
        }
        return m;
    }

    private static final Pattern TAKEN = Pattern.compile("^(\\d{4})[:-](\\d{2})[:-](\\d{2})[ T](\\d{2}):(\\d{2}):(\\d{2})");

    /**
     * "2026:12:05 14:03:22" (EXIF) as "2026-12-05T14:03:22": the camera's own clock, as the family lived that day.
     * Anything else, or a date no camera could have written, is "".
     */
    static String cleanTaken(String s) {
        if (s == null) return "";
        Matcher m = TAKEN.matcher(s.trim());
        if (!m.lookingAt()) return "";
        int y = Integer.parseInt(m.group(1)), mo = Integer.parseInt(m.group(2)), d = Integer.parseInt(m.group(3));
        int h = Integer.parseInt(m.group(4)), mi = Integer.parseInt(m.group(5)), se = Integer.parseInt(m.group(6));
        if (y < 1990 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || se > 59) return "";
        return String.format(Locale.ROOT, "%04d-%02d-%02dT%02d:%02d:%02d", y, mo, d, h, mi, se);
    }

    /**
     * When the picture was taken, from its EXIF note (DateTimeOriginal, else DateTimeDigitized, else DateTime), or "".
     * The page puts each photo in the chapter of that day. Only the time is read: the place stays out of the book.
     */
    static String readTaken(Source source) {
        InputStream in = null;
        try {
            in = source.open();
            ExifInterface exif = new ExifInterface(in);
            for (String tag : new String[] { ExifInterface.TAG_DATETIME_ORIGINAL, ExifInterface.TAG_DATETIME_DIGITIZED, ExifInterface.TAG_DATETIME }) {
                String taken = cleanTaken(exif.getAttribute(tag));
                if (!taken.isEmpty()) return taken;
            }
            return "";
        } catch (Exception | OutOfMemoryError none) {
            return "";   // no note: the page keeps the photo in the chapter it was added to
        } finally {
            closeQuietly(in);
        }
    }

    private static int readOrientation(Source source) {
        InputStream in = null;
        try {
            in = source.open();
            return new ExifInterface(in).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
        } catch (Exception | OutOfMemoryError none) {
            return ExifInterface.ORIENTATION_NORMAL;   // no note: the picture is upright as it is
        } finally {
            closeQuietly(in);
        }
    }

    /**
     * Prepares one picture. Returns its entry ({id, day, w, h, name, and taken when the picture says when it was taken}),
     * already listed as waiting for the page, or null when the file is not a picture this phone can open.
     */
    static JSONObject prepare(Context context, Source source, String day, String name) {
        return prepare(context, source, day, name, 0L);
    }

    /** The same, for a photo just taken: when its camera wrote no time into it, the moment the file was written is used. */
    static JSONObject prepare(Context context, Source source, String day, String name, long writtenAt) {
        Bitmap decoded = null, upright = null, flat = null;
        InputStream in = null;
        File tmp = null;
        try {
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            in = source.open();
            BitmapFactory.decodeStream(in, null, bounds);
            closeQuietly(in); in = null;
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null;

            BitmapFactory.Options options = new BitmapFactory.Options();
            options.inSampleSize = sampleFor(bounds.outWidth, bounds.outHeight);
            options.inPreferredConfig = Bitmap.Config.ARGB_8888;
            in = source.open();
            decoded = BitmapFactory.decodeStream(in, null, options);
            closeQuietly(in); in = null;
            if (decoded == null) return null;

            Matrix m = orientationMatrix(readOrientation(source));
            float scale = Math.min(1f, (float) MAX_EDGE / Math.max(decoded.getWidth(), decoded.getHeight()));
            if (scale < 1f) m.postScale(scale, scale);
            upright = m.isIdentity() ? decoded : Bitmap.createBitmap(decoded, 0, 0, decoded.getWidth(), decoded.getHeight(), m, true);
            if (upright != decoded) { decoded.recycle(); decoded = null; }

            // JPEG has no transparency: a see-through picture is laid on the book's paper, not on black
            Bitmap toWrite = upright;
            if (upright.hasAlpha()) {
                flat = Bitmap.createBitmap(upright.getWidth(), upright.getHeight(), Bitmap.Config.ARGB_8888);
                Canvas canvas = new Canvas(flat);
                canvas.drawColor(PAPER);
                canvas.drawBitmap(upright, 0, 0, new Paint(Paint.FILTER_BITMAP_FLAG));
                toWrite = flat;
            }

            String id = UUID.randomUUID().toString().replace("-", "").substring(0, 20);
            File target = incomingFile(context, id);
            tmp = new File(target.getParentFile(), id + ".part");
            FileOutputStream out = new FileOutputStream(tmp);
            boolean written;
            try {
                written = toWrite.compress(Bitmap.CompressFormat.JPEG, QUALITY, out);
                out.getFD().sync();
            } finally {
                out.close();
            }
            if (!written || !tmp.renameTo(target)) return null;   // the page never sees a half-written file
            tmp = null;

            JSONObject entry = new JSONObject();
            entry.put("id", id);
            entry.put("day", day == null ? "" : day);
            entry.put("w", toWrite.getWidth());
            entry.put("h", toWrite.getHeight());
            entry.put("name", name == null ? "photo.jpg" : name);
            String taken = readTaken(source);
            if (taken.isEmpty() && writtenAt > 0) taken = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.ROOT).format(new Date(writtenAt));
            if (!taken.isEmpty()) entry.put("taken", taken);
            addPending(context, entry);
            return entry;
        } catch (Exception | OutOfMemoryError unreadable) {
            return null;
        } finally {
            closeQuietly(in);
            if (tmp != null) tmp.delete();
            if (flat != null) flat.recycle();
            if (upright != null && upright != decoded) upright.recycle();
            if (decoded != null) decoded.recycle();
        }
    }

    /* ── the list of photos waiting for the page (pure JSON text in and out, so it can be tested on its own) ── */

    static String withAdded(String listJson, JSONObject entry) throws JSONException {
        JSONArray list = parse(listJson);
        list.put(entry);
        return list.toString();
    }

    static String withoutId(String listJson, String id) throws JSONException {
        JSONArray list = parse(listJson), kept = new JSONArray();
        for (int i = 0; i < list.length(); i++) {
            JSONObject e = list.optJSONObject(i);
            if (e != null && !id.equals(e.optString("id"))) kept.put(e);
        }
        return kept.toString();
    }

    static JSONArray parse(String listJson) {
        try {
            return listJson == null || listJson.isEmpty() ? new JSONArray() : new JSONArray(listJson);
        } catch (JSONException broken) {
            return new JSONArray();
        }
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static synchronized void addPending(Context context, JSONObject entry) throws JSONException {
        SharedPreferences p = prefs(context);
        p.edit().putString(KEY_PENDING, withAdded(p.getString(KEY_PENDING, "[]"), entry)).commit();
    }

    /** {"items":[…]} with only the entries whose file is really there. */
    static synchronized String pendingJson(Context context) {
        SharedPreferences p = prefs(context);
        JSONArray list = parse(p.getString(KEY_PENDING, "[]")), alive = new JSONArray();
        for (int i = 0; i < list.length(); i++) {
            JSONObject e = list.optJSONObject(i);
            File f = e == null ? null : incomingFile(context, e.optString("id"));
            if (f != null && f.isFile()) alive.put(e);
        }
        if (alive.length() != list.length()) p.edit().putString(KEY_PENDING, alive.toString()).commit();
        try {
            return new JSONObject().put("items", alive).toString();
        } catch (JSONException impossible) {
            return "{\"items\":[]}";
        }
    }

    /** The page has stored the photo: forget it here. */
    static synchronized boolean ack(Context context, String id) {
        File f = incomingFile(context, id);
        if (f == null) return false;
        f.delete();
        SharedPreferences p = prefs(context);
        try {
            p.edit().putString(KEY_PENDING, withoutId(p.getString(KEY_PENDING, "[]"), id)).commit();
        } catch (JSONException broken) {
            p.edit().putString(KEY_PENDING, "[]").commit();
        }
        return true;
    }

    /** Leftovers from an interrupted run: unlisted files in "incoming", and camera files nobody is waiting for. */
    static synchronized void tidy(Context context, String shotInProgress) {
        JSONArray list = parse(prefs(context).getString(KEY_PENDING, "[]"));
        StringBuilder listed = new StringBuilder("|");
        for (int i = 0; i < list.length(); i++) {
            JSONObject e = list.optJSONObject(i);
            if (e != null) listed.append(e.optString("id")).append(".jpg|");
        }
        long dayAgo = System.currentTimeMillis() - 24L * 3600 * 1000;
        File[] incoming = incomingDir(context).listFiles();
        if (incoming != null) for (File f : incoming) {
            if (listed.indexOf("|" + f.getName() + "|") < 0 && f.lastModified() < dayAgo) f.delete();
        }
        File[] shots = ShotProvider.dir(context).listFiles();
        if (shots != null) for (File f : shots) {
            if (!f.getName().equals(shotInProgress)) f.delete();
        }
    }

    private static void closeQuietly(InputStream in) {
        if (in == null) return;
        try { in.close(); } catch (IOException ignore) { /* closed anyway */ }
    }
}
