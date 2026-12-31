package app.notes.android;

import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.provider.CalendarContract;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Set;
import org.json.JSONObject;

/**
 * Tasks in Google Calendar (user's request, 2026-12-30): Notes writes each dated task as an event
 * in a Google calendar on the phone, through Android's calendar provider, and the phone's own
 * Google account sync takes it to Google Calendar everywhere. No Google sign-in, so no OAuth
 * verification. One way: the page (src/lib/calendar.ts) sends the whole list of events it wants;
 * this adds, changes and removes Notes' events to match. Which event belongs to which task is kept
 * in prefs ({ key: { id, sig } }), and each event is also marked with CUSTOM_APP_URI
 * deltanotes://task/<key> so it's found again if the prefs are lost.
 */
final class CalendarSync {
    private static final String PREFS = "calendar-sync";
    private static final String MAP = "events";
    private static final String URI_PREFIX = "deltanotes://task/";

    private CalendarSync() {}

    /** The Google calendars Notes may write to; the account's main one is marked primary. */
    static JSArray calendars(Context ctx) {
        JSArray out = new JSArray();
        String[] cols = {
            CalendarContract.Calendars._ID,
            CalendarContract.Calendars.CALENDAR_DISPLAY_NAME,
            CalendarContract.Calendars.ACCOUNT_NAME,
            CalendarContract.Calendars.OWNER_ACCOUNT,
            CalendarContract.Calendars.IS_PRIMARY,
        };
        String where = CalendarContract.Calendars.ACCOUNT_TYPE + " = ? AND " + CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL + " >= ?";
        String[] args = { "com.google", String.valueOf(CalendarContract.Calendars.CAL_ACCESS_CONTRIBUTOR) };
        try (Cursor c = ctx.getContentResolver().query(CalendarContract.Calendars.CONTENT_URI, cols, where, args, null)) {
            while (c != null && c.moveToNext()) {
                String name = c.getString(1);
                String account = c.getString(2);
                String owner = c.getString(3);
                boolean primary = (!c.isNull(4) && c.getInt(4) == 1) || (account != null && account.equals(owner) && account.equals(name));
                JSObject o = new JSObject();
                o.put("id", String.valueOf(c.getLong(0)));
                o.put("name", name);
                o.put("account", account);
                o.put("primary", primary);
                out.put(o);
            }
        }
        return out;
    }

    /** Make Notes' events match `events` (each { key, title, description, allDay, start, end, timeZone }). */
    static JSObject sync(Context ctx, long calendarId, JSArray events) throws Exception {
        ContentResolver cr = ctx.getContentResolver();
        JSONObject map = load(ctx);
        Set<String> wanted = new HashSet<>();
        int added = 0, changed = 0, removed = 0;
        for (int i = 0; i < events.length(); i++) {
            JSONObject e = events.getJSONObject(i);
            String key = e.getString("key");
            wanted.add(key);
            String sig = calendarId + "|" + e.optString("title") + "|" + e.optString("description") + "|" + e.optBoolean("allDay") + "|" + e.optLong("start") + "|" + e.optLong("end") + "|" + e.optString("timeZone");
            JSONObject had = map.optJSONObject(key);
            long id = had != null ? had.optLong("id", -1) : -1;
            boolean exists = id > 0 && exists(cr, id);
            if (had != null && sig.equals(had.optString("sig"))) {
                // Unchanged. If it was deleted in Calendar, leave it deleted until the task changes.
                continue;
            }
            // Moved to another calendar: a new event there (an event can't change calendars).
            if (exists && had.optLong("cal", calendarId) != calendarId) {
                cr.delete(ContentUris.withAppendedId(CalendarContract.Events.CONTENT_URI, id), null, null);
                exists = false;
                id = -1;
            }
            if (!exists) id = find(cr, calendarId, key);
            ContentValues v = values(ctx, calendarId, key, e);
            if (id > 0 && exists(cr, id)) {
                cr.update(ContentUris.withAppendedId(CalendarContract.Events.CONTENT_URI, id), v, null, null);
                changed++;
            } else {
                Uri made = cr.insert(CalendarContract.Events.CONTENT_URI, v);
                if (made == null) throw new Exception("the calendar didn't take the event");
                id = ContentUris.parseId(made);
                added++;
            }
            JSONObject now = new JSONObject();
            now.put("id", id);
            now.put("sig", sig);
            now.put("cal", calendarId);
            map.put(key, now);
        }
        // Tasks that are done, archived, deleted or lost their day.
        for (Iterator<String> it = map.keys(); it.hasNext(); ) {
            String key = it.next();
            if (wanted.contains(key)) continue;
            long id = map.optJSONObject(key) != null ? map.optJSONObject(key).optLong("id", -1) : -1;
            if (id > 0) cr.delete(ContentUris.withAppendedId(CalendarContract.Events.CONTENT_URI, id), null, null);
            it.remove();
            removed++;
        }
        save(ctx, map);
        if (added + changed + removed > 0) syncNow(ctx, calendarId);
        JSObject r = new JSObject();
        r.put("added", added);
        r.put("changed", changed);
        r.put("removed", removed);
        return r;
    }

    /** Remove every event Notes made (turning it off). */
    static int clear(Context ctx) throws Exception {
        ContentResolver cr = ctx.getContentResolver();
        JSONObject map = load(ctx);
        int n = 0;
        for (Iterator<String> it = map.keys(); it.hasNext(); ) {
            JSONObject o = map.optJSONObject(it.next());
            long id = o != null ? o.optLong("id", -1) : -1;
            if (id > 0) n += cr.delete(ContentUris.withAppendedId(CalendarContract.Events.CONTENT_URI, id), null, null);
        }
        // Any the prefs lost track of.
        n += cr.delete(CalendarContract.Events.CONTENT_URI, CalendarContract.Events.CUSTOM_APP_PACKAGE + " = ?", new String[] { ctx.getPackageName() });
        save(ctx, new JSONObject());
        return n;
    }

    /**
     * Asks Android to send the calendar's changes to Google now, rather than whenever the account's
     * own sync next runs (which can take minutes), so the task shows in Google Calendar on the web and
     * other devices straight away. The phone's Calendar app reads the provider, so it has them already.
     */
    static void syncNow(Context ctx, long calendarId) {
        String[] cols = { CalendarContract.Calendars.ACCOUNT_NAME, CalendarContract.Calendars.ACCOUNT_TYPE };
        try (Cursor c = ctx.getContentResolver().query(ContentUris.withAppendedId(CalendarContract.Calendars.CONTENT_URI, calendarId), cols, null, null, null)) {
            if (c == null || !c.moveToFirst()) return;
            android.os.Bundle extras = new android.os.Bundle();
            extras.putBoolean(ContentResolver.SYNC_EXTRAS_MANUAL, true);
            extras.putBoolean(ContentResolver.SYNC_EXTRAS_EXPEDITED, true);
            ContentResolver.requestSync(new android.accounts.Account(c.getString(0), c.getString(1)), CalendarContract.AUTHORITY, extras);
        } catch (Exception e) {
            android.util.Log.w("NotesCalendar", "Couldn't ask for a calendar sync", e);
        }
    }

    private static ContentValues values(Context ctx, long calendarId, String key, JSONObject e) {
        ContentValues v = new ContentValues();
        v.put(CalendarContract.Events.CALENDAR_ID, calendarId);
        v.put(CalendarContract.Events.TITLE, e.optString("title"));
        v.put(CalendarContract.Events.DESCRIPTION, e.optString("description"));
        v.put(CalendarContract.Events.DTSTART, e.optLong("start"));
        v.put(CalendarContract.Events.DTEND, e.optLong("end"));
        boolean allDay = e.optBoolean("allDay");
        v.put(CalendarContract.Events.ALL_DAY, allDay ? 1 : 0);
        v.put(CalendarContract.Events.EVENT_TIMEZONE, allDay ? "UTC" : e.optString("timeZone", java.util.TimeZone.getDefault().getID()));
        // Notes sends its own reminder; the event shouldn't ring as well.
        v.put(CalendarContract.Events.HAS_ALARM, 0);
        v.put(CalendarContract.Events.AVAILABILITY, CalendarContract.Events.AVAILABILITY_FREE);
        v.put(CalendarContract.Events.CUSTOM_APP_PACKAGE, ctx.getPackageName());
        v.put(CalendarContract.Events.CUSTOM_APP_URI, URI_PREFIX + key);
        return v;
    }

    private static boolean exists(ContentResolver cr, long id) {
        String[] cols = { CalendarContract.Events._ID };
        try (Cursor c = cr.query(ContentUris.withAppendedId(CalendarContract.Events.CONTENT_URI, id), cols, CalendarContract.Events.DELETED + " = 0", null, null)) {
            return c != null && c.moveToFirst();
        }
    }

    private static long find(ContentResolver cr, long calendarId, String key) {
        String[] cols = { CalendarContract.Events._ID };
        String where = CalendarContract.Events.CUSTOM_APP_URI + " = ? AND " + CalendarContract.Events.CALENDAR_ID + " = ? AND " + CalendarContract.Events.DELETED + " = 0";
        try (Cursor c = cr.query(CalendarContract.Events.CONTENT_URI, cols, where, new String[] { URI_PREFIX + key, String.valueOf(calendarId) }, null)) {
            return c != null && c.moveToFirst() ? c.getLong(0) : -1;
        }
    }

    private static JSONObject load(Context ctx) {
        try {
            return new JSONObject(prefs(ctx).getString(MAP, "{}"));
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    private static void save(Context ctx, JSONObject map) {
        prefs(ctx).edit().putString(MAP, map.toString()).apply();
    }

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
