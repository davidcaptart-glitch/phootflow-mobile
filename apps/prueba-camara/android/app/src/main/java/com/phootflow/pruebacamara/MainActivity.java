package com.phootflow.pruebacamara;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.media.ExifInterface;
import android.net.ConnectivityManager;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.provider.Settings;
import android.text.InputType;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import com.phootflow.pruebacamara.ptp.Finder;
import com.phootflow.pruebacamara.ptp.ObjectInfo;
import com.phootflow.pruebacamara.ptp.Probe;
import com.phootflow.pruebacamara.ptp.Report;

import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.SecureRandom;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** Una sola pantalla: cómo se conectan, qué está pasando, la última foto y el registro. */
public class MainActivity extends Activity {
    private static final int BG = 0xFF05070F, PANEL = 0xFF0C1120, LINE = 0xFF232C47, TEXT = 0xFFF4F6FF,
            MUTED = 0xFFA3ADC8, PINK = 0xFFFF1493, VIOLET = 0xFF7B2FF7, OK = 0xFF2ED3A0, WARN = 0xFFF5B942;

    private static final String STEPS_CAMERA = "En la cámara:\n"
            + "1. MENU › Red › Conex./PC rem. › Función PC remoto › PC remoto: Activar.\n"
            + "2. En esa misma pantalla, Inform. Wi-Fi Direct: ahí salen el nombre (empieza por DIRECT-) y la "
            + "contraseña.\n\n"
            + "En el móvil: escribe esa contraseña y pulsa Empezar. Android te enseñará la wifi de la cámara: tócala.";
    private static final String STEPS_PHONE = "En el móvil: activa la Zona Wi-Fi.\n\nEn la cámara:\n"
            + "1. MENU › Red › Wi-Fi › Conectar por Wi-Fi: Activar.\n"
            + "2. Conf. punto acceso: elige la wifi de tu móvil y escribe su contraseña.\n"
            + "3. MENU › Red › Conex./PC rem. › Función PC remoto › PC remoto: Activar.\n\n"
            + "Vuelve aquí y pulsa Empezar.";

    private LinearLayout wayCamera, wayPhone, options, live;
    private TextView steps, status, numbers, bar, log;
    private TextView go, shot, hotspot, share, save;
    private EditText password, manual;
    private CheckBox joined, raw;
    private ImageView last;

    private boolean phone, running, wifiLost;
    private Probe probe;
    private Report report;
    /** Los registros de las pruebas de antes: se hacen dos seguidas y no se puede perder la primera. */
    private volatile String before = "";
    private ConnectivityManager.NetworkCallback callback;
    private WifiManager.WifiLock lock;
    private long lastProgress;
    private int run;

    // ---- pantalla ---------------------------------------------------------------------------------------------

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout page = column(20);
        page.addView(text("Prueba de la cámara", 26, TEXT, true));
        page.addView(gap(text("Mira si las fotos llegan al móvil por wifi mientras disparas. Solo lee: nunca borra, "
                + "ni dispara, ni cambia ajustes de la cámara.", 15, MUTED, false), 6));

        options = column(0);
        options.addView(gap(text("CÓMO SE CONECTAN", 12, MUTED, true), 22));
        wayCamera = way("La wifi de la cámara", "El móvil se une a la cámara.", false);
        wayPhone = way("La wifi de tu móvil", "La cámara se une a tu Zona Wi-Fi. Sigues con datos.", true);
        options.addView(gap(wayCamera, 8));
        options.addView(gap(wayPhone, 8));
        steps = text("", 15, TEXT, false);
        steps.setLineSpacing(0, 1.15f);
        options.addView(gap(steps, 16));
        hotspot = button("Abrir los ajustes de la Zona Wi-Fi", false);
        hotspot.setOnClickListener(v -> openHotspot());
        options.addView(gap(hotspot, 12));
        password = field("Contraseña de la wifi de la cámara");
        options.addView(gap(password, 12));
        joined = check("Ya he unido el móvil a esa wifi en los ajustes");
        joined.setOnCheckedChangeListener((b, on) -> refresh());
        options.addView(gap(joined, 4));
        manual = field("Dirección de la cámara (solo si no la encuentra)");
        manual.setInputType(InputType.TYPE_CLASS_PHONE);
        options.addView(gap(manual, 4));
        raw = check("Copiar también el RAW (tarda más)");
        options.addView(gap(raw, 4));
        page.addView(options);

        go = button("Empezar", true);
        go.setOnClickListener(v -> {
            if (running) stop();
            else start();
        });
        page.addView(gap(go, 16));

        live = card();
        status = text("", 18, TEXT, true);
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        live.addView(status);
        bar = text("", 14, WARN, false);
        live.addView(gap(bar, 4));
        last = new ImageView(this);
        last.setAdjustViewBounds(true);
        last.setMaxHeight(dp(280));
        last.setContentDescription("La última foto que ha llegado");
        live.addView(gap(last, 10));
        numbers = text("", 15, MUTED, false);
        live.addView(gap(numbers, 8));
        shot = button("Disparo ahora", false);
        shot.setOnClickListener(v -> {
            if (probe != null) probe.shot();
            log();
        });
        live.addView(gap(shot, 12));
        live.addView(gap(text("Púlsalo a la vez que el disparador para medir desde el disparo. No dispara la cámara.",
                13, MUTED, false), 6));
        page.addView(gap(live, 18));

        page.addView(gap(text("REGISTRO", 12, MUTED, true), 24));
        LinearLayout pair = new LinearLayout(this);
        share = button("Compartir…", false);
        save = button("Guardar", false);
        share.setOnClickListener(v -> share());
        save.setOnClickListener(v -> save());
        pair.addView(share, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        LinearLayout.LayoutParams right = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1);
        right.leftMargin = dp(10);
        pair.addView(save, right);
        page.addView(gap(pair, 8));
        log = text("", 12, MUTED, false);
        log.setTypeface(Typeface.MONOSPACE);
        log.setTextIsSelectable(true);
        page.addView(gap(log, 12));

        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(BG);
        scroll.setFillViewport(true);
        scroll.addView(page);
        scroll.setOnApplyWindowInsetsListener((v, in) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = in.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(i.left, i.top, i.right, i.bottom);
            } else {
                v.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(),
                        in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
            }
            return in;
        });
        setContentView(scroll);
        log.setText(old());
        live.setVisibility(View.GONE);
        refresh();
    }

    private void refresh() {
        mark(wayCamera, !phone);
        mark(wayPhone, phone);
        steps.setText(phone ? STEPS_PHONE : STEPS_CAMERA);
        hotspot.setVisibility(phone ? View.VISIBLE : View.GONE);
        password.setVisibility(phone || joined.isChecked() ? View.GONE : View.VISIBLE);
        joined.setVisibility(phone ? View.GONE : View.VISIBLE);
        manual.setVisibility(!phone && joined.isChecked() ? View.VISIBLE : View.GONE);
        options.setVisibility(running ? View.GONE : View.VISIBLE);
        go.setText(running ? "Terminar la prueba" : "Empezar");
        can();
        shot.setVisibility(running ? View.VISIBLE : View.GONE);
    }

    private void can() {
        boolean has = log.length() > 0;
        share.setEnabled(has);
        save.setEnabled(has);
        share.setAlpha(has ? 1 : .45f);
        save.setAlpha(has ? 1 : .45f);
    }

    // ---- la prueba --------------------------------------------------------------------------------------------

    private void start() {
        String key = password.getText().toString().trim();
        if (!phone && !joined.isChecked() && (key.length() < 8 || key.length() > 63)) {
            password.setError("Escribe la contraseña que enseña la cámara (8 letras o más)");
            password.requestFocus();
            return;
        }
        int me = ++run;
        running = true;
        wifiLost = false;
        before = old();
        if (before.length() > 60000) before = before.substring(0, 60000);
        report = new Report(SystemClock::elapsedRealtime);
        report.head(new SimpleDateFormat("d/M/yyyy, HH:mm", new Locale("es")).format(new Date()));
        report.head("Móvil: " + Build.MODEL + ", Android " + Build.VERSION.RELEASE);
        report.head("Forma: " + (phone ? "la cámara unida a la wifi del móvil" : "el móvil unido a la wifi de la cámara")
                + (raw.isChecked() ? " · copia también el RAW" : ""));
        if (Link.vpn(this)) report.head("Ojo: hay una VPN activa en el móvil.");
        last.setImageDrawable(null);
        numbers.setText("");
        bar.setText("");
        live.setVisibility(View.VISIBLE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        status(phone ? "Mirando tu Zona Wi-Fi…" : "Uniéndome a la wifi de la cámara…");
        refresh();
        View f = getCurrentFocus();
        if (f != null) {
            getSystemService(android.view.inputmethod.InputMethodManager.class)
                    .hideSoftInputFromWindow(f.getWindowToken(), 0);
        }
        if (phone) {
            Link l = Link.hotspot(this);
            if (l == null) {
                over(me, "Tu móvil no está compartiendo su wifi. Activa la Zona Wi-Fi y vuelve a empezar.");
            } else {
                go(me, l);
            }
            return;
        }
        long t = SystemClock.elapsedRealtime();
        String address = joined.isChecked() ? manual.getText().toString().trim() : "";
        callback = Link.camera(this, joined.isChecked() ? null : key, address, new Link.Ready() {
            @Override
            public void ready(Link link) {
                runOnUiThread(() -> {
                    if (me != run || !running) return;
                    report.add("Unido a la wifi en " + Report.seconds(SystemClock.elapsedRealtime() - t) + ".");
                    go(me, link);
                });
            }

            @Override
            public void failed(String why) {
                runOnUiThread(() -> over(me, why));
            }

            @Override
            public void lost() {
                runOnUiThread(() -> {
                    if (me != run || !running) return;
                    wifiLost = true;
                    report.add("El móvil ha perdido la wifi de la cámara.");
                    if (probe != null) probe.stop();
                });
            }
        });
    }

    private void go(int me, Link link) {
        report.add(Link.internet(this));
        WifiManager wifi = getApplicationContext().getSystemService(WifiManager.class);
        lock = wifi.createWifiLock(WifiManager.WIFI_MODE_FULL_LOW_LATENCY, "phootflow:prueba");
        lock.acquire();
        probe = new Probe(new Finder(link.sockets), link.likely, link.rest, guid(), getCacheDir(), raw.isChecked(),
                report, new Probe.Listener() {
            @Override
            public void status(String s) {
                runOnUiThread(() -> {
                    if (me != run) return;
                    MainActivity.this.status(s);
                    bar.setText("");
                    log();
                });
            }

            @Override
            public void progress(long done, long total) {
                long now = SystemClock.elapsedRealtime();
                if (now - lastProgress < 120 || total <= 0) return;
                lastProgress = now;
                runOnUiThread(() -> {
                    if (me == run) bar.setText(done * 100 / total + " %");
                });
            }

            @Override
            public void photo(File file, ObjectInfo info, long bytes, long copyMs, long waitMs) {
                Bitmap b = info.photo() ? preview(file) : null;
                String n = report.photos() + (report.photos() == 1 ? " foto" : " fotos") + " · la última: "
                        + Report.size(bytes) + ", copiada en " + Report.seconds(copyMs)
                        + (waitMs >= 0 ? "\n" + Report.seconds(waitMs) + " desde que pulsaste «Disparo ahora»" : "");
                keep(all());
                runOnUiThread(() -> {
                    if (me != run) return;
                    if (b != null) last.setImageBitmap(b);
                    numbers.setText(n);
                    numbers.setTextColor(OK);
                });
            }

            @Override
            public void end(Probe.End why, String text) {
                runOnUiThread(() -> over(me, text));
            }
        }, SystemClock::elapsedRealtime, new Probe.Times());
        new Thread(probe, "prueba").start();
    }

    private void stop() {
        if (probe != null) {
            go.setEnabled(false);
            go.setText("Terminando…");
            probe.stop();
        } else {
            over(run, "Parada antes de conectar.");
        }
    }

    private void over(int me, String text) {
        if (me != run || !running) return;
        running = false;
        if (wifiLost) text = "El móvil se ha salido de la wifi de la cámara. " + text;
        if (probe != null) report.add(Link.internet(this));
        report.verdict(text);
        probe = null;
        if (callback != null) {
            try {
                getSystemService(ConnectivityManager.class).unregisterNetworkCallback(callback);
            } catch (IllegalArgumentException ignored) {
                // ya se había soltado sola al no unirse
            }
            callback = null;
        }
        if (lock != null && lock.isHeld()) lock.release();
        lock = null;
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        go.setEnabled(true);
        bar.setText("");
        status(text);
        log();
        keep(all());
        refresh();
    }

    @Override
    protected void onDestroy() {
        if (running) {
            if (probe != null) probe.stop();
            over(run, "La app se ha cerrado.");
        }
        super.onDestroy();
    }

    private void status(String s) {
        status.setText(s);
    }

    private String all() {
        return before.isEmpty() ? report.text() : report.text() + "\n────────────────────\n\n" + before;
    }

    private void log() {
        if (report != null) log.setText(all());
        can();
    }

    /** Una clave al azar de esta instalación: es como la cámara reconoce que es el mismo móvil. */
    private byte[] guid() {
        SharedPreferences p = getSharedPreferences("prueba", MODE_PRIVATE);
        String s = p.getString("guid", null);
        if (s != null) return Base64.decode(s, Base64.NO_WRAP);
        byte[] g = new byte[16];
        new SecureRandom().nextBytes(g);
        p.edit().putString("guid", Base64.encodeToString(g, Base64.NO_WRAP)).apply();
        return g;
    }

    private static Bitmap preview(File f) {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(f.getPath(), o);
        o.inSampleSize = 1;
        while (Math.max(o.outWidth, o.outHeight) / o.inSampleSize > 1800) o.inSampleSize *= 2;
        o.inJustDecodeBounds = false;
        Bitmap b = BitmapFactory.decodeFile(f.getPath(), o);
        if (b == null) return null;
        int turn = 0;
        try {
            int o6 = new ExifInterface(f.getPath()).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1);
            turn = o6 == ExifInterface.ORIENTATION_ROTATE_90 ? 90 : o6 == ExifInterface.ORIENTATION_ROTATE_180 ? 180
                    : o6 == ExifInterface.ORIENTATION_ROTATE_270 ? 270 : 0;
        } catch (IOException ignored) {
            // sin datos de giro: tal cual
        }
        if (turn == 0) return b;
        Matrix m = new Matrix();
        m.postRotate(turn);
        return Bitmap.createBitmap(b, 0, 0, b.getWidth(), b.getHeight(), m, true);
    }

    // ---- registro ---------------------------------------------------------------------------------------------

    private File file() {
        return new File(getFilesDir(), "registro.txt");
    }

    private void keep(String t) {
        try {
            Files.write(file().toPath(), t.getBytes(StandardCharsets.UTF_8));
        } catch (IOException ignored) {
            // sin sitio: sigue en pantalla
        }
    }

    private String old() {
        try {
            return new String(Files.readAllBytes(file().toPath()), StandardCharsets.UTF_8);
        } catch (IOException e) {
            return "";
        }
    }

    private void share() {
        Intent i = new Intent(Intent.ACTION_SEND).setType("text/plain")
                .putExtra(Intent.EXTRA_SUBJECT, "Prueba de la cámara por wifi")
                .putExtra(Intent.EXTRA_TEXT, log.getText().toString());
        startActivity(Intent.createChooser(i, "Compartir el registro"));
    }

    private void save() {
        ContentValues v = new ContentValues();
        String name = "prueba-camara-" + new SimpleDateFormat("yyyyMMdd-HHmm", Locale.ROOT).format(new Date()) + ".txt";
        v.put(MediaStore.Downloads.DISPLAY_NAME, name);
        v.put(MediaStore.Downloads.MIME_TYPE, "text/plain");
        Uri u = null;
        try {
            u = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            if (u == null) throw new IOException();
            try (OutputStream o = getContentResolver().openOutputStream(u)) {
                if (o == null) throw new IOException();
                o.write(log.getText().toString().getBytes(StandardCharsets.UTF_8));
            }
            Toast.makeText(this, "Guardado en Descargas: " + name, Toast.LENGTH_LONG).show();
        } catch (IOException | RuntimeException e) {
            if (u != null) getContentResolver().delete(u, null, null);
            Toast.makeText(this, "No se ha podido guardar. Usa «Compartir…».", Toast.LENGTH_LONG).show();
        }
    }

    private void openHotspot() {
        try {
            startActivity(new Intent().setClassName("com.android.settings", "com.android.settings.TetherSettings"));
        } catch (ActivityNotFoundException | SecurityException e) {
            startActivity(new Intent(Settings.ACTION_WIRELESS_SETTINGS));
        }
    }

    // ---- piezas -----------------------------------------------------------------------------------------------

    private int dp(float v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private LinearLayout column(int pad) {
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        l.setPadding(dp(pad), dp(pad), dp(pad), dp(pad));
        return l;
    }

    private GradientDrawable box(int fill, int line, float radius, int width) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(fill);
        d.setCornerRadius(dp(radius));
        d.setStroke(dp(width), line);
        return d;
    }

    private LinearLayout card() {
        LinearLayout l = column(16);
        l.setBackground(box(PANEL, LINE, 16, 1));
        return l;
    }

    private LinearLayout way(String title, String sub, boolean forPhone) {
        LinearLayout l = card();
        l.addView(text(title, 17, TEXT, true));
        l.addView(gap(text(sub, 14, MUTED, false), 2));
        l.setClickable(true);
        l.setFocusable(true);
        l.setOnClickListener(v -> {
            phone = forPhone;
            refresh();
        });
        return l;
    }

    private void mark(LinearLayout l, boolean on) {
        l.setBackground(box(PANEL, on ? PINK : LINE, 16, on ? 2 : 1));
        l.setSelected(on);
        if (Build.VERSION.SDK_INT >= 30) l.setStateDescription(on ? "Elegida" : "Sin elegir");
    }

    private TextView text(String s, int sp, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        if (bold) t.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        return t;
    }

    private TextView button(String s, boolean main) {
        android.widget.Button b = new android.widget.Button(this);
        b.setText(s);
        b.setAllCaps(false);
        b.setTextSize(16);
        b.setTextColor(TEXT);
        b.setGravity(Gravity.CENTER);
        b.setMinHeight(dp(52));
        b.setStateListAnimator(null);
        GradientDrawable d = main
                ? new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, new int[]{PINK, VIOLET})
                : box(0xFF161D33, LINE, 14, 1);
        d.setCornerRadius(dp(14));
        b.setBackground(new android.graphics.drawable.RippleDrawable(
                android.content.res.ColorStateList.valueOf(0x33FFFFFF), d, null));
        return b;
    }

    private EditText field(String hint) {
        EditText e = new EditText(this);
        e.setHint(hint);
        e.setHintTextColor(MUTED);
        e.setTextColor(TEXT);
        e.setTextSize(16);
        e.setSingleLine(true);
        // se ve lo que se escribe (hay que copiarla de la cámara) y el teclado no la aprende
        e.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD
                | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        e.setPadding(dp(14), dp(14), dp(14), dp(14));
        e.setBackground(box(PANEL, LINE, 12, 1));
        return e;
    }

    private CheckBox check(String s) {
        CheckBox c = new CheckBox(this);
        c.setText(s);
        c.setTextColor(TEXT);
        c.setTextSize(15);
        c.setMinHeight(dp(48));
        return c;
    }

    private <T extends View> T gap(T v, int top) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT);
        p.topMargin = dp(top);
        v.setLayoutParams(p);
        return v;
    }
}
