package fr.accesdirectaide.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

/**
 * AccesDirectAide Android shell (B14). The WebView shows https://www.accesdirectaide.fr (capacitor.config.json server.url); the website stays the
 * single source, with its own Content-Security-Policy, cookies and service worker. This class only adds:
 *  - App Links: a verified https://www.accesdirectaide.fr/... (or accesdirectaide.fr) link opens that page inside the app;
 *  - the bundled offline page only for a lost connection, never for an HTTP error page of the website (AdaWebViewClient);
 *  - no file:// or content:// loading inside the WebView.
 */
public class MainActivity extends BridgeActivity {

    static final String SITE_HOST = "www.accesdirectaide.fr";
    static final String APEX_HOST = "accesdirectaide.fr";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (bridge == null) {
            return;
        }
        WebView webView = bridge.getWebView();
        WebSettings settings = webView.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        bridge.setWebViewClient(new AdaWebViewClient(bridge));
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        Uri target = siteLink(intent);
        if (target != null && bridge != null) {
            bridge.getWebView().loadUrl(target.toString());
        }
    }

    /** Returns the website page an App Link points to, or null for anything else (other hosts, schemes, ports or credentials are ignored). */
    static Uri siteLink(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) {
            return null;
        }
        Uri data = intent.getData();
        if (data == null || !"https".equalsIgnoreCase(data.getScheme()) || data.getPort() != -1 || data.getUserInfo() != null) {
            return null;
        }
        String host = data.getHost();
        if (SITE_HOST.equalsIgnoreCase(host)) {
            return data;
        }
        if (APEX_HOST.equalsIgnoreCase(host)) {
            return data.buildUpon().authority(SITE_HOST).build();
        }
        return null;
    }
}
