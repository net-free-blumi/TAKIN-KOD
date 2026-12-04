package com.blumi.nahagim;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.provider.ContactsContract;

/** Names as the driver saved them in the phone's contacts. Read here only, never sent to the server. */
final class Contacts {
    private Contacts() {}

    static boolean allowed(Context context) {
        return context.checkSelfPermission(Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED;
    }

    /** The saved name for an international number (972...), or "" when not saved or not allowed. */
    static String name(Context context, String number) {
        if (number == null || !number.matches("[1-9][0-9]{7,14}") || !allowed(context)) return "";
        Uri uri = Uri.withAppendedPath(ContactsContract.PhoneLookup.CONTENT_FILTER_URI, Uri.encode("+" + number));
        try (Cursor c = context.getContentResolver().query(uri,
                new String[] {ContactsContract.PhoneLookup.DISPLAY_NAME}, null, null, null)) {
            return c != null && c.moveToFirst() && !c.isNull(0) ? c.getString(0) : "";
        } catch (RuntimeException e) {
            return "";
        }
    }
}
