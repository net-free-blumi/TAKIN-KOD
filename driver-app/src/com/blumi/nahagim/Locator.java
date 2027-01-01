package com.blumi.nahagim;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;

import java.util.HashSet;
import java.util.Set;

import org.json.JSONObject;

/**
 * The driver's location. It stays on the phone, except for a search around the driver: one point when they tap
 * "search around me", or a steady report (LiveLocation) while a search that moves with them is on.
 */
final class Locator {
    private static final long MAX_AGE_MS = 10 * 60 * 1000;
    // Updates come only after 100 m of movement. While we listen and none came, the driver is standing still,
    // so the last fix is still right. Without this the distance disappeared after 10 minutes parked
    private static final long STILL_MAX_AGE_MS = 60 * 60 * 1000;
    // A search that moves with the driver: fixes keep coming also when parked, so an old fix really means "no location"
    private static final long LIVE_EVERY_MS = 45000; // was 20s with GPS and network together: a hot phone. Fix age limits are minutes, so 45s is enough
    private static final float COARSE_M = 1000;
    private static final double ROAD_FACTOR = 1.3;

    private static Locator instance;

    private final Context context;
    private final Settings settings;
    private final Session session;
    private final LocationManager manager;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Set<String> users = new HashSet<>(); // main thread only
    private volatile Location last;
    private volatile boolean listening; // updates are registered right now
    private volatile long askedAt;

    // Every method is needed: before Android 11 the interface has no defaults
    private final LocationListener listener = new LocationListener() {
        @Override
        public void onLocationChanged(Location location) {
            accept(location);
        }

        @Override
        public void onProviderEnabled(String provider) {}

        @Override
        public void onProviderDisabled(String provider) {}

        @SuppressWarnings("deprecation")
        @Override
        public void onStatusChanged(String provider, int status, Bundle extras) {}
    };

    static synchronized Locator get(Context context) {
        if (instance == null) instance = new Locator(context.getApplicationContext());
        return instance;
    }

    private Locator(Context context) {
        this.context = context;
        settings = new Settings(context);
        session = new Session(context);
        manager = context.getSystemService(LocationManager.class);
    }

    static boolean allowed(Context context) {
        return context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || context.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    /** Android lets the driver allow only an approximate location, a few km wide. */
    static boolean precise(Context context) {
        return context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    boolean active() {
        return settings.location() && allowed(context);
    }

    void use(String user, boolean on) {
        main.post(() -> {
            if (on) users.add(user);
            else users.remove(user);
            update();
        });
    }

    void update() {
        main.post(() -> {
            if (manager == null) return;
            manager.removeUpdates(listener);
            listening = false;
            if (!active()) {
                last = null;
                return;
            }
            if (users.isEmpty()) return;
            boolean live = session.live();
            // GPS is the hot part: only a search that moves with the driver, or the open screen, needs it.
            // A background alerts service with a city search only filters by distance, so the network fix is enough
            boolean gps = live || users.contains("screen");
            for (String provider : new String[] {LocationManager.NETWORK_PROVIDER, LocationManager.GPS_PROVIDER}) {
                try {
                    if (!manager.getAllProviders().contains(provider)) continue;
                    if (!gps && LocationManager.GPS_PROVIDER.equals(provider)) continue;
                    accept(manager.getLastKnownLocation(provider));
                    manager.requestLocationUpdates(provider, live ? LIVE_EVERY_MS : 30000, live ? 0 : 100, listener, Looper.getMainLooper());
                    listening = true;
                } catch (SecurityException | IllegalArgumentException e) {
                    Log.w("Locator", "provider unavailable: " + provider); // approximate permission has no GPS
                }
            }
        });
    }

    private void accept(Location location) {
        if (location == null || ageMs(location) > MAX_AGE_MS) return;
        Location previous = last;
        boolean hadNone = previous == null || ageMs(previous) > maxAge();
        // A far cell tower must not replace a good recent fix
        if (session.live() && previous != null && ageMs(previous) < 5 * 60 * 1000
                && location.hasAccuracy() && location.getAccuracy() > COARSE_M) return;
        boolean better = previous == null
                || ageMs(previous) > 60000
                || !previous.hasAccuracy()
                || location.hasAccuracy() && location.getAccuracy() <= previous.getAccuracy() + 50;
        if (better) last = location;
        // The first fix after none: show the distances now, not on the next refresh
        if (better && hadNone) MainActivity.refreshIfOpen();
    }

    private long maxAge() {
        return listening ? STILL_MAX_AGE_MS : MAX_AGE_MS;
    }

    static long ageMs(Location location) {
        return SystemClock.elapsedRealtime() - location.getElapsedRealtimeNanos() / 1000000;
    }

    private Location current() {
        Location location = last;
        if (location == null || !active()) return null;
        // Standing still gives no updates: ask the system again, and meanwhile keep the last fix while it is still believable
        if (ageMs(location) > MAX_AGE_MS && SystemClock.elapsedRealtime() - askedAt > 60000) {
            askedAt = SystemClock.elapsedRealtime(); // once a minute, not once per ride on the screen
            update();
        }
        if (ageMs(location) > maxAge()) return null;
        return location;
    }

    /** The current location, or null when unknown or too old. */
    Location here() {
        return current();
    }

    /** The last fix if it was measured within maxAgeMs, otherwise null. */
    Location fresh(long maxAgeMs) {
        Location location = last;
        return location == null || !active() || ageMs(location) > maxAgeMs ? null : location;
    }

    /** Estimated road distance, or -1 when the location or pickup is unknown. */
    double km(double lat, double lng) {
        Location here = current();
        if (here == null || Double.isNaN(lat) || Double.isNaN(lng)) return -1;
        float[] meters = new float[1];
        Location.distanceBetween(here.getLatitude(), here.getLongitude(), lat, lng, meters);
        return meters[0] / 1000.0 * ROAD_FACTOR;
    }

    /** An unknown distance never hides a ride. */
    boolean withinRange(JSONObject ride) {
        int max = settings.maxKm();
        JSONObject pickup = ride.optJSONObject("pickup");
        if (max <= 0 || pickup == null) return true;
        double km = km(pickup.optDouble("lat"), pickup.optDouble("lng"));
        return km < 0 || km <= max;
    }
}
