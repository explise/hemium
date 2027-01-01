// SPDX-License-Identifier: Apache-2.0
package org.hemium.fixture;

public final class ProbeReceiver extends android.content.BroadcastReceiver {
    @Override public void onReceive(android.content.Context context, android.content.Intent intent) {
        if ("org.hemium.fixture.PROBE".equals(intent.getAction())
                && "text/plain".equals(intent.getType())
                && intent.getIntExtra("count", 0) == 42
                && intent.getBooleanExtra("ready", false)
                && "Hello Android".equals(intent.getStringExtra("message"))) {
            setResultCode(42);
        }
    }
}
