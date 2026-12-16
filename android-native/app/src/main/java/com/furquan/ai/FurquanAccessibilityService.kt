package com.furquan.ai

import android.accessibilityservice.AccessibilityService
import android.view.accessibility.AccessibilityEvent

/**
 * FURQUAN AI User-Approved Accessibility Service
 *
 * Strictly scoped to explicit user-triggered global navigation actions (Home/Back/Recents)
 * and reading active window package metadata when explicitly enabled in Android Settings.
 * Never logs keystrokes, never reads password fields, and never runs covert telemetry.
 */
class FurquanAccessibilityService : AccessibilityService() {

    companion object {
        @Volatile
        var instance: FurquanAccessibilityService? = null
            private set
    }

    @Volatile
    var currentPackageName: String = ""
        private set

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val pkg = event?.packageName?.toString()
        if (!pkg.isNullOrBlank()) {
            currentPackageName = pkg
        }
    }

    override fun onInterrupt() {
        // Required override
    }

    override fun onDestroy() {
        instance = null
        super.onDestroy()
    }

    fun performGlobalActionSafe(action: Int): Boolean {
        return try {
            performGlobalAction(action)
        } catch (_: Exception) {
            false
        }
    }
}
