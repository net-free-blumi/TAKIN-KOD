package com.blumi.nahagim;

import android.content.Context;
import android.location.Location;
import android.os.SystemClock;
import android.util.Log;

import java.util.Locale;

import org.json.JSONObject;

/**
 * Sends the driver's location while a search that moves with them is on. Runs inside PushService, so it also works
 * with the screen off. Nothing is sent without such a search.
 */
final class LiveLocation {
    static final long TICK_MS = 15000;
    private static final long FRESH_MS = 3 * 60 * 1000;
    // Parked: still tell the server that the location is right. It stops trusting it after 15 minutes
    private static final long HEARTBEAT_MS = 2 * 60 * 1000;
    private static final long LOST_MS = 10 * 60 * 1000;
    private static final float MOVED_M = 150;

    private final Context context;
    private final Session session;
    private Location sent;
    private long sentAt;
    private long goodAt = SystemClock.elapsedRealtime();
    private boolean told;
    private String place = "";

    LiveLocation(Context context) {
        this.context = context;
        session = new Session(context);
    }

    /** Called every TICK_MS on one background thread. */
    void tick() {
        long now = SystemClock.elapsedRealtime();
        if (!session.live() || !session.loggedIn()) {
            sent = null;
            found(now);
            return;
        }
        Location here = Locator.get(context).fresh(FRESH_MS);
        if (here == null) {
            if (!told && now - goodAt > LOST_MS) {
                told = true;
                Notifications.locationLost(context);
            }
            return;
        }
        found(now);
        if (sent != null && sent.distanceTo(here) < MOVED_M && now - sentAt < HEARTBEAT_MS) return;
        try {
            String json = String.format(Locale.US, "{\"lat\":%.5f,\"lng\":%.5f,\"accuracy\":%.0f,\"ageMs\":%d}",
                    here.getLatitude(), here.getLongitude(), here.hasAccuracy() ? here.getAccuracy() : 0f,
                    Math.max(0, Locator.ageMs(here)));
            Api.Response response = Api.call("POST", "/api/app/location", json, session.token(), 15000);
            if (response.status != 200) return; // tried again on the next tick
            JSONObject body = response.body;
            // Not trusted by the server (a GPS jump): tried again on the next tick
            sent = body.optBoolean("used", true) ? here : null;
            sentAt = now;
            if (!body.optBoolean("live", true)) {
                session.setLive(false);
                Locator.get(context).update();
                return;
            }
            // A new city: the open app shows it now
            String at = body.optString("place");
            if (!at.equals(place)) {
                place = at;
                MainActivity.refreshIfOpen();
            }
        } catch (Exception e) {
            Log.w("LiveLocation", "not sent: " + e.getClass().getSimpleName());
        }
    }

    private void found(long now) {
        goodAt = now;
        if (!told) return;
        told = false;
        Notifications.locationFound(context);
    }
}
