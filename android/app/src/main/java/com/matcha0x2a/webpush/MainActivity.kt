package com.matcha0x2a.webpush

import android.Manifest
import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import org.json.JSONObject
import org.unifiedpush.android.connector.UnifiedPush

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var urlInput: EditText

    private val upEventReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val rawJson = intent?.getStringExtra(NotificationHelper.EXTRA_EVENT_JSON) ?: return
            dispatchJsEvent(rawJson)
        }
    }

    private val requestNotificationPermission =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            val msg = if (granted) "Notifications autorisees" else "Notifications refusees"
            Toast.makeText(this, msg, Toast.LENGTH_SHORT).show()
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        NotificationHelper.ensureChannel(this)
        ensureNotificationPermission()

        val prefs = getSharedPreferences("webpush_prefs", Context.MODE_PRIVATE)
        val initialUrl = prefs.getString("last_url", DEFAULT_URL) ?: DEFAULT_URL

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }

        val toolbar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(16, 16, 16, 12)
        }

        urlInput = EditText(this).apply {
            setText(initialUrl)
            hint = "http://192.168.1.x:3000"
            setSingleLine(true)
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }

        val goButton = Button(this).apply {
            text = "OK"
            setOnClickListener {
                val target = normalizeUrl(urlInput.text.toString())
                urlInput.setText(target)
                prefs.edit().putString("last_url", target).apply()
                webView.loadUrl(target)
            }
        }

        val browserButton = Button(this).apply {
            text = "Browser"
            setOnClickListener {
                val target = normalizeUrl(urlInput.text.toString())
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(target)))
            }
        }

        toolbar.addView(urlInput)
        toolbar.addView(goButton)
        toolbar.addView(browserButton)

        webView = WebView(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1f
            )
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            webViewClient = WebViewClient()
            webChromeClient = WebChromeClient()
            addJavascriptInterface(AndroidPushBridge(), "AndroidWebPush")
            loadUrl(initialUrl)
        }

        root.addView(toolbar)
        root.addView(webView)
        setContentView(root)
    }

    private fun normalizeUrl(raw: String): String {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return DEFAULT_URL
        return if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
            trimmed
        } else {
            "http://$trimmed"
        }
    }

    private fun ensureNotificationPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                requestNotificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
    }

    override fun onStart() {
        super.onStart()
        ContextCompat.registerReceiver(
            this,
            upEventReceiver,
            IntentFilter(NotificationHelper.ACTION_UP_EVENT),
            ContextCompat.RECEIVER_NOT_EXPORTED
        )
    }

    override fun onStop() {
        super.onStop()
        unregisterReceiver(upEventReceiver)
    }

    private fun dispatchJsEvent(jsonPayload: String) {
        runOnUiThread {
            if (::webView.isInitialized) {
                webView.evaluateJavascript(
                    "window.onUnifiedPushEvent && window.onUnifiedPushEvent($jsonPayload);",
                    null
                )
            }
        }
    }

    inner class AndroidPushBridge {
        @JavascriptInterface
        fun getSubscriptionJson(): String {
            return NotificationHelper.getSubscriptionJson(this@MainActivity)
        }

        @JavascriptInterface
        fun subscribeUnifiedPush(vapidPublicKey: String) {
            runOnUiThread {
                val distributors = UnifiedPush.getDistributors(this@MainActivity)
                if (distributors.isEmpty()) {
                    val err = JSONObject()
                        .put("type", "ERROR")
                        .put("message", "Aucun distributeur UnifiedPush installe (ex: Sunup).")
                    dispatchJsEvent(err.toString())
                    return@runOnUiThread
                }

                val vapid = vapidPublicKey.trim().ifEmpty { null }
                val saved = UnifiedPush.getSavedDistributor(this@MainActivity)
                if (saved != null && distributors.contains(saved)) {
                    UnifiedPush.register(this@MainActivity, vapid = vapid)
                } else if (distributors.size == 1) {
                    UnifiedPush.saveDistributor(this@MainActivity, distributors[0])
                    UnifiedPush.register(this@MainActivity, vapid = vapid)
                } else {
                    AlertDialog.Builder(this@MainActivity)
                        .setTitle("Choisir un distributeur UnifiedPush")
                        .setItems(distributors.toTypedArray()) { _, which ->
                            UnifiedPush.saveDistributor(this@MainActivity, distributors[which])
                            UnifiedPush.register(this@MainActivity, vapid = vapid)
                        }
                        .setOnCancelListener {
                            val err = JSONObject()
                                .put("type", "ERROR")
                                .put("message", "Selection du distributeur annulee.")
                            dispatchJsEvent(err.toString())
                        }
                        .show()
                }
            }
        }

        @JavascriptInterface
        fun unsubscribeUnifiedPush() {
            runOnUiThread {
                UnifiedPush.unregister(this@MainActivity)
                NotificationHelper.saveSubscriptionJson(this@MainActivity, null)
            }
        }

        @JavascriptInterface
        fun showNotification(title: String, body: String) {
            NotificationHelper.showNotification(this@MainActivity, title, body)
        }

        @JavascriptInterface
        fun isAndroidBridge(): Boolean = true
    }

    companion object {
        private const val DEFAULT_URL = "http://127.0.0.1:3000"
    }
}
