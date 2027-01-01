// SPDX-License-Identifier: Apache-2.0
package org.hemium.fixture;

import android.app.Activity;
import android.app.AlertDialog;
import android.os.Bundle;
import android.view.MotionEvent;
import android.widget.ScrollView;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Local target for the WebDriver checks. Never posts notifications. */
public final class MainActivity extends Activity {
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        if (getIntent().getData() != null && "web".equals(getIntent().getData().getHost())) {
            android.webkit.WebView.setWebContentsDebuggingEnabled(true);
            android.webkit.WebView view = new android.webkit.WebView(this);
            setContentView(view);
            view.loadData("<title>Hemium fixture</title><button>Submit</button>", "text/html", "UTF-8");
            return;
        }
        if (getIntent().getData() != null && "receipt".equals(getIntent().getData().getHost())) {
            TextView receipt = new TextView(this);
            receipt.setPadding(dp(16), dp(48), dp(16), dp(16));
            receipt.setContentDescription("Receipt");
            receipt.setText(getIntent().getData().getQueryParameter("order"));
            setContentView(receipt);
            return;
        }
        LinearLayout form = new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        form.setPadding(32, 144, 32, 32);
        EditText input = new EditText(this);
        input.setContentDescription("Input");
        input.setSingleLine(true);
        input.setShowSoftInputOnFocus(false);
        Button button = new Button(this);
        button.setContentDescription("Submit");
        button.setText("Submit");
        TextView result = new TextView(this);
        result.setContentDescription("Result");
        result.setText("Ready");
        result.setTextSize(22);
        button.setOnClickListener(v -> result.setText(input.getText().toString()));
        button.setOnLongClickListener(v -> {
            new AlertDialog.Builder(this)
                .setTitle("Confirm submission")
                .setMessage("Submit this form?")
                .setPositiveButton("Submit", (dialog, which) -> result.setText("Accepted"))
                .setNegativeButton("Cancel", (dialog, which) -> result.setText("Dismissed"))
                .show();
            return true;
        });
        form.addView(input);
        form.addView(button);
        form.addView(result);
        Button gestures = new Button(this);
        gestures.setContentDescription("Gestures");
        gestures.setText("Gestures");
        gestures.setOnClickListener(v -> showGestures());
        form.addView(gestures);
        setContentView(form);
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void showGestures() {
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(16), dp(32), dp(16), dp(20));
        panel.setFocusableInTouchMode(true);
        EditText keyboard = new EditText(this);
        keyboard.setContentDescription("Keyboard");
        keyboard.setSingleLine(true);
        panel.addView(keyboard);
        panel.addView(new TouchPad(), new LinearLayout.LayoutParams(-1, dp(156)));

        ScrollView scroll = new ScrollView(this);
        scroll.setContentDescription("List");
        LinearLayout items = new LinearLayout(this);
        items.setOrientation(LinearLayout.VERTICAL);
        for (int i = 0; i < 24; i++) {
            TextView item = new TextView(this);
            item.setContentDescription("Row " + i);
            item.setText("Row " + i);
            item.setTextSize(20);
            items.addView(item, new LinearLayout.LayoutParams(-1, dp(60)));
        }
        scroll.addView(items);
        panel.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1));
        setContentView(panel);
        panel.requestFocus();
    }

    // Report the pointer stream Android actually delivered to this view.
    // Neither the server nor the Python client supplies the expected label.
    private final class TouchPad extends TextView {
        private float x, y;
        private double initialSpan, lastSpan;
        private int taps;
        TouchPad() {
            super(MainActivity.this);
            setContentDescription("Touch pad");
            setText("Ready");
            setTextSize(20);
            setClickable(true);
        }
        private double span(MotionEvent event) {
            return Math.hypot(event.getX(0) - event.getX(1), event.getY(0) - event.getY(1));
        }
        @Override public boolean onTouchEvent(MotionEvent event) {
            switch (event.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    x = event.getX();
                    y = event.getY();
                    initialSpan = lastSpan = 0;
                    break;
                case MotionEvent.ACTION_POINTER_DOWN:
                    initialSpan = lastSpan = span(event);
                    break;
                case MotionEvent.ACTION_MOVE:
                case MotionEvent.ACTION_POINTER_UP:
                    if (event.getPointerCount() == 2) lastSpan = span(event);
                    break;
                case MotionEvent.ACTION_UP:
                    if (Math.abs(lastSpan - initialSpan) > dp(8)) {
                        setText(lastSpan > initialSpan ? "Spread" : "Pinch");
                    } else if (Math.abs(event.getX() - x) > dp(24)) {
                        setText(event.getX() > x ? "Right" : "Left");
                    } else if (Math.abs(event.getY() - y) > dp(24)) {
                        setText(event.getY() > y ? "Down" : "Up");
                    } else {
                        setText("Taps " + (++taps));
                    }
                    break;
            }
            return true;
        }
    }
}
