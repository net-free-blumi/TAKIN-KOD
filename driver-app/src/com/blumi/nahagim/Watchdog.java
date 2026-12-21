package com.blumi.nahagim;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.SystemClock;
import android.util.Log;

/**
 * Keeps alerts from going to sleep. Without Firebase the server cannot wake the phone, so:
 * - When the search is off (busy, the nightly stop), the service stops to save battery. The driver may
 *   start a search from WhatsApp or the site while the app is in the background, so this checks the server
 *   every two minutes and starts the service again when there is an active search.
 * - When the system killed the service (some phones do), it comes back on the next check.
 */
public final class Watchdog extends BroadcastReceiver {
    private static final String TAG = "Watchdog";
    static final long IDLE_CHECK_MS = 2 * 60 * 1000L;
    static final long RUNNING_CHECK_MS = 5 * 60 * 1000L;
    private static final int CHECK_TIMEOUT_MS = 15000;

    /** Next check. Cancels any earlier one, so there is always at most one. */
    static void schedule(Context context, long delayMs) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        if (alarms == null) return;
        PendingIntent pending = pending(context);
        long at = SystemClock.elapsedRealtime() + delayMs;
        try {
            // An exact alarm also lets the service start from the background on Android 12+.
            // The store build has no exact alarm permission on Android 13+: there, both still work once the driver
            // removes the battery restriction, because Android exempts such apps
            if (Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms()) {
                alarms.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pending);
            } else {
                alarms.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pending);
            }
        } catch (RuntimeException e) {
            Log.w(TAG, "cannot schedule", e);
        }
    }

    static void cancel(Context context) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        if (alarms != null) alarms.cancel(pending(context));
    }

    private static PendingIntent pending(Context context) {
        Intent intent = new Intent(context, Watchdog.class);
        return PendingIntent.getBroadcast(context, 0, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        Context app = context.getApplicationContext();
        Session session = new Session(app);
        if (!session.loggedIn() || !session.alertsEnabled()) return; // logged out or alerts off: no more checks
        if (PushService.isAlive()) {
            schedule(app, RUNNING_CHECK_MS);
            return;
        }
        PendingResult result = goAsync();
        new Thread(() -> {
            try {
                check(app, session);
            } finally {
                result.finish();
            }
        }, "alerts-watchdog").start();
    }

    private static void check(Context context, Session session) {
        try {
            // wait=0: an immediate answer that says whether there is an active search. The rides stay for the service
            Api.Response response = Api.call("GET", "/api/app/events?wait=0&after=" + Math.max(1, session.cursor()),
                    null, session.token(), CHECK_TIMEOUT_MS);
            if (response.status == 401) {
                session.clear();
                Notifications.loginExpired(context);
                return;
            }
            if (response.status == 200 && response.body.optBoolean("searching", false)) {
                session.setSearching(true);
                PushService.sync(context);
            }
        } catch (Exception e) {
            Log.w(TAG, "check failed: " + e.getClass().getSimpleName());
        }
        schedule(context, IDLE_CHECK_MS);
    }
}
