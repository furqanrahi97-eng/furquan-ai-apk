package com.furquan.ai

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import java.util.concurrent.CopyOnWriteArrayList

/**
 * FURQUAN AI Opt-In Notification Listener Service
 * Only receives notifications if the user explicitly grants Notification Access in Android Settings.
 */
class FurquanNotificationService : NotificationListenerService() {

    data class CapturedNotification(
        val packageName: String,
        val title: String,
        val text: String,
        val timestamp: Long
    )

    companion object {
        val recentNotifications = CopyOnWriteArrayList<CapturedNotification>()
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null) return
        val extras = sbn.notification?.extras ?: return
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: ""
        val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString() ?: ""
        if (title.isBlank() && text.isBlank()) return

        recentNotifications.add(
            0,
            CapturedNotification(
                packageName = sbn.packageName ?: "",
                title = title.take(120),
                text = text.take(400),
                timestamp = sbn.postTime
            )
        )
        while (recentNotifications.size > 25) {
            recentNotifications.removeAt(recentNotifications.lastIndex)
        }
    }
}
