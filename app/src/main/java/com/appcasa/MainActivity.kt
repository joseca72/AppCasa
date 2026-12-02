package com.appcasa

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.appcompat.app.AppCompatActivity
import androidx.webkit.WebViewAssetLoader
import java.io.BufferedReader
import java.io.File
import java.io.FileOutputStream
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONObject

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val createdWebView = WebView(this)
        webView = createdWebView
        setContentView(webView)

        val otaDir = File(filesDir, "ota_web")
        val hasOtaIndex = File(otaDir, "index.html").exists()

        val assetLoaderBuilder = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))

        if (hasOtaIndex) {
            assetLoaderBuilder.addPathHandler(
                "/ota/",
                WebViewAssetLoader.InternalStoragePathHandler(this, otaDir)
            )
        }

        val assetLoader = assetLoaderBuilder.build()
        webView.isVerticalScrollBarEnabled = false
        webView.isHorizontalScrollBarEnabled = false
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            cacheMode = WebSettings.LOAD_NO_CACHE
            allowFileAccess = false
            allowContentAccess = false
        }

        webView.addJavascriptInterface(NewsBridge(), "AndroidBridge")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? {
                return assetLoader.shouldInterceptRequest(request.url)
            }

            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                val urlStr = request.url.toString()
                if (request.url.host == "appassets.androidplatform.net") {
                    return false
                }

                return try {
                    if (urlStr.startsWith("intent://", ignoreCase = true)) {
                        val parsed = Intent.parseUri(urlStr, Intent.URI_INTENT_SCHEME)
                        try {
                            parsed.addCategory(Intent.CATEGORY_BROWSABLE)
                            parsed.component = null
                            parsed.selector = null
                            startActivity(parsed)
                        } catch (_: Exception) {
                            val fallbackUrl = parsed.getStringExtra("browser_fallback_url")
                            if (!fallbackUrl.isNullOrBlank()) {
                                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(fallbackUrl)))
                            } else {
                                val httpsUrl = urlStr
                                    .replaceFirst(Regex("^intent://", RegexOption.IGNORE_CASE), "https://")
                                    .substringBefore("#Intent;")
                                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(httpsUrl)))
                            }
                        }
                        true
                    } else {
                        val intent = Intent(Intent.ACTION_VIEW, request.url)
                        startActivity(intent)
                        true
                    }
                } catch (_: Exception) {
                    true
                }
            }
        }

        val startUrl = if (hasOtaIndex) {
            "https://appassets.androidplatform.net/ota/index.html"
        } else {
            "https://appassets.androidplatform.net/assets/index.html"
        }
        webView.loadUrl(startUrl)
    }

    private inner class NewsBridge {
        @JavascriptInterface
        fun fetchNewsXml(urlString: String): String {
            return try {
                val url = URL(urlString)
                val conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    connectTimeout = 8000
                    readTimeout = 8000
                    setRequestProperty("User-Agent", "Mozilla/5.0")
                }
                val code = conn.responseCode
                if (code !in 200..299) {
                    conn.disconnect()
                    return "ERROR:HTTP $code"
                }
                val text = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
                conn.disconnect()
                text
            } catch (e: Exception) {
                "ERROR:${e.message ?: "Error de conexión"}"
            }
        }

        @JavascriptInterface
        fun fetchOgImage(pageUrl: String): String {
            return try {
                val url = URL(pageUrl)
                val conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    instanceFollowRedirects = true
                    connectTimeout = 2500
                    readTimeout = 2500
                    setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14)")
                }
                val code = conn.responseCode
                if (code !in 200..299) {
                    conn.disconnect()
                    return ""
                }
                val html = BufferedReader(InputStreamReader(conn.inputStream)).use {
                    val sb = StringBuilder()
                    var line: String?
                    var count = 0
                    while (conn.inputStream != null && count < 120) {
                        line = it.readLine() ?: break
                        sb.append(line).append('\n')
                        count++
                        if (line.contains("</head>", ignoreCase = true)) break
                    }
                    sb.toString()
                }
                conn.disconnect()

                val ogRegex = Regex(
                    """<meta[^>]+(?:property|name)=["']og:image["'][^>]+content=["']([^"']+)["']""",
                    RegexOption.IGNORE_CASE
                )
                val match = ogRegex.find(html)
                if (match != null) return match.groupValues[1].trim()

                val reverseRegex = Regex(
                    """<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']og:image["']""",
                    RegexOption.IGNORE_CASE
                )
                reverseRegex.find(html)?.groupValues?.get(1)?.trim() ?: ""
            } catch (_: Exception) {
                ""
            }
        }

        @JavascriptInterface
        fun downloadOtaFiles(jsonStr: String): String {
            return try {
                val obj = JSONObject(jsonStr)
                val filesArr = obj.optJSONArray("files") ?: return "ERROR:NO_FILES"
                val baseUrl = "https://raw.githubusercontent.com/joseca72/AppCasa/main/"
                val otaRoot = File(this@MainActivity.filesDir, "ota_web")
                if (!otaRoot.exists()) otaRoot.mkdirs()

                for (i in 0 until filesArr.length()) {
                    val relPath = filesArr.optString(i, "").trim()
                    if (relPath.isEmpty()) continue

                    val cleanRel = relPath.removePrefix("app/src/main/assets/")
                    val outFile = File(otaRoot, cleanRel)
                    outFile.parentFile?.mkdirs()

                    val url = URL("$baseUrl$relPath?t=${System.currentTimeMillis()}")
                    val conn = (url.openConnection() as HttpURLConnection).apply {
                        requestMethod = "GET"
                        connectTimeout = 10000
                        readTimeout = 15000
                        setRequestProperty("User-Agent", "AppCasa-OTA")
                    }

                    val code = conn.responseCode
                    if (code !in 200..299) {
                        conn.disconnect()
                        return "ERROR:HTTP $code en $relPath"
                    }

                    conn.inputStream.use { input ->
                        FileOutputStream(outFile).use { output ->
                            input.copyTo(output)
                        }
                    }
                    conn.disconnect()
                }
                "OK"
            } catch (e: Exception) {
                "ERROR:${e.message ?: "OTA"}"
            }
        }
    }
}

