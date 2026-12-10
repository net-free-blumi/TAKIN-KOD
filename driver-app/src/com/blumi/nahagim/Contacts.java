package com.blumi.nahagim;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.SystemClock;
import android.provider.ContactsContract;

import java.util.HashMap;
import java.util.Map;

/** Names as the driver saved them in the phone's contacts. Read here only, never sent to the server. */
final class Contacts {
    private Contacts() {}

    static boolean allowed(Context context) {
        return context.checkSelfPermission(Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED;
    }

    /** The saved name for an international number (972...), or "" when not saved or not allowed. */
    static String name(Context context, String number) {
        if (number == null || !number.matches("[1-9][0-9]{7,14}") || !allowed(context)) return "";
        String found = lookup(context, "+" + number);
        // Some phones don't match "+972..." to a contact saved as "05...": try the local form too
        if (found.isEmpty() && number.startsWith("972")) found = lookup(context, "0" + number.substring(3));
        if (found.isEmpty()) found = lookup(context, number);
        // PhoneLookup depends on how the phone normalizes numbers, and on some phones misses contacts
        // that are saved. Last resort: the whole list, matched by the last 9 digits
        if (found.isEmpty()) found = fromList(context, number);
        return found;
    }

    private static final long LIST_TTL_MS = 60_000;
    private static Map<String, String> byTail;
    private static long listAt;

    /** The last 9 digits: the same for 972528269559, 0528269559 and +972 52-826-9559. */
    static String tail(String number) {
        String digits = number == null ? "" : number.replaceAll("[^0-9]", "");
        return digits.length() < 9 ? "" : digits.substring(digits.length() - 9);
    }

    private static synchronized String fromList(Context context, String number) {
        String key = tail(number);
        if (key.isEmpty()) return "";
        long nowMs = SystemClock.elapsedRealtime();
        if (byTail == null || nowMs - listAt > LIST_TTL_MS) {
            Map<String, String> names = new HashMap<>();
            String[] columns = {
                ContactsContract.CommonDataKinds.Phone.NUMBER,
                ContactsContract.CommonDataKinds.Phone.NORMALIZED_NUMBER,
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
            };
            try (Cursor c = context.getContentResolver().query(
                    ContactsContract.CommonDataKinds.Phone.CONTENT_URI, columns, null, null, null)) {
                while (c != null && c.moveToNext()) {
                    String name = c.isNull(2) ? "" : c.getString(2);
                    if (name.trim().isEmpty()) continue;
                    for (int i = 0; i < 2; i++) {
                        String t = c.isNull(i) ? "" : tail(c.getString(i));
                        if (!t.isEmpty() && !names.containsKey(t)) names.put(t, name);
                    }
                }
            } catch (RuntimeException e) {
                return "";
            }
            byTail = names;
            listAt = nowMs;
        }
        String name = byTail.get(key);
        return name == null ? "" : name;
    }

    private static String lookup(Context context, String number) {
        Uri uri = Uri.withAppendedPath(ContactsContract.PhoneLookup.CONTENT_FILTER_URI, Uri.encode(number));
        try (Cursor c = context.getContentResolver().query(uri,
                new String[] {ContactsContract.PhoneLookup.DISPLAY_NAME}, null, null, null)) {
            return c != null && c.moveToFirst() && !c.isNull(0) ? c.getString(0) : "";
        } catch (RuntimeException e) {
            return "";
        }
    }
}
