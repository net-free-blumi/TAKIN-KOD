package com.blumi.nahagim;

import android.content.Context;
import android.media.MediaRecorder;
import android.os.Build;
import android.os.SystemClock;

import java.io.File;

/**
 * A voice message for the dispatcher: Opus in Ogg like WhatsApp (Android 10+), AAC in MP4 on older phones.
 * One recording at a time, in the app's cache; it is deleted after sending or cancelling.
 */
final class Recorder {
    static final long MAX_MS = 5 * 60 * 1000L;

    private MediaRecorder recorder;
    private File file;
    private String mime = "";
    private long startedAt;
    // the mic level every 100ms: live bars while recording, and WhatsApp's waveform when sending
    private final java.util.ArrayList<Integer> levels = new java.util.ArrayList<>();
    private java.util.concurrent.ScheduledExecutorService sampler;
    private volatile int level;
    private byte[] lastWaveform = new byte[0];

    private void sample() {
        int amplitude;
        synchronized (this) { // stop() releases the recorder under the same lock
            if (recorder == null) return;
            try {
                amplitude = recorder.getMaxAmplitude(); // 0-32767 since the last call
            } catch (RuntimeException e) {
                return;
            }
        }
        // like a VU meter: quiet speech still shows, loud does not clip at once
        int value = (int) Math.round(Math.min(100, Math.sqrt(amplitude / 32767.0) * 130));
        level = value;
        synchronized (levels) {
            if (levels.size() < MAX_MS / 100) levels.add(value);
        }
    }

    /** 0-100, the latest mic level. */
    int level() {
        return recorder == null ? 0 : level;
    }

    /** 64 values 0-100 for WhatsApp's voice-message bars, from the last stopped recording. */
    byte[] waveform() {
        return lastWaveform;
    }

    private byte[] buildWaveform() {
        synchronized (levels) {
            int n = levels.size();
            if (n == 0) return new byte[0];
            byte[] out = new byte[64];
            int peak = 1;
            for (int v : levels) peak = Math.max(peak, v);
            for (int i = 0; i < 64; i++) {
                int from = i * n / 64;
                int to = Math.max(from + 1, (i + 1) * n / 64);
                int max = 0;
                for (int j = from; j < to && j < n; j++) max = Math.max(max, levels.get(j));
                out[i] = (byte) Math.round(max * 100.0 / peak);
            }
            return out;
        }
    }

    synchronized boolean recording() {
        return recorder != null;
    }

    synchronized void start(Context context) throws Exception {
        cancel();
        boolean ogg = Build.VERSION.SDK_INT >= 29;
        file = new File(CaptureProvider.folder(context), "voice-" + System.currentTimeMillis() + (ogg ? ".ogg" : ".m4a"));
        mime = ogg ? "audio/ogg" : "audio/mp4";
        MediaRecorder r = Build.VERSION.SDK_INT >= 31 ? new MediaRecorder(context) : new MediaRecorder();
        try {
            r.setAudioSource(MediaRecorder.AudioSource.MIC);
            if (ogg) {
                r.setOutputFormat(MediaRecorder.OutputFormat.OGG);
                r.setAudioEncoder(MediaRecorder.AudioEncoder.OPUS);
            } else {
                r.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
                r.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            }
            r.setAudioChannels(1);
            r.setAudioSamplingRate(ogg ? 48000 : 44100);
            r.setAudioEncodingBitRate(32000);
            r.setMaxDuration((int) MAX_MS);
            r.setOutputFile(file.getAbsolutePath());
            r.prepare();
            r.start();
        } catch (Exception e) {
            r.release();
            file.delete();
            file = null;
            throw e;
        }
        recorder = r;
        startedAt = SystemClock.elapsedRealtime();
        synchronized (levels) {
            levels.clear();
        }
        level = 0;
        sampler = java.util.concurrent.Executors.newSingleThreadScheduledExecutor();
        sampler.scheduleAtFixedRate(this::sample, 100, 100, java.util.concurrent.TimeUnit.MILLISECONDS);
    }

    /** Stops and returns the file, or null if nothing usable was recorded (too short or failed). */
    synchronized File stop() {
        if (recorder == null) return null;
        MediaRecorder r = recorder;
        recorder = null;
        if (sampler != null) sampler.shutdownNow();
        sampler = null;
        level = 0;
        lastWaveform = buildWaveform();
        boolean ok = SystemClock.elapsedRealtime() - startedAt >= 700;
        try {
            r.stop();
        } catch (RuntimeException e) {
            ok = false; // stopped right after starting: no audio
        } finally {
            r.release();
        }
        if (!ok || file == null || file.length() == 0) {
            if (file != null) file.delete();
            file = null;
            return null;
        }
        File done = file;
        file = null;
        return done;
    }

    String mime() {
        return mime;
    }

    synchronized void cancel() {
        File f = stop();
        if (f != null) f.delete();
    }
}
