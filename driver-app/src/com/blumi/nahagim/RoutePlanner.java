package com.blumi.nahagim;

import android.location.Location;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.util.Locale;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Real driving distance and time, only when the driver taps the button.
 * Uses OpenStreetMap's free services straight from the phone. The bot server never sees the location.
 */
final class RoutePlanner {
    private static final String AGENT = "nahagim-driver-app/1.4";
    private static final double MAX_SHIFT_KM = 15;

    private RoutePlanner() {}

    static JSONObject plan(Locator locator, double lat, double lng, String query) throws JSONException {
        Location here = locator.here();
        if (here == null) return error(409, "המיקום שלך עוד לא ידוע. נסה שוב בעוד רגע.");
        if (Double.isNaN(lat) || Double.isNaN(lng)) return error(400, "אין נקודת איסוף בנסיעה הזו");

        double toLat = lat;
        double toLng = lng;
        boolean exact = false;
        double[] found = locate(query, lat, lng);
        if (found != null) {
            toLat = found[0];
            toLng = found[1];
            exact = true;
        }

        try {
            JSONObject answer = new JSONObject(get(String.format(Locale.US,
                    "https://router.project-osrm.org/route/v1/driving/%.6f,%.6f;%.6f,%.6f?overview=false",
                    here.getLongitude(), here.getLatitude(), toLng, toLat)));
            JSONObject route = answer.getJSONArray("routes").getJSONObject(0);
            double km = route.getDouble("distance") / 1000.0;
            // The free router assumes empty roads
            int minutes = (int) Math.max(1, Math.round(route.getDouble("duration") * 1.2 / 60.0));
            return new JSONObject().put("status", 200).put("body", new JSONObject()
                    .put("km", Math.round(km * 10) / 10.0)
                    .put("minutes", minutes)
                    .put("exact", exact));
        } catch (IOException | JSONException e) {
            return error(502, "שירות המפות לא ענה. נסה שוב, או פתח ב-Waze.");
        }
    }

    /**
     * Looks for the real pickup address. The app sends several ways to write it, one per line
     * (street and town, street alone, the Waze text). Each one is tried in OpenStreetMap (Nominatim),
     * then in Photon, and the answer closest to the neighbourhood the server found wins.
     * A place found far from that neighbourhood is another city with the same street name, so it is skipped.
     */
    private static double[] locate(String query, double lat, double lng) {
        if (query == null || query.trim().isEmpty()) return null;
        String[] lines = query.split("\n");
        int tried = 0;
        for (String line : lines) {
            String q = line.trim();
            if (q.isEmpty() || q.length() > 120) continue;
            if (tried++ >= 4) break;
            double[] hit = nominatim(q, lat, lng);
            if (hit != null) return hit;
            hit = photon(q, lat, lng);
            if (hit != null) return hit;
            // Nominatim allows one request a second
            try {
                Thread.sleep(1000);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return null;
            }
        }
        return null;
    }

    private static double[] nominatim(String q, double lat, double lng) {
        try {
            // A box around the neighbourhood puts nearby answers first, without hiding the others
            String box = String.format(Locale.US, "&viewbox=%.4f,%.4f,%.4f,%.4f",
                    lng - 0.15, lat + 0.15, lng + 0.15, lat - 0.15);
            JSONArray found = new JSONArray(get("https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5"
                    + "&countrycodes=il&accept-language=he" + box + "&q=" + URLEncoder.encode(q, "UTF-8")));
            double[] best = null;
            double bestKm = MAX_SHIFT_KM;
            for (int i = 0; i < found.length(); i++) {
                JSONObject place = found.getJSONObject(i);
                double a = Double.parseDouble(place.getString("lat"));
                double b = Double.parseDouble(place.getString("lon"));
                double km = straightKm(a, b, lat, lng);
                if (km <= bestKm) {
                    bestKm = km;
                    best = new double[] {a, b};
                }
            }
            return best;
        } catch (IOException | JSONException | NumberFormatException e) {
            return null;
        }
    }

    private static double[] photon(String q, double lat, double lng) {
        try {
            JSONObject answer = new JSONObject(get(String.format(Locale.US,
                    "https://photon.komoot.io/api/?limit=5&lat=%.5f&lon=%.5f&q=", lat, lng)
                    + URLEncoder.encode(q, "UTF-8")));
            JSONArray features = answer.getJSONArray("features");
            double[] best = null;
            double bestKm = MAX_SHIFT_KM;
            for (int i = 0; i < features.length(); i++) {
                JSONObject f = features.getJSONObject(i);
                String country = f.optJSONObject("properties") == null ? "" : f.getJSONObject("properties").optString("countrycode", "");
                if (!country.isEmpty() && !"IL".equalsIgnoreCase(country)) continue;
                JSONArray c = f.getJSONObject("geometry").getJSONArray("coordinates");
                double a = c.getDouble(1);
                double b = c.getDouble(0);
                double km = straightKm(a, b, lat, lng);
                if (km <= bestKm) {
                    bestKm = km;
                    best = new double[] {a, b};
                }
            }
            return best;
        } catch (IOException | JSONException e) {
            return null;
        }
    }

    private static double straightKm(double lat1, double lng1, double lat2, double lng2) {
        float[] meters = new float[1];
        Location.distanceBetween(lat1, lng1, lat2, lng2, meters);
        return meters[0] / 1000.0;
    }

    private static JSONObject error(int status, String message) throws JSONException {
        return new JSONObject().put("status", status).put("body", new JSONObject().put("error", message));
    }

    private static String get(String address) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(address).openConnection();
        try {
            c.setConnectTimeout(10000);
            c.setReadTimeout(15000);
            c.setInstanceFollowRedirects(false);
            c.setRequestProperty("User-Agent", AGENT);
            c.setRequestProperty("Accept", "application/json");
            if (c.getResponseCode() != 200) throw new IOException("status " + c.getResponseCode());
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buffer = new byte[8192];
                int total = 0;
                for (int n; (n = in.read(buffer)) != -1; ) {
                    total += n;
                    if (total > 512 * 1024) throw new IOException("too large");
                    out.write(buffer, 0, n);
                }
                return out.toString("UTF-8");
            }
        } finally {
            c.disconnect();
        }
    }
}
