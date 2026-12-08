package com.blumi.nahagim;

import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.ToneGenerator;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Log;

import java.util.ArrayDeque;
import java.util.Locale;

import org.json.JSONObject;

/**
 * A short beep and then the ride, with the phone's own Hebrew voice.
 * The rule: screen on = every ride is read, also when the app is closed. Screen off = only when the driver turned it on.
 * During a call nothing is read. After the call no backlog: only the newest ride, and only if it came in the last minute.
 */
final class Speech {
    private static final String TAG = "Speech";
    private static final int MAX_QUEUE = 40;
    private static final long STALE_MS = 10 * 60 * 1000;
    private static final int BEEP_MS = 180;
    private static final long AFTER_BEEP_MS = 380;
    private static final long CALL_RETRY_MS = 3000;
    // After a call: only a ride from the last minute is still worth reading
    private static final long AFTER_CALL_MS = 60 * 1000;
    private static final int TOK_MS = 90;
    private static final long TOK_GAP_MS = 700;

    private static Speech instance;

    private static final class Line {
        final String text;
        final boolean manual;
        final long createdAt = SystemClock.elapsedRealtime();
        boolean retried;

        Line(String text, boolean manual) {
            this.text = text;
            this.manual = manual;
        }
    }

    private final Context context;
    private final Settings settings;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final AudioManager audio;
    private final PowerManager power;
    private final AudioAttributes attributes = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build();
    // Lowers music or navigation while speaking, then gives it back
    private final AudioFocusRequest focus =
            new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                    .setAudioAttributes(attributes)
                    .build();

    // Everything below is touched only on the main thread
    private final ArrayDeque<Line> queue = new ArrayDeque<>();
    private final Runnable retryNext = this::next;
    private TextToSpeech engine;
    private ToneGenerator tone;
    private int toneVolume = -1;
    private boolean ready;
    private Line speaking;
    private String speakingId;
    private long nextId;
    private boolean waitedForCall;
    private long lastTok = -TOK_GAP_MS;

    private volatile String voice = "checking";

    static synchronized Speech get(Context context) {
        if (instance == null) instance = new Speech(context.getApplicationContext());
        return instance;
    }

    private Speech(Context context) {
        this.context = context;
        settings = new Settings(context);
        audio = context.getSystemService(AudioManager.class);
        power = context.getSystemService(PowerManager.class);
        // A protected system broadcast, so no exported flag is needed
        context.registerReceiver(new BroadcastReceiver() {
            @Override
            public void onReceive(Context c, Intent intent) {
                if (!settings.speakScreenOff()) main.post(() -> halt());
            }
        }, new IntentFilter(Intent.ACTION_SCREEN_OFF));
    }

    String voice() {
        return voice;
    }

    boolean muted() {
        return audio.getStreamVolume(AudioManager.STREAM_MUSIC) == 0;
    }

    /** When true, the ride notification is silent because the beep and the voice replace its sound. */
    boolean willRead() {
        // "tok" needs no Hebrew voice
        return settings.speech() && !settings.soundMuted() && (settings.tokOnly() || !"missing".equals(voice))
                && screenOk() && !quietNow() && !muted();
    }

    /**
     * Instead of reading: one short "tok", made here (a quick wooden knock), so no sound file and no voice are needed.
     * Same rules as reading: not during a call, screen and quiet mode as the driver chose. A sample always plays.
     */
    void tok(boolean sample) {
        main.post(() -> {
            if (!sample) {
                if (!settings.speech() || settings.soundMuted() || !screenOk() || quietNow()) return;
                if (audio.getMode() != AudioManager.MODE_NORMAL) return; // never over a call
                // Several rides at once: one tok
                if (SystemClock.elapsedRealtime() - lastTok < TOK_GAP_MS) return;
            }
            lastTok = SystemClock.elapsedRealtime();
            playTok();
        });
    }

    private void playTok() {
        try {
            int rate = 44100;
            int length = rate * TOK_MS / 1000;
            short[] pcm = new short[length];
            float volume = Math.max(0.1f, settings.speechVolume() / 100f) * 0.9f;
            for (int i = 0; i < length; i++) {
                double t = (double) i / rate;
                double attack = Math.min(1, t / 0.0015);
                double decay = Math.exp(-t / 0.018);
                double wave = Math.sin(2 * Math.PI * 950 * t) + 0.45 * Math.sin(2 * Math.PI * 1900 * t)
                        + 0.25 * Math.sin(2 * Math.PI * 520 * t);
                pcm[i] = (short) (wave / 1.7 * attack * decay * volume * Short.MAX_VALUE);
            }
            android.media.AudioTrack track = new android.media.AudioTrack.Builder()
                    .setAudioAttributes(attributes)
                    .setAudioFormat(new android.media.AudioFormat.Builder()
                            .setEncoding(android.media.AudioFormat.ENCODING_PCM_16BIT)
                            .setSampleRate(rate)
                            .setChannelMask(android.media.AudioFormat.CHANNEL_OUT_MONO)
                            .build())
                    .setTransferMode(android.media.AudioTrack.MODE_STATIC)
                    .setBufferSizeInBytes(length * 2)
                    .build();
            track.write(pcm, 0, length);
            audio.requestAudioFocus(focus);
            track.play();
            main.postDelayed(() -> {
                track.release();
                if (speaking == null) audio.abandonAudioFocusRequest(focus);
            }, TOK_MS + 400);
        } catch (RuntimeException e) {
            // No audio track: fall back to the beep
            Log.w(TAG, "tok failed", e);
            beep();
        }
    }

    /** Starts over, so a voice or engine the driver just installed is picked up. */
    void check() {
        main.post(() -> {
            if (speaking != null || (ready && !queue.isEmpty())) return;
            createEngine();
        });
    }

    private void createEngine() {
        ready = false;
        if (engine != null) engine.shutdown();
        // The callback can arrive before the constructor returns
        TextToSpeech[] created = new TextToSpeech[1];
        created[0] = new TextToSpeech(context, status -> main.post(() -> onInit(created[0], status)));
        engine = created[0];
    }

    private void onInit(TextToSpeech created, int status) {
        if (created == null || created != engine) return; // replaced meanwhile
        boolean hebrew = status == TextToSpeech.SUCCESS
                && (engine.setLanguage(new Locale("he", "IL")) >= TextToSpeech.LANG_AVAILABLE
                        || engine.setLanguage(new Locale("iw", "IL")) >= TextToSpeech.LANG_AVAILABLE);
        if (hebrew) {
            engine.setAudioAttributes(attributes);
            engine.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override
                public void onStart(String id) {}

                @Override
                public void onDone(String id) {
                    main.post(() -> finished(id));
                }

                @SuppressWarnings("deprecation")
                @Override
                public void onError(String id) {
                    main.post(() -> finished(id));
                }
            });
        }
        ready = hebrew;
        voice = hebrew ? "ready" : "missing";
        MainActivity.voiceChanged();
        if (hebrew) next();
        else queue.clear();
    }

    void announce(JSONObject ride) {
        if (!settings.speech() || settings.soundMuted() || !screenOk()) return;
        if (settings.tokOnly()) {
            tok(false);
            return;
        }
        boolean checked = ride.optBoolean("checked");
        String mode = settings.speechMode();
        double price = checked && settings.speakPrice() ? ride.optDouble("price", 0) : 0;
        // Only where from and where to, as the server summarised it
        // Two modes: "detail" (pickup, drop, time, car) and "short" (only where from and where to)
        boolean detail = !"short".equals(mode);
        // The server sends the parts; what is read follows the driver's choices in the settings
        String composed = compose(ride.optJSONObject("speech"), detail);
        String spoken = composed != null ? composed : ride.optString(detail ? "spokenDetail" : "spoken");
        String text = !spoken.isEmpty()
                ? SpeechText.summary(spoken, price, detail ? 24 : 12)
                : SpeechText.announcement(ride.optString("text"),
                        checked ? ride.optString("from") : "", checked ? ride.optString("to") : "",
                        price, true);
        Line line = new Line(text, false);
        main.post(() -> add(line));
    }

    /** Same as composeSpeech on the server. null = an older server without parts. */
    String compose(JSONObject parts, boolean detail) {
        if (parts == null) return null;
        String route = parts.optString(detail ? "route" : "short");
        String title = parts.optString("title");
        java.util.List<String> list = new java.util.ArrayList<>();
        // An internal ride without an address: the title is the whole route
        if (!title.isEmpty() && (settings.speakPart("title") || route.isEmpty())) list.add(title);
        list.add(route);
        if (detail) {
            if (settings.speakPart("pickup")) list.add(parts.optString("pickup"));
            String when = parts.optString("when");
            String group = parts.optString("whenGroup");
            if (!when.isEmpty() && !group.isEmpty() && settings.speakPart(group)) list.add(when);
            org.json.JSONArray extras = parts.optJSONArray("extras");
            if (extras != null && settings.speakPart("extras")) for (int i = 0; i < extras.length(); i++) list.add(extras.optString(i));
        }
        StringBuilder line = new StringBuilder();
        for (String piece : list) {
            if (piece == null || piece.trim().isEmpty()) continue;
            if (line.length() > 0) line.append(". ");
            line.append(piece.trim());
        }
        return line.toString();
    }

    void say(String text) {
        Line line = new Line(SpeechText.announcement(text, "", "", 0, false), true);
        main.post(() -> {
            halt();
            add(line);
        });
    }

    void stop() {
        main.post(this::halt);
    }

    private void halt() {
        queue.clear();
        speaking = null;
        speakingId = null;
        main.removeCallbacks(retryNext);
        if (engine != null && ready) engine.stop();
        audio.abandonAudioFocusRequest(focus);
    }

    private void add(Line line) {
        if (line.text.isEmpty()) return;
        while (queue.size() >= MAX_QUEUE) queue.poll();
        queue.add(line);
        if (engine == null || "missing".equals(voice)) createEngine();
        else if (ready) next();
    }

    private void next() {
        main.removeCallbacks(retryNext);
        if (!ready || speaking != null) return;

        Line line;
        while ((line = queue.peek()) != null) {
            if (line.manual) break;
            boolean stale = SystemClock.elapsedRealtime() - line.createdAt > STALE_MS;
            if (!stale && settings.speech() && screenOk() && !quietNow()) break;
            queue.poll();
        }
        if (line == null) {
            audio.abandonAudioFocusRequest(focus);
            return;
        }
        // Never over a call. Only the newest ride waits, the rest stay in the list without being read
        if (!line.manual && audio.getMode() != AudioManager.MODE_NORMAL) {
            waitedForCall = true;
            Line newest = queue.peekLast();
            queue.clear();
            if (newest != null) queue.add(newest);
            audio.abandonAudioFocusRequest(focus);
            main.postDelayed(retryNext, CALL_RETRY_MS);
            return;
        }
        // The call ended: no reading of a backlog. The newest ride only if it came in the last minute
        if (waitedForCall) {
            waitedForCall = false;
            Line newest = queue.peekLast();
            queue.clear();
            if (newest != null && (newest.manual || SystemClock.elapsedRealtime() - newest.createdAt <= AFTER_CALL_MS)) queue.add(newest);
            line = queue.peek();
            if (line == null) {
                audio.abandonAudioFocusRequest(focus);
                return;
            }
        }

        queue.poll();
        Line current = line;
        speaking = current;
        audio.requestAudioFocus(focus);
        beep();
        main.postDelayed(() -> speak(current), AFTER_BEEP_MS);
    }

    private void beep() {
        try {
            int volume = Math.max(5, 80 * settings.speechVolume() / 100);
            if (tone == null || toneVolume != volume) {
                if (tone != null) tone.release();
                tone = new ToneGenerator(AudioManager.STREAM_MUSIC, volume);
                toneVolume = volume;
            }
            tone.startTone(ToneGenerator.TONE_PROP_BEEP, BEEP_MS);
        } catch (RuntimeException e) {
            // No tone available: the ride is still read
            Log.w(TAG, "beep failed", e);
            tone = null;
        }
    }

    private void speak(Line line) {
        if (speaking != line) return; // stopped during the beep
        if (!line.manual && !screenOk()) {
            halt();
            return;
        }
        String id = "ride-" + (++nextId);
        speakingId = id;
        String rate = settings.speechRate();
        engine.setSpeechRate("slow".equals(rate) ? 0.8f : "fast".equals(rate) ? 1.3f : 1f);
        Bundle params = new Bundle();
        params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, settings.speechVolume() / 100f);
        if (engine.speak(line.text, TextToSpeech.QUEUE_FLUSH, params, id) != TextToSpeech.SUCCESS) {
            speaking = null;
            speakingId = null;
            // The phone can kill the voice engine in the background
            if (!line.retried) {
                line.retried = true;
                queue.addFirst(line);
                createEngine();
            } else {
                next();
            }
            return;
        }
        // An engine that never reports back must not block the next rides
        main.postDelayed(() -> finished(id), 30000);
    }

    private void finished(String id) {
        if (!id.equals(speakingId)) return;
        speakingId = null;
        speaking = null;
        next();
    }

    /** Screen on, or the driver asked to hear rides also with the screen off. */
    private boolean screenOk() {
        return power.isInteractive() || settings.speakScreenOff();
    }

    /** Only when the driver asked for it: silent mode or Do Not Disturb. */
    private boolean quietNow() {
        if (!settings.respectQuiet()) return false;
        if (audio.getRingerMode() == AudioManager.RINGER_MODE_SILENT) return true;
        int filter = context.getSystemService(NotificationManager.class).getCurrentInterruptionFilter();
        return filter != NotificationManager.INTERRUPTION_FILTER_ALL
                && filter != NotificationManager.INTERRUPTION_FILTER_UNKNOWN;
    }
}
