package com.blumi.nahagim;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;

/**
 * A photo or video taken with the camera for the dispatcher chat. The camera app writes into a file in the
 * app's cache through this provider (only with the one-time permission the intent grants), then the app
 * sends it and deletes it. No storage permission, nothing in the gallery.
 */
public class CaptureProvider extends ContentProvider {
    static final String AUTHORITY = "com.blumi.nahagim.capture";

    static File folder(Context context) {
        File dir = new File(context.getCacheDir(), "capture");
        dir.mkdirs();
        return dir;
    }

    /** A new empty file and its content:// address. Old captures are removed first. */
    static Uri newCapture(Context context, boolean video) {
        File dir = folder(context);
        File[] old = dir.listFiles();
        if (old != null) for (File f : old) f.delete();
        String name = (video ? "video-" : "photo-") + System.currentTimeMillis() + (video ? ".mp4" : ".jpg");
        return Uri.parse("content://" + AUTHORITY + "/" + name);
    }

    private File file(Uri uri) throws FileNotFoundException {
        String name = uri.getLastPathSegment();
        if (name == null || !name.matches("(photo|video)-\\d+\\.(jpg|mp4)")) throw new FileNotFoundException();
        return new File(folder(getContext()), name);
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        return ParcelFileDescriptor.open(file(uri), ParcelFileDescriptor.parseMode(mode));
    }

    @Override
    public String getType(Uri uri) {
        String name = String.valueOf(uri.getLastPathSegment());
        return name.endsWith(".mp4") ? "video/mp4" : "image/jpeg";
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] args, String sort) {
        try {
            File f = file(uri);
            MatrixCursor cursor = new MatrixCursor(new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE});
            cursor.addRow(new Object[] {f.getName(), f.length()});
            return cursor;
        } catch (FileNotFoundException e) {
            return null;
        }
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        return null;
    }

    @Override
    public int delete(Uri uri, String selection, String[] args) {
        try {
            return file(uri).delete() ? 1 : 0;
        } catch (FileNotFoundException e) {
            return 0;
        }
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] args) {
        return 0;
    }
}
