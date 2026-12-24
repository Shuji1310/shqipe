package io.github.shuji1310.shqipe;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.util.Log;

import org.json.JSONObject;

import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;

/** The daily reminder. The web part hands over what it needs (save); an alarm does the rest. */
public class ReminderReceiver extends BroadcastReceiver {
    static final String REMIND = "io.github.shuji1310.shqipe.REMIND";
    private static final String CHANNEL = "reminder";

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("reminder", Context.MODE_PRIVATE); }

    /** state = { on, hour, streak, last:'YYYY-MM-DD' | null } */
    static void save(Context c, JSONObject state) {
        prefs(c).edit()
            .putBoolean("on", state.optBoolean("on"))
            .putInt("hour", Math.max(0, Math.min(23, state.optInt("hour", 19))))
            .putInt("streak", state.optInt("streak"))
            .putString("last", state.isNull("last") ? "" : state.optString("last"))
            .apply();
        schedule(c);
    }

    private static PendingIntent alarm(Context c, int id) {
        return PendingIntent.getBroadcast(c, id, new Intent(c, ReminderReceiver.class).setAction(REMIND),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static void schedule(Context c) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        if (!prefs(c).getBoolean("on", false)) { am.cancel(alarm(c, 1)); am.cancel(alarm(c, 2)); return; }
        ZonedDateTime now = ZonedDateTime.now();
        ZonedDateTime at = LocalDate.now().atTime(LocalTime.of(prefs(c).getInt("hour", 19), 0)).atZone(ZoneId.systemDefault());
        if (!at.isAfter(now)) at = at.plusDays(1);
        // Exact alarms are reserved for clocks and calendars, so two ordinary ones: the first comes within
        // ten minutes but not on a sleeping phone, the second also then, up to an hour late. One reminder a day.
        long t = at.toInstant().toEpochMilli();
        am.setWindow(AlarmManager.RTC_WAKEUP, t, 10 * 60_000L, alarm(c, 1));
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, t, alarm(c, 2));
    }

    @Override public void onReceive(Context c, Intent intent) {
        if (REMIND.equals(intent.getAction())) {
            SharedPreferences p = prefs(c);
            String today = LocalDate.now().toString();
            String last = p.getString("last", "");
            boolean due = p.getBoolean("on", false) && !last.equals(today) && !today.equals(p.getString("shown", ""));
            Log.i("ShqipeReminder", (due ? "shown" : "quiet") + ", last practice " + last);
            if (due) {
                p.edit().putString("shown", today).apply();
                show(c, last.equals(LocalDate.now().minusDays(1).toString()) ? p.getInt("streak", 0) : 0);
            }
        }
        schedule(c); // the next day; also after a restart, an update or a changed clock
    }

    /** Same words as reminder-core.js */
    static void show(Context c, int streak) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        NotificationChannel ch = new NotificationChannel(CHANNEL, c.getString(R.string.channel_name), NotificationManager.IMPORTANCE_DEFAULT);
        ch.setDescription(c.getString(R.string.channel_text));
        nm.createNotificationChannel(ch);
        PendingIntent open = PendingIntent.getActivity(c, 2, new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE);
        nm.notify(1, new Notification.Builder(c, CHANNEL)
            .setSmallIcon(R.drawable.ic_bird)
            .setColor(c.getColor(R.color.brand))
            .setContentTitle(streak > 0 ? "🔥 Keep your " + streak + "-day streak" : "🦅 Time for a little Albanian")
            .setContentText(streak > 0 ? "You have not practised today. One short lesson is enough." : "Five minutes today starts a new streak.")
            .setContentIntent(open)
            .setAutoCancel(true)
            .build());
    }
}
