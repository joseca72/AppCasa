package com.appcasa

import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.appcompat.app.AppCompatActivity
import androidx.webkit.WebViewAssetLoader
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val createdWebView = WebView(this)
        webView = createdWebView
        setContentView(webView)

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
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
                        val parsed = android.content.Intent.parseUri(
                            urlStr,
                            android.content.Intent.URI_INTENT_SCHEME
                        )
                        try {
                            parsed.addCategory(android.content.Intent.CATEGORY_BROWSABLE)
                            parsed.component = null
                            parsed.selector = null
                            startActivity(parsed)
                        } catch (_: Exception) {
                            val fallbackUrl = parsed.getStringExtra("browser_fallback_url")
                            if (!fallbackUrl.isNullOrBlank()) {
                                startActivity(
                                    android.content.Intent(
                                        android.content.Intent.ACTION_VIEW,
                                        android.net.Uri.parse(fallbackUrl)
                                    )
                                )
                            } else {
                                val httpsUrl = urlStr
                                    .replaceFirst(Regex("^intent://", RegexOption.IGNORE_CASE), "https://")
                                    .substringBefore("#Intent;")
                                startActivity(
                                    android.content.Intent(
                                        android.content.Intent.ACTION_VIEW,
                                        android.net.Uri.parse(httpsUrl)
                                    )
                                )
                            }
                        }
                        true
                    } else {
                        val intent = android.content.Intent(
                            android.content.Intent.ACTION_VIEW,
                            request.url
                        )
                        startActivity(intent)
                        true
                    }
                } catch (_: Exception) {
                    true
                }
            }
        }

        webView.loadUrl("https://appassets.androidplatform.net/assets/index.html")
    }

    private class NewsBridge {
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