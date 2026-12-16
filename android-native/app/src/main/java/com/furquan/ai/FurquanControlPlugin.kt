package com.furquan.ai

import android.Manifest
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.provider.Settings
import android.text.TextUtils
import androidx.activity.result.ActivityResult
import androidx.core.content.ContextCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

/**
 * FURQUAN AI Native Android Control Plugin (Capacitor 9 / Android 8.0–16+)
 *
 * Security & Android 16 Compliance:
 * - Zero hidden monitoring, zero keylogging, zero password capture.
 * - Uses official Android APIs: PackageManager, Settings Intents, Storage Access Framework,
 *   Android Photo Picker / MediaStore, ClipboardManager, Share Sheet, and user-enabled
 *   Accessibility/Notification services.
 */
@CapacitorPlugin(
    name = "FurquanControl",
    permissions = [
        Permission(strings = [Manifest.permission.CAMERA], alias = "camera"),
        Permission(strings = [Manifest.permission.RECORD_AUDIO], alias = "microphone"),
        Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notifications")
    ]
)
class FurquanControlPlugin : Plugin() {

    @PluginMethod
    fun getPermissionStates(call: PluginCall) {
        val ret = JSObject()
        val ctx = context

        ret.put("camera", if (hasPerm(ctx, Manifest.permission.CAMERA)) "granted" else "prompt")
        ret.put("microphone", if (hasPerm(ctx, Manifest.permission.RECORD_AUDIO)) "granted" else "prompt")

        val notifGranted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            hasPerm(ctx, Manifest.permission.POST_NOTIFICATIONS)
        } else {
            true
        }
        ret.put("notifications", if (notifGranted) "granted" else "prompt")
        ret.put("accessibilityEnabled", isAccessibilityServiceEnabled(ctx))
        ret.put("notificationListenerEnabled", isNotificationListenerEnabled(ctx))
        ret.put("androidSdk", Build.VERSION.SDK_INT)
        ret.put("deviceModel", "${Build.MANUFACTURER} ${Build.MODEL}")
        call.resolve(ret)
    }

    @PluginMethod
    fun requestCorePermissions(call: PluginCall) {
        val perm = call.getString("permission") ?: "all"
        when (perm) {
            "camera" -> requestPermissionForAlias("camera", call, "permCallback")
            "microphone" -> requestPermissionForAlias("microphone", call, "permCallback")
            "notifications" -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    requestPermissionForAlias("notifications", call, "permCallback")
                } else {
                    getPermissionStates(call)
                }
            }
            else -> requestAllPermissions(call, "permCallback")
        }
    }

    @PermissionCallback
    private fun permCallback(call: PluginCall) {
        getPermissionStates(call)
    }

    @PluginMethod
    fun launchApp(call: PluginCall) {
        val packageName = call.getString("packageName")?.trim()
        val appName = call.getString("appName")?.trim()

        val resolvedPackage = packageName ?: when (appName?.lowercase()) {
            "youtube" -> "com.google.android.youtube"
            "whatsapp" -> "com.whatsapp"
            "chrome", "browser" -> "com.android.chrome"
            "camera" -> null
            "gallery", "photos" -> "com.google.android.apps.photos"
            "gmail" -> "com.google.android.gm"
            "maps" -> "com.google.android.apps.maps"
            "settings" -> null
            else -> null
        }

        if (appName?.equals("settings", ignoreCase = true) == true) {
            openSettingsInternal(Settings.ACTION_SETTINGS, call)
            return
        }

        if (appName?.equals("camera", ignoreCase = true) == true) {
            val camIntent = Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            return tryStartActivity(camIntent, call, "Opened device Camera")
        }

        if (resolvedPackage.isNullOrBlank()) {
            call.reject("Provide a valid packageName or supported appName.")
            return
        }

        val launchIntent = context.packageManager.getLaunchIntentForPackage(resolvedPackage)
        if (launchIntent != null) {
            launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(launchIntent)
            val res = JSObject()
            res.put("launched", true)
            res.put("packageName", resolvedPackage)
            call.resolve(res)
        } else {
            call.reject("App '$resolvedPackage' is not installed or restricted by package visibility.")
        }
    }

    @PluginMethod
    fun openSystemSettings(call: PluginCall) {
        val section = call.getString("section")?.lowercase() ?: "main"
        val action = when (section) {
            "wifi" -> Settings.ACTION_WIFI_SETTINGS
            "bluetooth" -> Settings.ACTION_BLUETOOTH_SETTINGS
            "sound" -> Settings.ACTION_SOUND_SETTINGS
            "display" -> Settings.ACTION_DISPLAY_SETTINGS
            "accessibility" -> Settings.ACTION_ACCESSIBILITY_SETTINGS
            "notification_listener" -> Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS
            "app_details" -> Settings.ACTION_APPLICATION_DETAILS_SETTINGS
            else -> Settings.ACTION_SETTINGS
        }
        openSettingsInternal(action, call)
    }

    private fun openSettingsInternal(action: String, call: PluginCall) {
        val intent = Intent(action).apply {
            if (action == Settings.ACTION_APPLICATION_DETAILS_SETTINGS) {
                data = Uri.fromParts("package", context.packageName, null)
            }
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        tryStartActivity(intent, call, "Opened $action")
    }

    @PluginMethod
    fun pickDocumentSAF(call: PluginCall) {
        val mime = call.getString("mimeType") ?: "*/*"
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = mime
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        }
        startActivityForResult(call, intent, "handleDocumentPicked")
    }

    @PluginMethod
    fun pickMedia(call: PluginCall) {
        val kind = call.getString("kind") ?: "all"
        val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            Intent(MediaStore.ACTION_PICK_IMAGES).apply {
                putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, 10)
                if (kind == "image") type = "image/*"
                else if (kind == "video") type = "video/*"
            }
        } else {
            Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = if (kind == "image") "image/*" else if (kind == "video") "video/*" else "*/*"
                putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("image/*", "video/*"))
                putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
            }
        }
        startActivityForResult(call, intent, "handleDocumentPicked")
    }

    @ActivityCallback
    private fun handleDocumentPicked(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        if (result.resultCode != Activity.RESULT_OK || result.data == null) {
            val empty = JSObject()
            empty.put("cancelled", true)
            empty.put("uris", JSArray())
            call.resolve(empty)
            return
        }

        val uris = JSArray()
        val data = result.data!!
        val clip = data.clipData
        if (clip != null) {
            for (i in 0 until clip.itemCount) {
                clip.getItemAt(i)?.uri?.let { uris.put(it.toString()) }
            }
        } else {
            data.data?.let { uris.put(it.toString()) }
        }

        val res = JSObject()
        res.put("cancelled", false)
        res.put("uris", uris)
        call.resolve(res)
    }

    @PluginMethod
    fun shareText(call: PluginCall) {
        val text = call.getString("text") ?: ""
        val title = call.getString("title") ?: "Share via FURQUAN AI"
        if (text.isBlank()) {
            call.reject("Share text cannot be empty.")
            return
        }
        val sendIntent = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, text)
        }
        val chooser = Intent.createChooser(sendIntent, title).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        tryStartActivity(chooser, call, "Opened Android Share Sheet")
    }

    @PluginMethod
    fun readClipboard(call: PluginCall) {
        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
        val text = cm?.primaryClip?.getItemAt(0)?.coerceToText(context)?.toString() ?: ""
        val res = JSObject()
        res.put("text", text)
        call.resolve(res)
    }

    @PluginMethod
    fun writeClipboard(call: PluginCall) {
        val text = call.getString("text") ?: ""
        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
        cm?.setPrimaryClip(ClipData.newPlainText("FURQUAN AI", text))
        val res = JSObject()
        res.put("copied", true)
        call.resolve(res)
    }

    @PluginMethod
    fun getRecentNotifications(call: PluginCall) {
        val arr = JSArray()
        for (item in FurquanNotificationService.recentNotifications) {
            val obj = JSObject()
            obj.put("packageName", item.packageName)
            obj.put("title", item.title)
            obj.put("text", item.text)
            obj.put("timestamp", item.timestamp)
            arr.put(obj)
        }
        val res = JSObject()
        res.put("enabled", isNotificationListenerEnabled(context))
        res.put("notifications", arr)
        call.resolve(res)
    }

    @PluginMethod
    fun performAccessibilityAction(call: PluginCall) {
        if (!isAccessibilityServiceEnabled(context)) {
            call.reject("Accessibility Service is not enabled by the user.")
            return
        }
        val actionName = call.getString("action") ?: "summary"
        val svc = FurquanAccessibilityService.instance
        if (svc == null) {
            call.reject("Accessibility service binding is inactive.")
            return
        }
        val ok = when (actionName) {
            "home" -> svc.performGlobalActionSafe(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_HOME)
            "back" -> svc.performGlobalActionSafe(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_BACK)
            "recents" -> svc.performGlobalActionSafe(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_RECENTS)
            "notifications" -> svc.performGlobalActionSafe(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_NOTIFICATIONS)
            else -> true
        }
        val res = JSObject()
        res.put("ok", ok)
        res.put("activePackage", svc.currentPackageName)
        call.resolve(res)
    }

    private fun tryStartActivity(intent: Intent, call: PluginCall, message: String) {
        try {
            context.startActivity(intent)
            val res = JSObject()
            res.put("ok", true)
            res.put("message", message)
            call.resolve(res)
        } catch (e: Exception) {
            call.reject("Unable to launch Android activity: ${e.message}")
        }
    }

    private fun hasPerm(ctx: Context, perm: String): Boolean {
        return ContextCompat.checkSelfPermission(ctx, perm) == PackageManager.PERMISSION_GRANTED
    }

    private fun isAccessibilityServiceEnabled(ctx: Context): Boolean {
        val expected = ComponentName(ctx, FurquanAccessibilityService::class.java).flattenToString()
        val enabled = Settings.Secure.getString(
            ctx.contentResolver,
            Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES
        ) ?: return false
        val splitter = TextUtils.SimpleStringSplitter(':')
        splitter.setString(enabled)
        while (splitter.hasNext()) {
            if (splitter.next().equals(expected, ignoreCase = true)) {
                return true
            }
        }
        return false
    }

    private fun isNotificationListenerEnabled(ctx: Context): Boolean {
        val flat = Settings.Secure.getString(ctx.contentResolver, "enabled_notification_listeners") ?: return false
        return flat.contains(ctx.packageName)
    }
}
