package com.matcha0x2a.webpush

import android.Manifest
import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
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
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var urlInput: EditText

    private val requestNotificationPermission =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            val msg = if (granted) "Notifications autorisees" else "Notifications refusees"
            Toast.makeText(this, msg, Toast.LENGTH_SHORT).show()
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        createNotificationChannel()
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

    private fun createNotificationChannel() {
        val channel = NotificationChannel(
            CHANNEL_ID,
            "Web Push Test",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Notifications de test Web Push"
        }
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(channel)
    }

    inner class AndroidPushBridge {
        @JavascriptInterface
        fun showNotification(title: String, body: String) {
            val intent = Intent(this@MainActivity, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val pendingIntent = PendingIntent.getActivity(
                this@MainActivity,
                0,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            val notification = NotificationCompat.Builder(this@MainActivity, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle(title.ifBlank { "WebPush Test" })
                .setContentText(body.ifBlank { "Notification recue" })
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setContentIntent(pendingIntent)
                .build()

            val manager = getSystemService(NotificationManager::class.java)
            manager.notify((System.currentTimeMillis() % Int.MAX_VALUE).toInt(), notification)
        }

        @JavascriptInterface
        fun isAndroidBridge(): Boolean = true
    }

    companion object {
        private const val CHANNEL_ID = "webpush_test_channel"
        private const val DEFAULT_URL = "http://127.0.0.1:3000"
    }
}
