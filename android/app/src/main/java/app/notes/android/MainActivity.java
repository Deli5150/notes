package app.notes.android;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    /** Opens on a new Quick Note (the Quick Settings tile, the app icon's shortcut). */
    public static final String NEW_NOTE = "app.notes.android.NEW_NOTE";
    /** Opens on a new note that starts recording (its Quick Settings tile, the icon's shortcut). */
    public static final String START_RECORDING = "app.notes.android.START_RECORDING";
    /** Opens on the New Task form (its Quick Settings tile, the icon's shortcut). */
    public static final String NEW_TASK = "app.notes.android.NEW_TASK";
    /** Opens Tasks on a day (a task's alarm: its notification, the next-alarm clock). */
    public static final String OPEN_DAY = "app.notes.android.OPEN_DAY";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NotesNativePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
