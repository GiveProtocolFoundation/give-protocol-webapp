package io.giveprotocol.app;

import android.os.Bundle;
import android.webkit.WebSettings;
import androidx.activity.EdgeToEdge;
import androidx.webkit.WebSettingsCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        enablePaymentRequest();
    }

    /**
     * Google Pay inside HelcimPay.js uses the Payment Request API, which is off
     * by default in Android WebView. Without it the Google Pay button opens
     * Chrome and fails with OR_BIBED_21. Needs WebView 137+ and Google Play
     * services 25.18.30+ on the phone (spike, foundation-ops#103).
     */
    private void enablePaymentRequest() {
        if (getBridge() == null || getBridge().getWebView() == null) {
            return;
        }
        WebSettings settings = getBridge().getWebView().getSettings();
        if (WebViewFeature.isFeatureSupported(WebViewFeature.PAYMENT_REQUEST)) {
            WebSettingsCompat.setPaymentRequestEnabled(settings, true);
        }
    }
}
