package com.munes.quran3dtv;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.*;
import android.widget.FrameLayout;

/** Shows the live Quran 3D site full screen. The site itself does everything else. */
public class Main extends Activity {
    static final String HOME = "https://mbanifawaz.github.io/Quran-3D/";
    FrameLayout root;
    WebView web;
    View full;
    WebChromeClient.CustomViewCallback fullDone;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        root = new FrameLayout(this);
        setContentView(root);
        start();
    }

    void start() {
        web = new WebView(this);
        web.setBackgroundColor(0xff0c211c);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUseWideViewPort(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setUserAgentString(s.getUserAgentString() + " TV");      // the site picks its TV layout and stays online only
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (r.getUrl().toString().startsWith(HOME)) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); } catch (Exception e) { /* no browser */ }
                return true;
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) v.postDelayed(() -> { if (v == web) v.loadUrl(HOME); }, 5000);
            }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                if (v == web) { web = null; root.removeAllViews(); v.destroy(); if (!isFinishing()) start(); }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onShowCustomView(View v, CustomViewCallback done) {
                full = v; fullDone = done; root.addView(v); v.requestFocus();
            }
            @Override public void onHideCustomView() {
                if (full != null) root.removeView(full);
                full = null; fullDone = null; if (web != null) web.requestFocus();
            }
        });
        root.addView(web);
        web.requestFocus();
        web.loadUrl(HOME);
    }

    @Override public void onWindowFocusChanged(boolean has) {
        super.onWindowFocusChanged(has);
        if (has) root.setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }

    /** The site keeps a history entry for each open panel, so Back closes the panel first and leaves the app last. */
    @Override public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack(); else if (fullDone != null) fullDone.onCustomViewHidden(); else finish();
    }

    /** Leaving the app closes it: the recitation stops and the TV gets its memory back. The site remembers the page. */
    @Override protected void onStop() { super.onStop(); finish(); }

    @Override protected void onDestroy() {
        if (web != null) { WebView v = web; web = null; root.removeAllViews(); v.destroy(); }
        super.onDestroy();
    }
}
