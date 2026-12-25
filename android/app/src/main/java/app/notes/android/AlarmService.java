package app.notes.android;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import androidx.core.app.NotificationCompat;

/**
 * Rings a task's alarm (TaskAlarms): res/raw/task_alarm.mp3 on the alarm stream (alarm volume,
 * heard in silent mode), looping, with vibration, and a notification with Stop. Tapping the
 * notification opens Tasks on its day; either stops it. It stops by itself after two minutes.
 * A second alarm while one rings takes over its notification.
 */
public class AlarmService extends Service {
    static final String START = "app.notes.android.ALARM_START";
    static final String STOP = "app.notes.android.ALARM_STOP";
    /** Its notification's channel: silent itself, the service plays the sound. */
    static final String CHANNEL = "task-alarm-ringing";
    private static final int NOTIFICATION_ID = 7_000_001;
    private static final long MAX_MS = 2 * 60_000;

    private MediaPlayer player;
    private Vibrator vibrator;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable timeout = this::stopRinging;

    /** Stops a ringing alarm, if there is one (the app was opened, the page asked). */
    static void stop(Context context) {
        context.startService(new Intent(context, AlarmService.class).setAction(STOP));
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || STOP.equals(intent.getAction())) {
            stopRinging();
            return START_NOT_STICKY;
        }
        String title = intent.getStringExtra("title");
        String body = intent.getStringExtra("body");
        String day = intent.getStringExtra("day");
        Notification n = notification(title == null || title.isEmpty() ? "Reminder" : title, body == null ? "" : body, day);
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        else startForeground(NOTIFICATION_ID, n);
        ring();
        handler.removeCallbacks(timeout);
        handler.postDelayed(timeout, MAX_MS);
        return START_NOT_STICKY;
    }

    private void ring() {
        if (player == null) {
            try {
                MediaPlayer p = new MediaPlayer();
                p.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
                p.setDataSource(this, Uri.parse("android.resource://" + getPackageName() + "/" + R.raw.task_alarm));
                p.setLooping(true);
                p.prepare();
                p.start();
                player = p;
            } catch (Exception e) {
                android.util.Log.w("Notes", "The alarm couldn't play", e);
            }
        }
        if (vibrator == null) {
            vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            if (vibrator != null && vibrator.hasVibrator()) {
                long[] pattern = { 0, 700, 500 };
                if (Build.VERSION.SDK_INT >= 26) vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0), new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build());
                else vibrator.vibrate(pattern, 0);
            }
        }
    }

    private void stopRinging() {
        handler.removeCallbacks(timeout);
        if (player != null) {
            try {
                player.stop();
            } catch (Exception ignored) {}
            player.release();
            player = null;
        }
        if (vibrator != null) {
            vibrator.cancel();
            vibrator = null;
        }
        stopForeground(true);
        stopSelf();
    }

    private Notification notification(String title, String body, String day) {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm != null && nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel c = new NotificationChannel(CHANNEL, "Task alarms", NotificationManager.IMPORTANCE_HIGH);
            c.setDescription("Tasks' reminders with Alarm on, while they ring");
            c.setSound(null, null);
            c.enableVibration(false);
            c.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            c.setBypassDnd(true);
            nm.createNotificationChannel(c);
        }
        PendingIntent open = PendingIntent.getActivity(this, 1, TaskAlarms.openIntent(this, day), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop = PendingIntent.getService(this, 2, new Intent(this, AlarmService.class).setAction(STOP), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_tile_task)
            .setContentTitle(title)
            .setContentText(body)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(true)
            .setContentIntent(open)
            .setDeleteIntent(stop)
            .addAction(0, "Stop", stop)
            .build();
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(timeout);
        if (player != null) {
            player.release();
            player = null;
        }
        if (vibrator != null) vibrator.cancel();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
