package fr.accesdirectaide.app;

import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;

/**
 * Capacitor shows server.errorPath (the bundled offline page) for network errors AND for HTTP errors. An HTTP error (404 of an unknown page,
 * 503 during maintenance) is the website's own answer: it is displayed as the website sent it, never replaced by « you are not connected ».
 * Network errors keep Capacitor's behaviour (BridgeWebViewClient.onReceivedError loads the offline page).
 */
public class AdaWebViewClient extends BridgeWebViewClient {

    public AdaWebViewClient(Bridge bridge) {
        super(bridge);
    }

    @Override
    public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse errorResponse) {
        // Intentionally empty: keep the website's error page.
    }
}
