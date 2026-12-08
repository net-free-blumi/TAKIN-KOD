package com.blumi.nahagim;

import android.content.Context;
import android.content.SharedPreferences;

/** The driver's preferences on this phone. Kept apart from Session, so logout does not erase them. */
final class Settings {
    private final SharedPreferences prefs;

    Settings(Context context) {
        prefs = context.getApplicationContext().getSharedPreferences("settings", Context.MODE_PRIVATE);
    }

    String page(String key) {
        return prefs.getString("page." + key, "");
    }

    void setPage(String key, String value) {
        prefs.edit().putString("page." + key, value).apply();
    }

    boolean speech() {
        return prefs.getBoolean("speech", false);
    }

    void setSpeech(boolean on) {
        prefs.edit().putBoolean("speech", on).commit();
    }

    /** "🔇 השתק" from a ride notification: no voice and no ride sound, rides still pop up. The search keeps running */
    boolean soundMuted() {
        return prefs.getBoolean("soundMuted", false);
    }

    void setSoundMuted(boolean on) {
        prefs.edit().putBoolean("soundMuted", on).commit();
    }

    String speechMode() {
        // Address, neighbourhood and destination by default: the drivers asked not to hear whole messages
        // "full" (the whole message) was dropped: it is read as "detail" now
        String mode = prefs.getString("speechMode", "detail");
        return "short".equals(mode) ? "short" : "detail";
    }

    void setSpeechMode(String mode) {
        prefs.edit().putString("speechMode", mode).commit();
    }

    /** "read" = beep and then the ride is read aloud. "tok" = only a short tok, nothing is read. */
    String alertSound() {
        return "tok".equals(prefs.getString("alertSound", "read")) ? "tok" : "read";
    }

    void setAlertSound(String mode) {
        prefs.edit().putString("alertSound", mode).commit();
    }

    boolean tokOnly() {
        return "tok".equals(alertSound());
    }

    boolean respectQuiet() {
        return prefs.getBoolean("respectQuiet", false);
    }

    void setRespectQuiet(boolean on) {
        prefs.edit().putBoolean("respectQuiet", on).commit();
    }

    boolean location() {
        return prefs.getBoolean("location", false);
    }

    void setLocation(boolean on) {
        prefs.edit().putBoolean("location", on).commit();
    }

    int maxKm() {
        return prefs.getInt("maxKm", 0);
    }

    void setMaxKm(int km) {
        prefs.edit().putInt("maxKm", km).commit();
    }

    String speechRate() {
        return prefs.getString("speechRate", "normal");
    }

    void setSpeechRate(String rate) {
        prefs.edit().putString("speechRate", rate).commit();
    }

    /** The price is read only when the driver asks for it. */
    boolean speakPrice() {
        return prefs.getBoolean("speakPrice", false);
    }

    void setSpeakPrice(boolean on) {
        prefs.edit().putBoolean("speakPrice", on).commit();
    }

    /**
     * What the voice reads, besides from-where-to-where. title = "פנימי בית שמש", pickup = "איסוף מבן צבי" (between cities), time = "בשעה 8:30" / "יש זמן",
     * eta = "מבקש זמן הגעה" / "מיידי", extras = car size, driver-woman only, delivery. The defaults keep it short.
     */
    static final String[] SPEECH_PARTS = {"title", "pickup", "time", "eta", "extras"};

    boolean speakPart(String part) {
        return prefs.getBoolean("speak_" + part, "pickup".equals(part) || "time".equals(part) || "extras".equals(part));
    }

    void setSpeakPart(String part, boolean on) {
        prefs.edit().putBoolean("speak_" + part, on).commit();
    }

    /** Off by default: rides are read only while the screen is on. On = also with the screen off. */
    boolean speakScreenOff() {
        return prefs.getBoolean("speakScreenOff", false);
    }

    void setSpeakScreenOff(boolean on) {
        prefs.edit().putBoolean("speakScreenOff", on).commit();
    }

    /** Percent of the media volume, 10 to 100. */
    int speechVolume() {
        return prefs.getInt("speechVolume", 100);
    }

    void setSpeechVolume(int percent) {
        prefs.edit().putInt("speechVolume", percent).commit();
    }

    /** How long a ride stays in the notification shade. */
    int alertMinutes() {
        return prefs.getInt("alertMinutes", 25);
    }

    void setAlertMinutes(int minutes) {
        prefs.edit().putInt("alertMinutes", minutes).commit();
    }

    /** Seconds the ride pops up on the screen. 0 = the phone decides. */
    int popupSeconds() {
        return prefs.getInt("popupSeconds", 0);
    }

    void setPopupSeconds(int seconds) {
        prefs.edit().putInt("popupSeconds", seconds).commit();
    }

    /** Chats the driver muted, as a JSON array of chat ids. */
    String mutedChats() {
        return prefs.getString("mutedChats", "[]");
    }

    void setMutedChats(String json) {
        prefs.edit().putString("mutedChats", json).commit();
    }

    boolean chatMuted(String id) {
        try {
            org.json.JSONArray list = new org.json.JSONArray(mutedChats());
            for (int i = 0; i < list.length(); i++) if (id.equals(list.optString(i))) return true;
        } catch (org.json.JSONException e) {
            return false;
        }
        return false;
    }

    /** Silent notifications for new WhatsApp chat messages, only while searching. */
    boolean chatAlerts() {
        return prefs.getBoolean("chatAlerts", true);
    }

    void setChatAlerts(boolean on) {
        prefs.edit().putBoolean("chatAlerts", on).commit();
    }
}
