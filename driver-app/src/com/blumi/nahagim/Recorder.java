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
    }

    /** Stops and returns the file, or null if nothing usable was recorded (too short or failed). */
    synchronized File stop() {
        if (recorder == null) return null;
        MediaRecorder r = recorder;
        recorder = null;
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
