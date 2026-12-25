package app.notes.android;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import androidx.core.content.ContextCompat;

/** A task's alarm going off (TaskAlarms) starts the ringing; after a restart, sets them again. */
public class AlarmReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(action) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            TaskAlarms.restore(context);
            return;
        }
        if (!TaskAlarms.RING.equals(action)) return;
        Intent ring = new Intent(context, AlarmService.class).setAction(AlarmService.START);
        ring.putExtras(intent);
        // Allowed from the background: an alarm clock going off may start a foreground service.
        ContextCompat.startForegroundService(context, ring);
    }
}
