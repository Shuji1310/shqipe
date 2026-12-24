package io.github.shuji1310.shqipe;

import android.Manifest;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.util.AtomicFile;
import android.util.Log;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.activity.ComponentActivity;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.webkit.WebViewAssetLoader;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;

/**
 * Shows the packed web app and gives it what a web page inside an app cannot do itself:
 * speech recognition, a daily reminder and saving files. Counterpart in the web code: js/native.js
 */
public class MainActivity extends ComponentActivity {
    private static final String HOST = WebViewAssetLoader.DEFAULT_DOMAIN;
    private static final String START = "https://" + HOST + "/assets/www/index.html";
    private static final int ASK_MIC = 1, ASK_NOTIFY = 2, PICK_FILE = 3, SAVE_FILE = 4;

    private WebView web;
    private SpeechRecognizer recognizer;
    private ValueCallback<Uri[]> filePicker;
    private String toSave;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.paper));
        FrameLayout root = new FrameLayout(this);
        root.addView(web);
        setContentView(root);
        root.setOnApplyWindowInsetsListener((v, insets) -> { fit(v, insets); return insets; });
        barColours();

        boolean debug = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        WebView.setWebContentsDebuggingEnabled(debug);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);

        WebViewAssetLoader assets = new WebViewAssetLoader.Builder().addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this)).build();
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { return assets.shouldInterceptRequest(r.getUrl()); }
            // Only our own pages open here, so nothing foreign can ever reach the bridge below.
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (HOST.equals(r.getUrl().getHost())) return false;
                openOutside(r.getUrl());
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (filePicker != null) filePicker.onReceiveValue(null);
                filePicker = cb;
                try {
                    startActivityForResult(new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), PICK_FILE);
                } catch (ActivityNotFoundException e) { filePicker = null; return false; }
                return true;
            }
        });
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() { if (web.canGoBack()) web.goBack(); else moveTaskToBack(true); }
        });
        web.addJavascriptInterface(new Bridge(), "ShqipeAndroid");
        if (saved == null || web.restoreState(saved) == null) web.loadUrl(START);
    }

    @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }
    @Override protected void onPause() { super.onPause(); stopListening(); web.onPause(); }
    @Override protected void onResume() { super.onResume(); web.onResume(); send("resume", null); }
    @Override protected void onDestroy() { stopListening(); web.destroy(); super.onDestroy(); }

    @Override public void onConfigurationChanged(android.content.res.Configuration c) {
        super.onConfigurationChanged(c);
        web.setBackgroundColor(getColor(R.color.paper));
        getWindow().setBackgroundDrawableResource(R.color.paper);
        barColours();
    }

    private void barColours() {
        var bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.setAppearanceLightStatusBars(getResources().getBoolean(R.bool.light));
        bars.setAppearanceLightNavigationBars(getResources().getBoolean(R.bool.light));
    }

    /** Keep the page clear of the status bar, the gesture bar, the camera hole and the keyboard. */
    @SuppressWarnings("deprecation") private static void fit(View v, WindowInsets in) {
        if (Build.VERSION.SDK_INT >= 30) {
            Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(i.left, i.top, i.right, i.bottom);
        } else {
            v.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(), in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
        }
    }

    private void openOutside(Uri uri) {
        if (!"https".equals(uri.getScheme()) && !"mailto".equals(uri.getScheme())) return;
        try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); } catch (ActivityNotFoundException ignored) { /* no browser */ }
    }

    // ---------- to the page ----------
    private void send(String type, Object value) {
        JSONObject o = new JSONObject();
        try { o.put("type", type).put("value", value == null ? JSONObject.NULL : value); } catch (JSONException e) { return; }
        runOnUiThread(() -> web.evaluateJavascript("window.dispatchEvent(new CustomEvent('shqipe-android',{detail:" + o + "}))", null));
    }

    private boolean has(String permission) { return checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED; }

    private String notifyStatus() {
        if (getSystemService(NotificationManager.class).areNotificationsEnabled()) return "granted";
        if (Build.VERSION.SDK_INT < 33) return "denied";
        boolean asked = getPreferences(MODE_PRIVATE).getBoolean("askedNotify", false);
        return asked && !shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS) ? "denied" : "ask";
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        super.onRequestPermissionsResult(code, names, results);
        boolean ok = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
        if (code == ASK_MIC) { if (ok) listen(); else send("speech-error", "not-allowed"); }
        if (code == ASK_NOTIFY) send("notify", notifyStatus());
    }

    @SuppressWarnings("deprecation") @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (code == PICK_FILE && filePicker != null) { filePicker.onReceiveValue(uri == null ? null : new Uri[] { uri }); filePicker = null; }
        if (code == SAVE_FILE) {
            boolean ok = false;
            if (uri != null && toSave != null) {
                try (OutputStream out = getContentResolver().openOutputStream(uri)) { out.write(toSave.getBytes(StandardCharsets.UTF_8)); ok = true; } catch (IOException | NullPointerException ignored) { /* reported below */ }
            }
            toSave = null;
            send("saved", ok);
        }
    }

    // ---------- speech ----------
    private void stopListening() { if (recognizer != null) { recognizer.destroy(); recognizer = null; } }

    private void listen() {
        stopListening();
        recognizer = SpeechRecognizer.createSpeechRecognizer(this);
        recognizer.setRecognitionListener(new RecognitionListener() {
            @Override public void onReadyForSpeech(Bundle b) { send("speech-start", null); }
            @Override public void onResults(Bundle b) {
                List<String> list = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                send("speech", new JSONArray(list == null ? List.of() : list));
                stopListening();
            }
            @Override public void onError(int e) {
                send("speech-error", switch (e) {
                    case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "not-allowed";
                    case SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT, SpeechRecognizer.ERROR_SERVER -> "network";
                    case SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "no-speech";
                    case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED -> "language-not-supported";
                    case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE -> "language-unavailable"; // supported, not downloaded yet
                    default -> "error-" + e;
                });
                stopListening();
            }
            @Override public void onBeginningOfSpeech() { }
            @Override public void onRmsChanged(float v) { }
            @Override public void onBufferReceived(byte[] b) { }
            @Override public void onEndOfSpeech() { }
            @Override public void onPartialResults(Bundle b) { }
            @Override public void onEvent(int i, Bundle b) { }
        });
        recognizer.startListening(new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "sq-AL")
            .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5)
            .putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName()));
    }

    /** Called from js/native.js, on a background thread. */
    private class Bridge {
        // Progress goes straight to a file: the web view keeps its own storage in memory for some seconds,
        // and closing the app right after a lesson would lose it.
        private final AtomicFile progress = new AtomicFile(new File(getFilesDir(), "progress.json"));
        private final File damaged = new File(getFilesDir(), "progress-damaged.json");
        /** "" = nothing saved yet; "unreadable" (no JSON) = there is a file, but it cannot be read. */
        @JavascriptInterface public synchronized String load() {
            for (int i = 0; i < 3; i++) {
                try { return new String(progress.readFully(), StandardCharsets.UTF_8); }
                catch (FileNotFoundException e) { if (!progress.getBaseFile().exists()) return ""; }
                catch (IOException e) { /* try again */ }
            }
            return "unreadable";
        }
        /** Move a save that cannot be read out of the way before a new one is written. The fuller copy is kept. */
        @JavascriptInterface public synchronized void keepDamaged() {
            File now = progress.getBaseFile();
            if (now.length() >= damaged.length() && !now.renameTo(damaged)) Log.w("Shqipe", "damaged progress not kept");
        }
        @JavascriptInterface public synchronized String loadDamaged() {
            try { return damaged.exists() ? new String(new AtomicFile(damaged).readFully(), StandardCharsets.UTF_8) : ""; } catch (IOException e) { return ""; }
        }
        @JavascriptInterface public synchronized boolean store(String json) {
            FileOutputStream out = null;
            try {
                out = progress.startWrite();
                out.write(json.getBytes(StandardCharsets.UTF_8));
                progress.finishWrite(out);
                return true;
            } catch (IOException e) { if (out != null) progress.failWrite(out); return false; }
        }
        @JavascriptInterface public synchronized void dropDamaged() { new AtomicFile(damaged).delete(); }

        @JavascriptInterface public boolean canListen() { return SpeechRecognizer.isRecognitionAvailable(MainActivity.this); }
        @JavascriptInterface public void startListening() {
            runOnUiThread(() -> { if (has(Manifest.permission.RECORD_AUDIO)) listen(); else requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, ASK_MIC); });
        }
        @JavascriptInterface public void cancelListening() { runOnUiThread(MainActivity.this::stopListening); }

        @JavascriptInterface public String notifyStatus() { return MainActivity.this.notifyStatus(); }
        @JavascriptInterface public void askNotify() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT < 33 || !"ask".equals(MainActivity.this.notifyStatus())) { send("notify", MainActivity.this.notifyStatus()); return; }
                getPreferences(MODE_PRIVATE).edit().putBoolean("askedNotify", true).apply();
                requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, ASK_NOTIFY);
            });
        }
        @JavascriptInterface public void openNotifySettings() {
            startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
        }
        @JavascriptInterface public void setReminder(String json) {
            try { ReminderReceiver.save(getApplicationContext(), new JSONObject(json)); } catch (JSONException ignored) { /* our own page always sends JSON */ }
        }
        @JavascriptInterface public void testReminder(int streak) { ReminderReceiver.show(getApplicationContext(), streak); }

        @JavascriptInterface public void saveFile(String name, String text) {
            runOnUiThread(() -> {
                toSave = text;
                try {
                    startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/json").putExtra(Intent.EXTRA_TITLE, name), SAVE_FILE);
                } catch (ActivityNotFoundException e) { toSave = null; send("saved", false); }
            });
        }
    }
}
