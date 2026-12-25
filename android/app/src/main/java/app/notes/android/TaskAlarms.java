package app.notes.android;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Tasks' reminders with Alarm on (src/lib/reminders.ts). Unlike other reminders they don't go
 * through the notifications plugin: Notes rings them itself, like a clock app, because a
 * notification's sound plays once and phones (Samsung's) may keep it quiet in silent mode.
 *
 * Each is an AlarmManager alarm clock (exact, wakes the phone, shown as the next alarm), which
 * starts {@link AlarmReceiver} → {@link AlarmService}: our sound on the alarm stream, looping,
 * with vibration and a notification with Stop, until it's stopped or two minutes pass.
 *
 * The list is kept in shared preferences so the alarms can be set again after a restart
 * (AlarmReceiver on BOOT_COMPLETED), before Notes is opened.
 */
final class TaskAlarms {
    private static final String PREFS = "task-alarms";
    private static final String LIST = "list";
    static final String RING = "app.notes.android.RING_ALARM";

    private TaskAlarms() {}

    /** Replaces every scheduled alarm with these: [{ id, at, title, body, day }]. */
    static void set(Context context, JSONArray alarms) {
        cancelAll(context);
        prefs(context).edit().putString(LIST, alarms.toString()).apply();
        schedule(context, alarms);
    }

    /** Sets the saved ones again (after a restart). */
    static void restore(Context context) {
        try {
            schedule(context, new JSONArray(prefs(context).getString(LIST, "[]")));
        } catch (Exception ignored) {}
    }

    private static void schedule(Context context, JSONArray alarms) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        long now = System.currentTimeMillis();
        for (int i = 0; i < alarms.length(); i++) {
            JSONObject a = alarms.optJSONObject(i);
            if (a == null) continue;
            long at = a.optLong("at");
            if (at <= now) continue;
            PendingIntent ring = ringIntent(context, a);
            PendingIntent show = PendingIntent.getActivity(context, a.optInt("id"), openIntent(context, a.optString("day")), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            try {
                am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, show), ring);
            } catch (SecurityException e) {
                // No exact alarms allowed (Android 12 with the permission turned off): close enough.
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, ring);
            }
        }
    }

    private static void cancelAll(Context context) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        try {
            JSONArray old = new JSONArray(prefs(context).getString(LIST, "[]"));
            for (int i = 0; i < old.length(); i++) {
                JSONObject a = old.optJSONObject(i);
                if (a != null) am.cancel(ringIntent(context, a));
            }
        } catch (Exception ignored) {}
    }

    private static PendingIntent ringIntent(Context context, JSONObject a) {
        Intent i = new Intent(context, AlarmReceiver.class).setAction(RING);
        i.putExtra("id", a.optInt("id"));
        i.putExtra("title", a.optString("title", "Reminder"));
        i.putExtra("body", a.optString("body", ""));
        i.putExtra("day", a.optString("day", ""));
        return PendingIntent.getBroadcast(context, a.optInt("id"), i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Opens Notes on Tasks, on that day (NotesNativePlugin hears OPEN_DAY). */
    static Intent openIntent(Context context, String day) {
        Intent i = new Intent(context, MainActivity.class).setAction(MainActivity.OPEN_DAY);
        i.putExtra("day", day);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return i;
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
