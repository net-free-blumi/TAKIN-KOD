package com.blumi.nahagim;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.webkit.JavascriptInterface;

import java.io.IOException;
import java.net.URLEncoder;
import java.security.GeneralSecurityException;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import org.json.JSONException;
import org.json.JSONObject;

/** Exposed only to the bundled page; MainActivity blocks navigation to anything else. */
final class Bridge {
    private final MainActivity activity;
    private final Session session;
    private final Settings settings;
    private final ExecutorService network = Executors.newFixedThreadPool(5);
    // Address search can take a few seconds: its own thread, so it never holds up the rides
    private final ExecutorService routes = Executors.newSingleThreadExecutor();
    private final ExecutorService chatNetwork = Executors.newFixedThreadPool(4);
    private final ChatLink chats;
    // every key the page saves must be here, or it is silently not saved (the "קיבלת" window came back on every refresh)
    private static final String PREFS = "saved|last|size|compact|theme|showKm|showEta|askBusy|logRange|colors|density|lines"
            + "|approvalSeen|updateSkipped|hiddenChats|contactsDismissed|replies|usage|setupDone|tgKeys|prefsOwner|prefsFresh|liveOk";

    Bridge(MainActivity activity) {
        this.activity = activity;
        this.session = new Session(activity);
        this.settings = new Settings(activity);
        this.chats = new ChatLink(session);
    }

    @JavascriptInterface
    public void request(int id, String method, String path, String json) {
        if (network.isShutdown()) return;
        // Chats only through secure(), never as plain text
        if (path != null && path.startsWith("/api/app/chat")) return;
        network.execute(() -> {
            JSONObject result = new JSONObject();
            try {
                try {
                    String token = session.token();
                    Api.Response response = Api.call(method, path, json, token, 25000);
                    int status = response.status;

                    if (status == 200 && "/api/app/auth/verify".equals(path)) {
                        session.login(String.valueOf(response.body.remove("token")));
                        activity.onLoggedIn();
                    } else if ((status == 401 && token.equals(session.token()))
                            || (status == 200 && "/api/app/logout".equals(path))) {
                        session.clear();
                        Speech.get(activity).stop();
                        PushService.sync(activity);
                    }
                    result.put("status", status).put("body", response.body);
                } catch (IOException e) {
                    result.put("status", 0);
                }
            } catch (JSONException e) {
                return;
            }
            activity.reply(id, result.toString());
        });
    }

    /** Chat operations. "start" begins pairing, the rest are encrypted. */
    @JavascriptInterface
    public void secure(int id, String operation, String argsJson) {
        if (operation == null || chatNetwork.isShutdown()) return;
        chatNetwork.execute(() -> {
            JSONObject result = new JSONObject();
            try {
                try {
                    result = "start".equals(operation) ? chats.start() : chats.call(operation, argsJson);
                } catch (IOException e) {
                    result.put("status", 0);
                } catch (GeneralSecurityException e) {
                    result.put("status", 502).put("body",
                            new JSONObject().put("error", "החיבור המוצפן נכשל. חבר מחדש את הצ'אטים."));
                }
            } catch (JSONException e) {
                return;
            }
            activity.reply(id, result.toString());
        });
    }

    private static final int UPLOAD_PART = 3 * 349525; // the server's MEDIA_PART: base64 parts join cleanly
    private static final long MAX_UPLOAD = 16L * 1024 * 1024;

    /**
     * Picks a picture, video or file and sends it to the chat from the driver's WhatsApp, in encrypted parts.
     * The page gets progress through onNativeProgress, then one reply: 200, 499 = cancelled, or an error.
     */
    @JavascriptInterface
    public void sendFile(int id, String chat, String caption, String source) {
        if (chat == null || chatNetwork.isShutdown()) return;
        activity.pickFile(source == null ? "file" : source, uri -> {
            if (uri == null) {
                activity.reply(id, "{\"status\":499,\"body\":{}}");
                return;
            }
            chatNetwork.execute(() -> {
                JSONObject answer = upload(id, uri, chat, caption == null ? "" : caption, null, "");
                // a photo or video from the camera: only in the app's cache, deleted after sending
                if (CaptureProvider.AUTHORITY.equals(uri.getAuthority())) activity.getContentResolver().delete(uri, null, null);
                activity.reply(id, answer.toString());
            });
        });
    }

    // ---------- voice message to the dispatcher ----------
    private final Recorder recorder = new Recorder();

    @JavascriptInterface
    public boolean micAllowed() {
        return activity.micAllowed();
    }

    @JavascriptInterface
    public void askMic() {
        activity.askMic();
    }

    /** "ok", "mic" (no permission yet) or "error". */
    @JavascriptInterface
    public String startRecording() {
        if (!activity.micAllowed()) return "mic";
        Speech.get(activity).stop();
        try {
            recorder.start(activity);
            return "ok";
        } catch (Exception e) {
            return "error";
        }
    }

    /** 0-100, the mic level now, for the bars while recording. */
    @JavascriptInterface
    public int recordingLevel() {
        return recorder.level();
    }

    @JavascriptInterface
    public void cancelRecording() {
        recorder.cancel();
    }

    /** Stops and sends as a WhatsApp voice message. One reply like sendFile; 499 = too short, nothing sent. */
    @JavascriptInterface
    public void sendRecording(int id, String chat) {
        java.io.File file = recorder.stop();
        if (file == null || chat == null || chatNetwork.isShutdown()) {
            if (file != null) file.delete();
            activity.reply(id, "{\"status\":499,\"body\":{}}");
            return;
        }
        String mime = recorder.mime();
        String waveform = java.util.Base64.getEncoder().encodeToString(recorder.waveform());
        chatNetwork.execute(() -> {
            JSONObject answer = upload(id, android.net.Uri.fromFile(file), chat, "", mime, waveform);
            file.delete();
            activity.reply(id, answer.toString());
        });
    }

    /** voiceMime: a recording made in the app, sent as a voice message with this type. */
    private JSONObject upload(int id, android.net.Uri uri, String chat, String caption, String voiceMime, String waveform) {
        android.content.ContentResolver resolver = activity.getContentResolver();
        try {
            String name = voiceMime != null ? "הקלטה" : "קובץ";
            long size = -1;
            try (android.database.Cursor c = resolver.query(uri, null, null, null, null)) {
                if (c != null && c.moveToFirst()) {
                    int n = c.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME);
                    int s = c.getColumnIndex(android.provider.OpenableColumns.SIZE);
                    if (n >= 0 && !c.isNull(n)) name = c.getString(n);
                    if (s >= 0 && !c.isNull(s)) size = c.getLong(s);
                }
            }
            if (size > MAX_UPLOAD) return error(413, "הקובץ גדול מדי. אפשר עד 16MB.");
            String mime = voiceMime != null ? voiceMime : resolver.getType(uri);
            if (mime == null) mime = "application/octet-stream";
            byte[] data;
            try (java.io.InputStream in = resolver.openInputStream(uri)) {
                if (in == null) return error(400, "אי אפשר לקרוא את הקובץ");
                java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
                byte[] buffer = new byte[65536];
                for (int n; (n = in.read(buffer)) != -1; ) {
                    out.write(buffer, 0, n);
                    if (out.size() > MAX_UPLOAD) return error(413, "הקובץ גדול מדי. אפשר עד 16MB.");
                }
                data = out.toByteArray();
            }
            if (data.length == 0) return error(400, "הקובץ ריק");
            int parts = (data.length + UPLOAD_PART - 1) / UPLOAD_PART;
            String upload = SecureChannel.newRequestId();
            JSONObject answer = null;
            for (int part = 0; part < parts; part++) {
                int from = part * UPLOAD_PART;
                int length = Math.min(UPLOAD_PART, data.length - from);
                JSONObject args = new JSONObject()
                        .put("chat", chat).put("upload", upload).put("part", part).put("parts", parts)
                        .put("name", name).put("mime", mime).put("caption", caption).put("voice", voiceMime != null).put("waveform", part == parts - 1 ? waveform : "")
                        .put("data", java.util.Base64.getEncoder().encodeToString(java.util.Arrays.copyOfRange(data, from, from + length)));
                answer = chats.call("upload", args.toString());
                if (answer.optInt("status") != 200) return answer;
                activity.progress(id, (part + 1) / (double) parts);
            }
            return answer;
        } catch (IOException e) {
            return statusOnly(0);
        } catch (GeneralSecurityException e) {
            return error(502, "החיבור המוצפן נכשל. חבר מחדש את הצ'אטים.");
        } catch (JSONException | RuntimeException e) {
            return error(400, "אי אפשר לשלוח את הקובץ הזה");
        }
    }

    private static JSONObject error(int status, String message) {
        try {
            return new JSONObject().put("status", status).put("body", new JSONObject().put("error", message));
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    private static JSONObject statusOnly(int status) {
        try {
            return new JSONObject().put("status", status);
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    @JavascriptInterface
    public boolean contactsAllowed() {
        return activity.contactsAllowed();
    }

    @JavascriptInterface
    public void askContacts() {
        activity.askContacts();
    }

    /**
     * Names as saved in the driver's contacts, for the given numbers (972..., digits only).
     * Returns {"972...": "name"}; numbers that are not saved are left out. Nothing leaves the phone.
     */
    @JavascriptInterface
    public String contactNames(String numbersJson) {
        JSONObject names = new JSONObject();
        if (!Contacts.allowed(activity) || numbersJson == null) return names.toString();
        try {
            org.json.JSONArray numbers = new org.json.JSONArray(numbersJson);
            for (int i = 0; i < numbers.length() && i < 50; i++) {
                String name = Contacts.name(activity, numbers.optString(i));
                if (!name.isEmpty()) names.put(numbers.optString(i), name);
            }
        } catch (JSONException | RuntimeException e) {
            // Without names the chat shows the WhatsApp name, as before
        }
        return names.toString();
    }

    @JavascriptInterface
    public void forgetChats() {
        session.setChatKey(session.token(), "");
    }

    @JavascriptInterface
    public void confirmInWhatsApp(String number, String text) {
        if (number == null || !number.matches("[1-9][0-9]{8,14}")) return;
        if (text == null || !text.matches("אישור צאטים [0-9A-F]{16}")) return;
        try {
            String url = "https://wa.me/" + number + "?text=" + URLEncoder.encode(text, "UTF-8").replace("+", "%20");
            activity.runOnUiThread(() -> activity.openExternal(url));
        } catch (java.io.UnsupportedEncodingException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    @JavascriptInterface
    public void openPoint(double lat, double lng) {
        if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return;
        String url = String.format(Locale.US, "https://waze.com/ul?ll=%f,%f&navigate=yes", lat, lng);
        activity.runOnUiThread(() -> activity.openExternal(url));
    }

    @JavascriptInterface
    public void setLocation(boolean on) {
        settings.setLocation(on);
        if (on) activity.runOnUiThread(activity::requestLocation);
        else activity.runOnUiThread(activity::locationChanged);
    }

    @JavascriptInterface
    public void setMaxKm(int km) {
        if (km >= 0 && km <= 300) settings.setMaxKm(km);
    }

    /** A search that moves with the driver is on: the service sends the location to the server until it stops. */
    @JavascriptInterface
    public void setLive(boolean on) {
        if (on == session.live()) return;
        session.setLive(on);
        Locator.get(activity).update();
    }

    /** "lat,lng" of the current location, or "" when unknown. Read only when the driver taps "search around me". */
    @JavascriptInterface
    public String here() {
        android.location.Location location = Locator.get(activity).here();
        if (location == null) return "";
        return String.format(Locale.US, "%.5f,%.5f", location.getLatitude(), location.getLongitude());
    }

    @JavascriptInterface
    public double distance(double lat, double lng) {
        return Locator.get(activity).km(lat, lng);
    }

    @JavascriptInterface
    public void setRespectQuiet(boolean on) {
        settings.setRespectQuiet(on);
    }

    @JavascriptInterface
    public String state() throws JSONException {
        return new JSONObject()
                .put("loggedIn", session.loggedIn())
                .put("alerts", session.alertsEnabled())
                .put("notifications", activity.notificationsAllowed())
                .put("statusShown", Notifications.statusShown(activity))
                .put("battery", activity.batteryUnrestricted())
                .put("speech", settings.speech())
                .put("soundMuted", settings.soundMuted())
                .put("speechMode", settings.speechMode())
                .put("alertSound", settings.alertSound())
                .put("speakPrice", settings.speakPrice())
                .put("speakParts", speakParts())
                .put("speakScreenOff", settings.speakScreenOff())
                .put("speechRate", settings.speechRate())
                .put("voice", Speech.get(activity).voice())
                .put("muted", Speech.get(activity).muted())
                .put("respectQuiet", settings.respectQuiet())
                .put("chatKey", !session.chatKey().isEmpty())
                .put("location", settings.location())
                .put("locationAllowed", Locator.allowed(activity))
                .put("locationPrecise", Locator.precise(activity))
                .put("maxKm", settings.maxKm())
                .put("speechVolume", settings.speechVolume())
                .put("alertMinutes", settings.alertMinutes())
                .put("chatAlerts", settings.chatAlerts())
                .put("night", activity.isNight())
                .put("popupSeconds", settings.popupSeconds())
                .put("mutedChats", new org.json.JSONArray(settings.mutedChats()))
                .put("sleeping", !session.searching())
                .put("version", BuildInfo.VERSION)
                .put("store", BuildInfo.STORE)
                .toString();
    }

    @JavascriptInterface
    public String getPref(String key) {
        return key != null && key.matches(PREFS) ? settings.page(key) : "";
    }

    @JavascriptInterface
    public void setPref(String key, String json) {
        if (key != null && json != null && key.matches(PREFS) && json.length() < 10000) {
            settings.setPage(key, json);
        }
    }

    @JavascriptInterface
    public void setSoundMuted(boolean on) {
        settings.setSoundMuted(on);
        if (on) Speech.get(activity).stop();
        PushService.refreshStatus(activity);
    }

    @JavascriptInterface
    public void setSpeech(boolean on) {
        settings.setSpeech(on);
        if (on) {
            Speech.get(activity).check();
            // Rides are read by the alert service, so it must run
            if (!session.alertsEnabled()) {
                session.setAlertsEnabled(true);
                PushService.sync(activity);
            }
        } else {
            Speech.get(activity).stop();
        }
    }

    @JavascriptInterface
    public void setSpeechMode(String mode) {
        if ("short".equals(mode) || "detail".equals(mode)) settings.setSpeechMode(mode);
    }

    @JavascriptInterface
    public void setSpeechRate(String rate) {
        if (rate != null && rate.matches("slow|normal|fast")) settings.setSpeechRate(rate);
    }

    @JavascriptInterface
    public void setSpeechVolume(int percent) {
        if (percent >= 10 && percent <= 100) settings.setSpeechVolume(percent);
    }

    @JavascriptInterface
    public void setAlertMinutes(int minutes) {
        if (minutes >= 1 && minutes <= 120) settings.setAlertMinutes(minutes);
    }

    @JavascriptInterface
    public void setChatAlerts(boolean on) {
        settings.setChatAlerts(on);
    }

    @JavascriptInterface
    public void setPopupSeconds(int seconds) {
        if (seconds >= 0 && seconds <= 60) settings.setPopupSeconds(seconds);
    }

    @JavascriptInterface
    public void setMutedChats(String json) {
        if (json == null || json.length() > 20000) return;
        try {
            org.json.JSONArray list = new org.json.JSONArray(json);
            org.json.JSONArray clean = new org.json.JSONArray();
            for (int i = 0; i < list.length() && i < 200; i++) {
                String id = list.optString(i);
                if (id.matches("[0-9]{5,20}@(s\\.whatsapp\\.net|lid|bot)")) clean.put(id);
            }
            settings.setMutedChats(clean.toString());
        } catch (JSONException e) {
            // ignored: the old list stays
        }
    }

    /** The page reports the search state. Busy = the background connection sleeps. */
    @JavascriptInterface
    public void setSearching(boolean on) {
        if (on == session.searching()) return;
        session.setSearching(on);
        activity.runOnUiThread(() -> PushService.sync(activity));
    }

    @JavascriptInterface
    public void setDark(boolean dark) {
        activity.runOnUiThread(() -> activity.setDark(dark));
    }

    private JSONObject speakParts() throws JSONException {
        JSONObject parts = new JSONObject();
        for (String part : Settings.SPEECH_PARTS) parts.put(part, settings.speakPart(part));
        return parts;
    }

    @JavascriptInterface
    public void setSpeakPart(String part, boolean on) {
        for (String known : Settings.SPEECH_PARTS) if (known.equals(part)) settings.setSpeakPart(part, on);
    }

    @JavascriptInterface
    public void setSpeakPrice(boolean on) {
        settings.setSpeakPrice(on);
    }

    @JavascriptInterface
    public void setSpeakScreenOff(boolean on) {
        settings.setSpeakScreenOff(on);
    }

    @JavascriptInterface
    public String takeRideChat() {
        return activity.takeRideChat();
    }

    @JavascriptInterface
    public boolean takePublish() {
        return activity.takePublish();
    }

    @JavascriptInterface
    public String takeChat() {
        return activity.takeChat();
    }

    /** Real driving distance, only on the driver's tap. */
    @JavascriptInterface
    public void route(int id, double lat, double lng, String query) {
        if (routes.isShutdown()) return;
        routes.execute(() -> {
            try {
                activity.reply(id, RoutePlanner.plan(Locator.get(activity), lat, lng, query).toString());
            } catch (JSONException e) {
                activity.reply(id, "{\"status\":0}");
            }
        });
    }

    @JavascriptInterface
    public void setAlertSound(String mode) {
        if ("tok".equals(mode) || "read".equals(mode)) settings.setAlertSound(mode);
        if ("tok".equals(mode)) Speech.get(activity).stop();
    }

    /** A sample of the short sound, from the settings screen. */
    @JavascriptInterface
    public void playTok() {
        Speech.get(activity).tok(true);
    }

    @JavascriptInterface
    public void speak(String text) {
        if (text != null) Speech.get(activity).say(text);
    }

    @JavascriptInterface
    public void stopSpeaking() {
        Speech.get(activity).stop();
    }

    @JavascriptInterface
    public void fixVoice() {
        activity.runOnUiThread(activity::openVoiceSettings);
    }

    @JavascriptInterface
    public String takeRide() {
        return activity.takeRide();
    }

    @JavascriptInterface
    public void dismiss(String id) {
        if (id != null) Notifications.dismiss(activity, id);
    }

    @JavascriptInterface
    public void copy(String text) {
        if (text == null) return;
        activity.runOnUiThread(() -> activity.getSystemService(ClipboardManager.class)
                .setPrimaryClip(ClipData.newPlainText("נסיעה", text)));
    }

    @JavascriptInterface
    public void whatsapp(String number) {
        if (number != null && number.matches("[1-9][0-9]{8,14}")) {
            activity.runOnUiThread(() -> activity.openExternal("https://wa.me/" + number));
        }
    }

    @JavascriptInterface
    public void setAlerts(boolean enabled) {
        session.setAlertsEnabled(enabled);
        if (!enabled) Speech.get(activity).stop();
        PushService.sync(activity);
    }

    @JavascriptInterface
    public void fixNotifications() {
        activity.runOnUiThread(activity::openNotificationSettings);
    }

    /** The phone's own screen for the constant "connected" line, where the driver hides it or brings it back. */
    @JavascriptInterface
    public void openStatusSettings() {
        activity.runOnUiThread(activity::openStatusSettings);
    }

    @JavascriptInterface
    public void fixBattery() {
        activity.runOnUiThread(activity::requestBatteryExemption);
    }

    @JavascriptInterface
    public void testNotification() {
        Notifications.ride(activity, "", "בדיקת התראה", "כך תיראה התראה על נסיעה חדשה");
    }

    @JavascriptInterface
    public void dial(String number) {
        if (number != null && number.matches("\\+?\\d{9,15}")) {
            activity.runOnUiThread(() -> activity.openExternal("tel:" + number));
        }
    }

    /** Only the Telegram bot link, so a page can never open anything else. */
    @JavascriptInterface
    public void openTelegram(String url) {
        if (url != null && url.matches("https://t\\.me/[A-Za-z0-9_]{3,64}(\\?start=[A-Za-z0-9_-]{1,64})?")) {
            activity.runOnUiThread(() -> activity.openExternal(url));
        }
    }

    /** A station's claim link: wa.me/<number>?text=..., t.me/..., or another https page. */
    @JavascriptInterface
    public void openClaimLink(String url) {
        if (url == null) return;
        boolean wa = url.matches("https://wa\\.me/[0-9]{9,15}\\?text=[^\\s<>\"']{1,300}");
        boolean tg = url.matches("https://t\\.me/[A-Za-z0-9_/?=&%+-]{3,200}");
        // קישור "לחצו כאן לבקשת הנסיעה" של תחנה: רק https, בלי רווחים ותווים מוזרים
        boolean web = url.matches("https://[A-Za-z0-9.-]{3,100}(/[A-Za-z0-9._~:/?#\\[\\]@!$&'()*+,;=%-]{0,400})?");
        if (wa || tg || web) activity.runOnUiThread(() -> activity.openExternal(url));
    }

    /** A link in a message, or a Telegram bot's button. Web pages only, opened outside the app. */
    @JavascriptInterface
    public void openWeb(String url) {
        if (url != null && url.length() <= 4096 && url.matches("https?://[A-Za-z0-9.-]{3,100}(:[0-9]{1,5})?([/?#]\\S*)?") && !url.matches("(?s).*[\\s<>\"].*")) {
            activity.runOnUiThread(() -> activity.openExternal(url));
        }
    }

    /** The app's privacy page, or the part about deleting the account. */
    @JavascriptInterface
    public void openPrivacy() {
        activity.runOnUiThread(() -> activity.openExternal(BuildInfo.SERVER + "/app/privacy.html"));
    }

    /** The latest app from our own site, never another address. The store build updates only through Google Play. */
    @JavascriptInterface
    public void openUpdate() {
        if (BuildInfo.STORE) return;
        activity.runOnUiThread(() -> activity.openExternal(BuildInfo.SERVER + "/nahagim.apk"));
    }

    @JavascriptInterface
    public void navigate(String url) {
        if (url != null && url.startsWith("https://waze.com/")) {
            activity.runOnUiThread(() -> activity.openExternal(url));
        }
    }

    void close() {
        recorder.cancel();
        network.shutdown();
        routes.shutdown();
        chatNetwork.shutdown();
    }
}
