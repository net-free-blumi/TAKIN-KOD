package com.blumi.nahagim;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.widget.Toast;

import java.util.concurrent.atomic.AtomicBoolean;

/** "⏹️ עצירת חיפוש" on the constant line: the same as "busy" in the app. Only from our own notification (not exported). */
public final class StopReceiver extends BroadcastReceiver {
    private static final String TAG = "StopReceiver";
    private static final int TIMEOUT_MS = 15000;
    private static final AtomicBoolean busy = new AtomicBoolean();

    @Override
    public void onReceive(Context context, Intent intent) {
        Context app = context.getApplicationContext();
        Session session = new Session(app);
        if (!session.loggedIn() || !busy.compareAndSet(false, true)) return;
        toast(app, "עוצר את החיפוש...");
        PendingResult result = goAsync();
        new Thread(() -> {
            try {
                stop(app, session);
            } catch (Exception e) {
                Log.w(TAG, "stop failed: " + e.getClass().getSimpleName());
                toast(app, "החיפוש לא נעצר. בדוק את האינטרנט ונסה שוב");
            } finally {
                busy.set(false);
                result.finish();
            }
        }, "stop-search").start();
    }

    private static void stop(Context context, Session session) throws Exception {
        String token = session.token();
        Api.Response response = Api.call("POST", "/api/app/search/stop", "{}", token, TIMEOUT_MS);
        if (response.status == 401 && token.equals(session.token())) {
            session.clear();
            Notifications.loginExpired(context);
            PushService.sync(context);
            return;
        }
        if (response.status != 200) throw new IllegalStateException("status " + response.status);
        Speech.get(context).stop();
        session.setLive(false);
        Locator.get(context).update();
        if (publishing(session)) {
            // The service stays for the people who ask for the ride the driver published
            toast(context, "החיפוש נעצר. ההפצה שלך ממשיכה");
        } else {
            session.setSearching(false);
            PushService.sync(context);
            toast(context, "החיפוש נעצר. מפעילים שוב מהאפליקציה");
        }
        MainActivity.refreshIfOpen();
    }

    /** Without a search, the server still says "searching" while a ride is being published. */
    private static boolean publishing(Session session) {
        try {
            Api.Response response = Api.call("GET", "/api/app/events?wait=0&after=" + Math.max(1, session.cursor()),
                    null, session.token(), TIMEOUT_MS);
            return response.status != 200 || response.body.optBoolean("searching", false);
        } catch (Exception e) {
            return true; // unknown: the service asks the server itself, and stops if there is nothing to wait for
        }
    }

    private static void toast(Context context, String text) {
        new Handler(Looper.getMainLooper()).post(() -> Toast.makeText(context, text, Toast.LENGTH_SHORT).show());
    }
}
