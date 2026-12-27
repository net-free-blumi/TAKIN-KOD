package com.blumi.nahagim;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.view.WindowInsets;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.lang.ref.WeakReference;

import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String PAGE = "file:///android_asset/index.html";
    private static volatile WeakReference<MainActivity> visible = new WeakReference<>(null);

    private static final int LOCATION_REQUEST = 2;
    private boolean askedLocation;

    private WebView web;
    private Bridge bridge;
    private volatile String rideToOpen = "";
    private volatile String chatToOpen = "";
    private volatile String rideChatToOpen = "";
    private volatile boolean publishToOpen;
    private FrameLayout root;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Notifications.createChannels(this);
        // Not again when Android recreates the screen
        if (savedInstanceState == null) readRide(getIntent());

        web = new WebView(this);
        web.setBackgroundColor(Color.WHITE);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccess(false); // android_asset still loads
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !PAGE.equals(request.getUrl().toString());
            }
        });
        bridge = new Bridge(this);
        web.addJavascriptInterface(bridge, "Native");

        // Android 15 draws edge to edge, so keep clear of system bars and the keyboard
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.WHITE);
        root.addView(web);
        if (Build.VERSION.SDK_INT >= 30) {
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets i = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            });
        } else {
            root.setFitsSystemWindows(true);
        }
        setContentView(root);
        web.loadUrl(PAGE);
        // Targeting Android 16, onBackPressed is no longer called there. Below that, Android ignores this and calls it
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::goBack);
        }

        if (new Session(this).loggedIn()) askNotificationPermission();
    }

    @Override
    protected void onResume() {
        super.onResume();
        visible = new WeakReference<>(this);
        Locator.get(this).use("screen", true);
        PushService.sync(this);
        Speech.get(this).check();
        Notifications.cancelChats(this);
        run("window.onNativeResume && window.onNativeResume()");
    }

    static boolean isVisible() {
        return visible.get() != null;
    }

    boolean isNight() {
        return (getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK)
                == android.content.res.Configuration.UI_MODE_NIGHT_YES;
    }

    @Override
    public void onConfigurationChanged(android.content.res.Configuration config) {
        super.onConfigurationChanged(config);
        run("window.onNativeTheme && window.onNativeTheme()");
    }

    /** Dark or light behind the page and under the system bars. */
    void setDark(boolean dark) {
        if (web == null) return;
        int color = dark ? 0xFF10151C : Color.WHITE;
        root.setBackgroundColor(color);
        web.setBackgroundColor(color);
        if (Build.VERSION.SDK_INT >= 30 && getWindow().getInsetsController() != null) {
            int light = android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            getWindow().getInsetsController().setSystemBarsAppearance(dark ? 0 : light, light);
        }
    }

    String takeRideChat() {
        String id = rideChatToOpen;
        rideChatToOpen = "";
        return id;
    }

    boolean takePublish() {
        boolean open = publishToOpen;
        publishToOpen = false;
        return open;
    }

    String takeChat() {
        String id = chatToOpen;
        chatToOpen = "";
        return id;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        readRide(intent);
    }

    private void readRide(Intent intent) {
        if (intent == null || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        if (intent.getStringExtra(Notifications.EXTRA_PUBLISH) != null) {
            publishToOpen = true;
            run("window.onNativeRide && window.onNativeRide()");
            return;
        }
        String rideChat = intent.getStringExtra(Notifications.EXTRA_RIDE_CHAT);
        if (rideChat != null && !rideChat.isEmpty()) {
            rideChatToOpen = rideChat;
            run("window.onNativeRide && window.onNativeRide()");
            return;
        }
        String chat = intent.getStringExtra(Notifications.EXTRA_CHAT);
        if (chat != null && !chat.isEmpty()) {
            chatToOpen = chat;
            run("window.onNativeRide && window.onNativeRide()");
            return;
        }
        String id = intent.getStringExtra(Notifications.EXTRA_RIDE);
        if (id == null || id.isEmpty()) return;
        rideToOpen = id;
        Speech.get(this).stop();
    }

    void requestLocation() {
        // An approximate location is enough, except for a search that moves with the driver
        if (Locator.precise(this) || Locator.allowed(this) && !new Session(this).live()) {
            locationChanged();
            return;
        }
        if (askedLocation && !shouldShowRequestPermissionRationale(Manifest.permission.ACCESS_FINE_LOCATION)) {
            // Refused for good: only the app's settings page can allow it
            start(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:" + getPackageName())));
            return;
        }
        askedLocation = true;
        requestPermissions(new String[] {
                Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, LOCATION_REQUEST);
    }

    private static final int PICK_FILE = 7;
    private java.util.function.Consumer<Uri> filePicked;

    private Uri captureUri;

    /**
     * source "photo" / "video": the phone's camera app, straight into the app's cache (CaptureProvider).
     * Anything else: the phone's own picker (gallery, files, Drive).
     * No storage or camera permission: only the chosen or captured file is readable.
     */
    void pickFile(String source, java.util.function.Consumer<Uri> done) {
        runOnUiThread(() -> {
            if (filePicked != null) filePicked.accept(null);
            filePicked = done;
            captureUri = null;
            Intent pick;
            if ("photo".equals(source) || "video".equals(source)) {
                boolean video = "video".equals(source);
                captureUri = CaptureProvider.newCapture(this, video);
                pick = new Intent(video ? android.provider.MediaStore.ACTION_VIDEO_CAPTURE : android.provider.MediaStore.ACTION_IMAGE_CAPTURE)
                        .putExtra(android.provider.MediaStore.EXTRA_OUTPUT, captureUri)
                        .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                pick.setClipData(android.content.ClipData.newRawUri("", captureUri));
                // WhatsApp takes up to 16MB: the camera stops the video near that size
                if (video) pick.putExtra(android.provider.MediaStore.EXTRA_SIZE_LIMIT, 15L * 1024 * 1024);
            } else {
                Intent files = new Intent(Intent.ACTION_GET_CONTENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("*/*")
                        .putExtra(Intent.EXTRA_MIME_TYPES, new String[] {"image/*", "video/*", "application/*", "text/*", "audio/*"});
                pick = Intent.createChooser(files, "בחר תמונה, סרטון או קובץ");
            }
            try {
                startActivityForResult(pick, PICK_FILE);
            } catch (ActivityNotFoundException | SecurityException e) {
                filePicked = null;
                captureUri = null;
                Toast.makeText(this, "לא נמצאה מצלמה בטלפון", Toast.LENGTH_SHORT).show();
                done.accept(null);
            }
        });
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != PICK_FILE) return;
        java.util.function.Consumer<Uri> done = filePicked;
        filePicked = null;
        Uri captured = captureUri;
        captureUri = null;
        if (done == null) return;
        if (result != RESULT_OK) {
            done.accept(null);
            return;
        }
        if (captured != null) {
            java.io.File file = new java.io.File(CaptureProvider.folder(this), String.valueOf(captured.getLastPathSegment()));
            // some camera apps ignore EXTRA_OUTPUT and return their own file
            if (file.length() > 0) done.accept(captured);
            else done.accept(data != null ? data.getData() : null);
            return;
        }
        done.accept(data != null ? data.getData() : null);
    }

    private static final int MIC_REQUEST = 4;

    boolean micAllowed() {
        return checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
    }

    /** First time: the system question. After a refusal Android stops asking, so the app settings open. */
    void askMic() {
        runOnUiThread(() -> {
            if (new Settings(this).page("askedMic").equals("1")
                    && !shouldShowRequestPermissionRationale(Manifest.permission.RECORD_AUDIO)) {
                Toast.makeText(this, "אשר גישה למיקרופון בהגדרות האפליקציה", Toast.LENGTH_LONG).show();
                start(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.parse("package:" + getPackageName())));
                return;
            }
            new Settings(this).setPage("askedMic", "1");
            requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, MIC_REQUEST);
        });
    }

    void progress(int id, double done) {
        run("window.onNativeProgress && window.onNativeProgress(" + id + "," + done + ")");
    }

    private static final int CONTACTS_REQUEST = 3;

    boolean contactsAllowed() {
        return Contacts.allowed(this);
    }

    /** Asks once; after "don't ask again" opens the app's settings page. */
    void askContacts() {
        runOnUiThread(() -> {
            if (contactsAllowed()) {
                run("window.onNativeContacts && window.onNativeContacts()");
                return;
            }
            if (new Settings(this).page("askedContacts").equals("1")
                    && !shouldShowRequestPermissionRationale(Manifest.permission.READ_CONTACTS)) {
                start(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.parse("package:" + getPackageName())));
                return;
            }
            new Settings(this).setPage("askedContacts", "1");
            requestPermissions(new String[] {Manifest.permission.READ_CONTACTS}, CONTACTS_REQUEST);
        });
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        if (request == LOCATION_REQUEST) locationChanged();
        if (request == CONTACTS_REQUEST) run("window.onNativeContacts && window.onNativeContacts()");
        if (request == MIC_REQUEST) run("window.onNativeMic && window.onNativeMic(" + micAllowed() + ")");
    }

    void locationChanged() {
        Locator.get(this).update();
        PushService.sync(this); // refreshes the service's location type
        run("window.onNativeVoice && window.onNativeVoice()");
    }

    String takeRide() {
        String id = rideToOpen;
        rideToOpen = "";
        return id;
    }

    static void voiceChanged() {
        MainActivity activity = visible.get();
        if (activity != null) activity.run("window.onNativeVoice && window.onNativeVoice()");
    }

    @Override
    protected void onPause() {
        visible.clear();
        Locator.get(this).use("screen", false);
        run("window.onNativePause && window.onNativePause()");
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        bridge.close();
        web.destroy();
        web = null;
        super.onDestroy();
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        goBack();
    }

    private void goBack() {
        if (web == null) return;
        web.evaluateJavascript("!!(window.onNativeBack && window.onNativeBack())", handled -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }

    static void refreshIfOpen() {
        MainActivity activity = visible.get();
        if (activity != null) activity.run("window.onNativeRide && window.onNativeRide()");
    }

    private void run(String script) {
        runOnUiThread(() -> {
            if (web != null) web.evaluateJavascript(script, null);
        });
    }

    void reply(int id, String json) {
        run("window.onNativeReply(" + id + "," + JSONObject.quote(json) + ")");
    }

    void onLoggedIn() {
        runOnUiThread(() -> {
            PushService.sync(this);
            askNotificationPermission();
        });
    }

    private void askNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 1);
        }
    }

    boolean notificationsAllowed() {
        return getSystemService(NotificationManager.class).areNotificationsEnabled();
    }

    boolean batteryUnrestricted() {
        return getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName());
    }

    void openNotificationSettings() {
        start(new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName()));
    }

    void openStatusSettings() {
        Notifications.createChannels(this); // the channel must exist before its screen opens
        try {
            startActivity(new Intent(android.provider.Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                    .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName())
                    .putExtra(android.provider.Settings.EXTRA_CHANNEL_ID, Notifications.STATUS));
        } catch (ActivityNotFoundException e) {
            openNotificationSettings();
        }
    }

    @SuppressLint("BatteryLife")
    void requestBatteryExemption() {
        if (BuildInfo.STORE) {
            // Google Play does not allow the direct question here, so the driver sets it on the app's own page
            Toast.makeText(this, "בחר סוללה, ואז ללא הגבלה", Toast.LENGTH_LONG).show();
            start(Build.VERSION.SDK_INT >= 31
                    ? new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))
                    : new Intent(android.provider.Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
            return;
        }
        start(new Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                Uri.parse("package:" + getPackageName())));
    }

    void openVoiceSettings() {
        try {
            startActivity(new Intent("com.android.settings.TTS_SETTINGS"));
        } catch (ActivityNotFoundException e) {
            start(new Intent(android.provider.Settings.ACTION_SETTINGS));
        }
    }

    void openExternal(String url) {
        Uri uri = Uri.parse(url);
        start(new Intent("tel".equals(uri.getScheme()) ? Intent.ACTION_DIAL : Intent.ACTION_VIEW, uri));
    }

    private void start(Intent intent) {
        try {
            startActivity(intent);
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "אין בטלפון אפליקציה לפעולה הזו", Toast.LENGTH_LONG).show();
        }
    }
}
