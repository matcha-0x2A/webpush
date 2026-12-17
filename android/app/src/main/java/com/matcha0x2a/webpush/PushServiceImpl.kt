package com.matcha0x2a.webpush

import org.json.JSONObject
import org.unifiedpush.android.connector.FailedReason
import org.unifiedpush.android.connector.PushService
import org.unifiedpush.android.connector.data.PushEndpoint
import org.unifiedpush.android.connector.data.PushMessage

class PushServiceImpl : PushService() {

    override fun onNewEndpoint(endpoint: PushEndpoint, instance: String) {
        val subJson = NotificationHelper.endpointToJson(endpoint)
        NotificationHelper.saveSubscriptionJson(this, subJson.toString())
        NotificationHelper.broadcastEvent(
            this,
            JSONObject()
                .put("type", "SUBSCRIBED")
                .put("subscription", subJson)
        )
    }

    override fun onMessage(message: PushMessage, instance: String) {
        val raw = message.content.toString(Charsets.UTF_8)
        var title = "WebPush Test"
        var body = raw

        try {
            val parsed = JSONObject(raw)
            title = parsed.optString("title", title)
            body = parsed.optString("body", body)
        } catch (_: Exception) {
            // Plain text payload fallback
        }

        NotificationHelper.showNotification(this, title, body)
        NotificationHelper.broadcastEvent(
            this,
            JSONObject()
                .put("type", "PUSH_RECEIVED")
                .put(
                    "payload",
                    JSONObject()
                        .put("title", title)
                        .put("body", body)
                )
        )
    }

    override fun onDeleted(instance: String) {
        NotificationHelper.saveSubscriptionJson(this, null)
        NotificationHelper.broadcastEvent(
            this,
            JSONObject().put("type", "UNSUBSCRIBED")
        )
    }

    override fun onRegistrationFailed(reason: FailedReason, instance: String) {
        NotificationHelper.broadcastEvent(
            this,
            JSONObject()
                .put("type", "ERROR")
                .put("message", reason.name)
        )
    }
}
