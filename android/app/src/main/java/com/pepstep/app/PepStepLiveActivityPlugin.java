package com.pepstep.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.service.notification.StatusBarNotification;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "PepStepLiveActivity")
public class PepStepLiveActivityPlugin extends Plugin {
    static final String CHANNEL_ID = "pepstep-day";
    static final int NOTIFICATION_ID = 1601;
    private static final String EXTRA_DAY = "pepstep_day";

    @PluginMethod
    public void start(PluginCall call) {
        show(call);
    }

    @PluginMethod
    public void update(PluginCall call) {
        show(call);
    }

    @PluginMethod
    public void end(PluginCall call) {
        NotificationManager manager = manager();
        if (manager != null) manager.cancel(NOTIFICATION_ID);
        JSObject result = new JSObject();
        result.put("supported", true);
        result.put("running", false);
        call.resolve(result);
    }

    @PluginMethod
    public void status(PluginCall call) {
        NotificationManager manager = manager();
        String day = "";
        boolean running = false;
        if (manager != null) {
            for (StatusBarNotification notification : manager.getActiveNotifications()) {
                if (notification.getId() != NOTIFICATION_ID) continue;
                running = true;
                if (notification.getNotification().extras != null) {
                    day = notification.getNotification().extras.getString(EXTRA_DAY, "");
                }
            }
        }
        JSObject result = new JSObject();
        result.put("supported", true);
        result.put("running", running);
        result.put("day", day);
        result.put("activitiesEnabled", notificationsAllowed());
        call.resolve(result);
    }

    private void show(PluginCall call) {
        Context context = getContext();
        JSObject result = new JSObject();
        result.put("supported", true);
        if (context == null || !notificationsAllowed()) {
            result.put("running", false);
            result.put("started", false);
            result.put("activitiesEnabled", false);
            call.resolve(result);
            return;
        }
        Double dismissAtValue = call.getDouble("dismissAt", 0d);
        long dismissAt = dismissAtValue == null ? 0L : dismissAtValue.longValue();
        long remaining = dismissAt - System.currentTimeMillis();
        if (remaining <= 0) {
            NotificationManager manager = manager();
            if (manager != null) manager.cancel(NOTIFICATION_ID);
            result.put("running", false);
            result.put("started", false);
            result.put("activitiesEnabled", true);
            call.resolve(result);
            return;
        }

        ensureChannel(context);
        String calorieLine = call.getString("calorieLine", "Calories left");
        String macroLine = call.getString("macroLine", "");
        String workoutLine = call.getString("workoutLine", "");
        String day = call.getString("day", "");
        double progress = call.getDouble("progress", 0d);
        int percent = (int) Math.round(Math.min(1d, Math.max(0d, progress)) * 100d);
        boolean hasMacros = macroLine != null && !macroLine.isEmpty();
        boolean hasWorkout = workoutLine != null && !workoutLine.isEmpty();
        String body = hasMacros ? macroLine : "Longevity is Movement";
        String detail = body;
        if (hasWorkout) detail = hasMacros ? macroLine + "\n" + workoutLine : workoutLine;

        Intent intent = new Intent(context, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pending = PendingIntent.getActivity(
            context,
            0,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Notification notification = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_day)
            .setColor(0xFF0A2540)
            .setContentTitle(calorieLine)
            .setContentText(body)
            .setSubText(hasWorkout ? workoutLine : null)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(detail))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setProgress(100, percent, false)
            .setContentIntent(pending)
            .setTimeoutAfter(remaining)
            .build();
        if (notification.extras != null) {
            notification.extras.putString(EXTRA_DAY, day == null ? "" : day);
        }

        NotificationManager manager = manager();
        if (manager != null) manager.notify(NOTIFICATION_ID, notification);
        result.put("running", true);
        result.put("started", true);
        result.put("activitiesEnabled", true);
        result.put("day", day);
        call.resolve(result);
    }

    private void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = manager();
        if (manager == null || manager.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Today",
            NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("Calories left for today. Quiet, with no sound.");
        channel.setSound(null, null);
        channel.enableVibration(false);
        channel.setShowBadge(false);
        manager.createNotificationChannel(channel);
    }

    private boolean notificationsAllowed() {
        Context context = getContext();
        if (context == null) return false;
        NotificationManager manager = manager();
        if (manager != null && !manager.areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT < 33) return true;
        return ContextCompat.checkSelfPermission(context, android.Manifest.permission.POST_NOTIFICATIONS)
            == PackageManager.PERMISSION_GRANTED;
    }

    private NotificationManager manager() {
        Context context = getContext();
        if (context == null) return null;
        return (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
    }
}
