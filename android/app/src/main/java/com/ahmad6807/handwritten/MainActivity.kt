package com.ahmad6807.handwritten

import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.view.View
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import java.io.File
import java.io.FileOutputStream
import java.io.OutputStream

/**
 * A thin full-screen shell around the live Handwritten web app.
 *
 * The site is already responsive, so this activity only provides what a browser
 * tab would: a WebView, a working file chooser, downloads into the public
 * Downloads folder, back navigation and an offline screen.
 */
class MainActivity : ComponentActivity() {

    private lateinit var webView: WebView
    private lateinit var offlineView: View
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var pendingStorageAction: (() -> Unit)? = null

    private val blobBridge = BlobBridge()

    private val filePicker =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val callback = fileCallback
            fileCallback = null
            callback?.onReceiveValue(
                WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
            )
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        setContentView(R.layout.activity_main)

        val root = findViewById<View>(R.id.root)
        webView = findViewById(R.id.webview)
        offlineView = findViewById(R.id.offline)
        findViewById<View>(R.id.retry).setOnClickListener {
            showWebView()
            webView.reload()
        }

        applyInsets(root)
        lightSystemBars(root)
        configureWebView()

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
            ContextCompat.checkSelfPermission(this, android.Manifest.permission.WRITE_EXTERNAL_STORAGE) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            // Old Android needs this to write an export into public Downloads.
            requestPermissions(
                arrayOf(android.Manifest.permission.WRITE_EXTERNAL_STORAGE),
                REQUEST_STORAGE
            )
        }

        val restored = savedInstanceState?.let { webView.restoreState(it) }
        if (restored == null) webView.loadUrl(SITE_URL)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) webView.goBack() else finish()
            }
        })
    }

    override fun onSaveInstanceState(outState: Bundle) {
        webView.saveState(outState)
        super.onSaveInstanceState(outState)
    }

    override fun onPause() {
        CookieManager.getInstance().flush()
        super.onPause()
    }

    override fun onDestroy() {
        webView.destroy()
        super.onDestroy()
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQUEST_STORAGE) {
            val action = pendingStorageAction
            pendingStorageAction = null
            if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) action?.invoke()
        }
    }

    // ----------------------------------------------------------------- layout

    private fun applyInsets(root: View) {
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            view.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, ime.bottom))
            insets
        }
    }

    private fun lightSystemBars(root: View) {
        val controller = WindowInsetsControllerCompat(window, root)
        controller.isAppearanceLightStatusBars = true
        controller.isAppearanceLightNavigationBars = true
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.isNavigationBarContrastEnforced = false
        }
    }

    private fun showOffline() {
        offlineView.visibility = View.VISIBLE
        webView.visibility = View.INVISIBLE
    }

    private fun showWebView() {
        offlineView.visibility = View.GONE
        webView.visibility = View.VISIBLE
    }

    // ---------------------------------------------------------------- webview

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        webView.setBackgroundColor(ContextCompat.getColor(this, R.color.cream))
        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(webView, true)
        }
        webView.addJavascriptInterface(blobBridge, "AndroidDownloads")

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = true
            allowContentAccess = true
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            loadWithOverviewMode = true
            useWideViewPort = true
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            mediaPlaybackRequiresUserGesture = false
            // The real Chrome/WebView user agent, without the "; wv" marker that
            // some sites use to detect an embedded browser.
            userAgentString = WebSettings.getDefaultUserAgent(this@MainActivity)
                .replace("; wv", "")
                .replace(" Version/4.0", "")
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean = route(request.url)

            override fun onPageFinished(view: WebView, url: String) {
                if (url.startsWith("http")) showWebView()
                view.evaluateJavascript(BRIDGE_JS, null)
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceError
            ) {
                if (request.isForMainFrame) showOffline()
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                view: WebView,
                callback: ValueCallback<Array<Uri>>,
                params: FileChooserParams
            ): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                val intent = try {
                    params.createIntent()
                } catch (_: Exception) {
                    Intent(Intent.ACTION_GET_CONTENT).apply { type = "*/*" }
                }
                intent.addCategory(Intent.CATEGORY_OPENABLE)
                if (params.mode == FileChooserParams.MODE_OPEN_MULTIPLE) {
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                }
                return try {
                    filePicker.launch(intent)
                    true
                } catch (_: ActivityNotFoundException) {
                    fileCallback = null
                    false
                }
            }

            override fun onPermissionRequest(request: PermissionRequest) {
                if (request.origin?.host == SITE_HOST) {
                    request.grant(request.resources)
                } else {
                    request.deny()
                }
            }
        }

        webView.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            if (url.startsWith("blob:")) {
                // A blob stays inside the page, so ask the page for its bytes.
                val name = URLUtil.guessFileName(url, contentDisposition, mimeType)
                webView.evaluateJavascript(
                    "window.__handwrittenDownload && window.__handwrittenDownload('$url', '$name')",
                    null
                )
            } else {
                withStorageAccess { startDownload(url, userAgent, contentDisposition, mimeType) }
            }
        }
    }

    /** Keeps the site inside the app and sends every other host to the browser. */
    private fun route(uri: Uri): Boolean = when (uri.scheme) {
        "http", "https" -> if (uri.host == SITE_HOST) {
            false
        } else {
            openExternally(uri)
            true
        }

        "about", "blob", "data", "javascript" -> false
        else -> {
            openExternally(uri)
            true
        }
    }

    private fun openExternally(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (_: ActivityNotFoundException) {
            toast(getString(R.string.no_app_for_link))
        }
    }

    // -------------------------------------------------------------- downloads

    private fun withStorageAccess(action: () -> Unit) {
        val needsPermission = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
            ContextCompat.checkSelfPermission(
                this,
                android.Manifest.permission.WRITE_EXTERNAL_STORAGE
            ) != PackageManager.PERMISSION_GRANTED

        if (!needsPermission) {
            action()
            return
        }
        pendingStorageAction = action
        requestPermissions(
            arrayOf(android.Manifest.permission.WRITE_EXTERNAL_STORAGE),
            REQUEST_STORAGE
        )
    }

    private fun startDownload(
        url: String,
        userAgent: String?,
        contentDisposition: String?,
        mimeType: String?
    ) {
        try {
            val request = DownloadManager.Request(Uri.parse(url)).apply {
                setMimeType(mimeType)
                setTitle(URLUtil.guessFileName(url, contentDisposition, mimeType))
                addRequestHeader(
                    "User-Agent",
                    userAgent ?: webView.settings.userAgentString
                )
                if (!contentDisposition.isNullOrEmpty()) {
                    addRequestHeader("Content-Disposition", contentDisposition)
                }
                setNotificationVisibility(
                    DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
                )
                setDestinationInExternalPublicDir(
                    Environment.DIRECTORY_DOWNLOADS,
                    URLUtil.guessFileName(url, contentDisposition, mimeType)
                )
            }
            (getSystemService(DOWNLOAD_SERVICE) as DownloadManager).enqueue(request)
            toast(getString(R.string.download_started))
        } catch (_: Exception) {
            toast(getString(R.string.download_failed))
        }
    }

    /**
     * Receives a blob() download from the page in base64 pieces and writes it
     * into Downloads (MediaStore on Android 10+, plain file below that).
     */
    inner class BlobBridge {
        private var output: OutputStream? = null
        private var pendingUri: Uri? = null
        private var displayName: String = ""

        @JavascriptInterface
        @Synchronized
        fun begin(fileName: String, mimeType: String) {
            closeSink()
            val name = cleanFileName(fileName, mimeType)
            val sink = openSink(name, mimeType.ifBlank { mimeFor(name) }) ?: return
            output = sink.output
            pendingUri = sink.uri
            displayName = name
        }

        @JavascriptInterface
        @Synchronized
        fun chunk(data: String) {
            try {
                output?.write(Base64.decode(data, Base64.DEFAULT))
            } catch (_: Exception) {
                closeSink()
            }
        }

        @JavascriptInterface
        @Synchronized
        fun finish() {
            val name = displayName
            closeSink()
            if (name.isEmpty()) {
                toast(getString(R.string.download_failed))
            } else {
                toast(getString(R.string.saved_to_downloads, name))
            }
            displayName = ""
        }

        private fun closeSink() {
            val stream = output
            output = null
            try {
                stream?.flush()
                stream?.close()
            } catch (_: Exception) {
                // Nothing useful to do: the file is already half written.
            }
            pendingUri?.let { uri ->
                try {
                    contentResolver.update(
                        uri,
                        ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) },
                        null,
                        null
                    )
                } catch (_: Exception) {
                    // The entry stays hidden; not worth failing the download.
                }
            }
            pendingUri = null
        }
    }

    private class Sink(val output: OutputStream, val uri: Uri?)

    private fun openSink(name: String, mime: String): Sink? {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                val values = ContentValues().apply {
                    put(MediaStore.MediaColumns.DISPLAY_NAME, name)
                    put(MediaStore.MediaColumns.MIME_TYPE, mime)
                    put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                    put(MediaStore.MediaColumns.IS_PENDING, 1)
                }
                val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                val stream = uri?.let { contentResolver.openOutputStream(it) }
                if (uri != null && stream != null) return Sink(stream, uri)
            } catch (_: Exception) {
                // Fall through to app storage below.
            }
        }

        val folders = buildList {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
                add(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS))
            }
            getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)?.let { add(it) }
        }

        for (folder in folders) {
            try {
                if (folder.exists() || folder.mkdirs()) {
                    return Sink(FileOutputStream(File(folder, name)), null)
                }
            } catch (_: Exception) {
                // Try the next folder.
            }
        }
        return null
    }

    private fun cleanFileName(fileName: String, mime: String): String {
        val base = fileName.substringAfterLast('/').substringAfterLast('\\')
            .replace(Regex("[^A-Za-z0-9._-]"), "_")
            .trim('.', '_')
            .ifBlank { "handwriting" }
            .take(80)
        val extension = base.substringAfterLast('.', "")
        if (extension.length in 1..5) return base
        return base + mimeFor(base).let { if (it == "application/pdf") ".pdf" else ".png" }
    }

    private fun mimeFor(name: String): String =
        if (name.endsWith(".pdf", true)) "application/pdf" else "image/png"

    private fun toast(message: String) {
        runOnUiThread { Toast.makeText(this, message, Toast.LENGTH_LONG).show() }
    }

    companion object {
        private const val SITE_URL = "https://writeintext.vercel.app/"
        private const val SITE_HOST = "writeintext.vercel.app"
        private const val REQUEST_STORAGE = 1001

        /**
         * Wraps blob downloads: the site saves PNG and PDF by making a blob URL
         * and clicking an <a download>. The anchor is captured, the blob is read
         * as base64 and handed to [BlobBridge] in 300k-character pieces.
         */
        private const val BRIDGE_JS = """(function () {
  if (window.__handwrittenBridge) return;
  window.__handwrittenBridge = true;

  var blobs = {};
  var create = URL.createObjectURL.bind(URL);
  URL.createObjectURL = function (object) {
    var url = create(object);
    try { blobs[url] = object; } catch (e) {}
    return url;
  };

  function send(url, name) {
    function forward(blob) {
      var reader = new FileReader();
      reader.onloadend = function () {
        var text = String(reader.result);
        var comma = text.indexOf(',');
        var semi = text.indexOf(';');
        var mime = semi > 0 ? text.substring(5, semi) : 'application/octet-stream';
        var data = text.substring(comma + 1);
        var step = 300000;
        try {
          AndroidDownloads.begin(name, mime);
          for (var i = 0; i < data.length; i += step) {
            AndroidDownloads.chunk(data.substring(i, i + step));
          }
          AndroidDownloads.finish();
        } catch (e) {}
      };
      reader.readAsDataURL(blob);
    }
    var known = blobs[url];
    if (known) { forward(known); return; }
    fetch(url).then(function (r) { return r.blob(); }).then(forward).catch(function () {});
  }

  window.__handwrittenDownload = send;

  var click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    try {
      if (this.href && this.href.indexOf('blob:') === 0) {
        send(this.href, this.download || 'handwriting');
        return;
      }
    } catch (e) {}
    return click.apply(this, arguments);
  };

  document.addEventListener('click', function (event) {
    var anchor = event.target && event.target.closest ? event.target.closest('a[href^="blob:"]') : null;
    if (!anchor) return;
    event.preventDefault();
    send(anchor.href, anchor.download || 'handwriting');
  }, true);
})();
"""
    }
}
