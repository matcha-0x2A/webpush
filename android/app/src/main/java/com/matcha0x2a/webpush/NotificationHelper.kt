package com.matcha0x2a.webpush

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import org.json.JSONObject
import org.unifiedpush.android.connector.data.PushEndpoint

object NotificationHelper {
    const val CHANNEL_ID = "webpush_test_channel"
    const val ACTION_UP_EVENT = "com.matcha0x2a.webpush.UP_EVENT"
    const val EXTRA_EVENT_JSON = "event_json"

    private const val PREFS_NAME = "webpush_prefs"
    private const val KEY_UP_SUBSCRIPTION = "up_subscription_json"

    fun ensureChannel(context: Context) {
        val channel = NotificationChannel(
            CHANNEL_ID,
            "Web Push Test",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Notifications de test Web Push"
        }
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(channel)
    }

    fun showNotification(context: Context, title: String, body: String) {
        ensureChannel(context)
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pendingIntent = PendingIntent.getActivity(
            context,
            0,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title.ifBlank { "WebPush Test" })
            .setContentText(body.ifBlank { "Notification recue" })
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)
            .build()

        val manager = context.getSystemService(NotificationManager::class.java)
        manager.notify((System.currentTimeMillis() % Int.MAX_VALUE).toInt(), notification)
    }

    fun saveSubscriptionJson(context: Context, json: String?) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        if (json.isNullOrBlank()) {
            prefs.edit().remove(KEY_UP_SUBSCRIPTION).apply()
        } else {
            prefs.edit().putString(KEY_UP_SUBSCRIPTION, json).apply()
        }
    }

    fun getSubscriptionJson(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return prefs.getString(KEY_UP_SUBSCRIPTION, "") ?: ""
    }

    fun endpointToJson(endpoint: PushEndpoint): JSONObject {
        val obj = JSONObject().put("endpoint", endpoint.url)
        val keySet = endpoint.pubKeySet
        if (keySet != null) {
            obj.put(
                "keys",
                JSONObject()
                    .put("p256dh", keySet.pubKey)
                    .put("auth", keySet.auth)
            )
        } else {
            obj.put("unifiedPush", true)
        }
        return obj
    }

    fun broadcastEvent(context: Context, event: JSONObject) {
        val intent = Intent(ACTION_UP_EVENT).apply {
            setPackage(context.packageName)
            putExtra(EXTRA_EVENT_JSON, event.toString())
        }
        context.sendBroadcast(intent)
    }
}
