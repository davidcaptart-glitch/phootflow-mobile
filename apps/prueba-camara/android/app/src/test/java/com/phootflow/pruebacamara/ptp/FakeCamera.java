package com.phootflow.pruebacamara.ptp;

import java.io.ByteArrayOutputStream;
import java.io.Closeable;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentSkipListMap;

/**
 * Cámara simulada: contesta PTP/IP por la red. Con {@code main} sirve para probar la app en el emulador
 * (cada N segundos «dispara» una foto inventada).
 */
public final class FakeCamera implements Closeable {
    public enum Mode { STANDARD, NO_EVENTS, REFUSES, BUSY, MUTE, SONY_SILENT, SONY_EMPTY, NO_CARD }

    static final class Shot {
        final String name;
        final byte[] data;
        volatile int busy;

        Shot(String name, byte[] data) {
            this.name = name;
            this.data = data;
        }
    }

    final Mode mode;
    final ServerSocket server;
    final Map<Integer, Shot> card = new ConcurrentSkipListMap<>();
    /** Todo lo que le han pedido: para comprobar que solo se lee. */
    final List<Integer> asked = Collections.synchronizedList(new ArrayList<>());
    private final Map<Integer, Socket> eventSockets = new ConcurrentHashMap<>();
    private final List<Socket> open = Collections.synchronizedList(new ArrayList<>());
    volatile int cutAfter = -1, probeAnswers, sentShort, chunk = 32768, slowMs;
    private int next = 1, connections;

    FakeCamera(Mode mode, int port, InetAddress on) throws IOException {
        this.mode = mode;
        server = new ServerSocket(port, 50, on);
        Thread t = new Thread(() -> {
            while (!server.isClosed()) {
                try {
                    Socket s = server.accept();
                    open.add(s);
                    Thread c = new Thread(() -> serve(s));
                    c.setDaemon(true);
                    c.start();
                } catch (IOException e) {
                    return;
                }
            }
        });
        t.setDaemon(true);
        t.start();
    }

    FakeCamera(Mode mode) throws IOException {
        this(mode, 0, InetAddress.getLoopbackAddress());
    }

    int put(String name, byte[] data) {
        int h = next++;
        card.put(h, new Shot(name, data));
        return h;
    }

    int shoot(String name, byte[] data) throws IOException {
        int h = put(name, data);
        if (mode == Mode.STANDARD) event(Ptp.EVENT_OBJECT_ADDED, h);
        return h;
    }

    void event(int code, int param) throws IOException {
        for (Socket s : eventSockets.values()) {
            if (!s.isClosed()) {
                PtpIp.send(s.getOutputStream(), PtpIp.EVENT,
                        PtpIp.body(10).putShort((short) code).putInt(0).putInt(param));
            }
        }
    }

    void probe() throws IOException {
        for (Socket s : eventSockets.values()) PtpIp.send(s.getOutputStream(), PtpIp.PROBE, PtpIp.body(0));
    }

    void cut() {
        synchronized (open) {
            for (Socket s : open) PtpIp.shut(s);
            open.clear();
        }
        eventSockets.clear();
    }

    void renumber() {
        List<Shot> all = new ArrayList<>(card.values());
        card.clear();
        next = 1000;
        for (Shot s : all) card.put(next++, s);
    }

    @Override
    public void close() throws IOException {
        server.close();
        cut();
    }

    private void serve(Socket s) {
        try {
            DataInputStream in = new DataInputStream(s.getInputStream());
            OutputStream out = s.getOutputStream();
            while (true) {
                int len = Integer.reverseBytes(in.readInt());
                int type = Integer.reverseBytes(in.readInt());
                ByteBuffer b = PtpIp.rest(in, len - 8);
                if (type == PtpIp.INIT_COMMAND) {
                    if (mode == Mode.MUTE) continue;
                    if (mode == Mode.REFUSES || mode == Mode.BUSY) {
                        PtpIp.send(out, PtpIp.INIT_FAIL, PtpIp.body(4).putInt(mode == Mode.BUSY ? 2 : 1));
                        return;
                    }
                    byte[] name = "ILCE-6700\0".getBytes(StandardCharsets.UTF_16LE);
                    PtpIp.send(out, PtpIp.INIT_COMMAND_ACK, PtpIp.body(4 + 16 + name.length + 4)
                            .putInt(++connections).put(new byte[16]).put(name).putInt(0x10000));
                } else if (type == PtpIp.INIT_EVENT) {
                    eventSockets.put(b.getInt(), s);
                    PtpIp.send(out, PtpIp.INIT_EVENT_ACK, PtpIp.body(0));
                } else if (type == PtpIp.PROBE_ACK) {
                    probeAnswers++;
                } else if (type == PtpIp.REQUEST) {
                    b.getInt();
                    int op = b.getShort() & 0xFFFF;
                    int id = b.getInt();
                    asked.add(op);
                    if (!answer(out, op, id, b)) return;
                }
            }
        } catch (IOException ignored) {
            // se ha ido
        }
    }

    private boolean answer(OutputStream out, int op, int id, ByteBuffer p) throws IOException {
        switch (op) {
            case Ptp.GET_DEVICE_INFO:
                data(out, id, device());
                return respond(out, id, Ptp.OK);
            case Ptp.OPEN_SESSION:
            case Ptp.CLOSE_SESSION:
                return respond(out, id, Ptp.OK);
            case Ptp.GET_STORAGE_IDS:
                if (mode == Mode.SONY_SILENT) return true;
                data(out, id, mode == Mode.SONY_EMPTY || mode == Mode.NO_CARD ? list() : list(0x00010001));
                return respond(out, id, Ptp.OK);
            case Ptp.GET_OBJECT_HANDLES: {
                int[] h = card.keySet().stream().mapToInt(Integer::intValue).toArray();
                data(out, id, list(h));
                return respond(out, id, Ptp.OK);
            }
            case Ptp.GET_OBJECT_INFO: {
                Shot s = card.get(p.getInt());
                if (s == null) return respond(out, id, 0x2009);
                if (s.busy > 0) {
                    s.busy--;
                    return respond(out, id, Ptp.DEVICE_BUSY);
                }
                data(out, id, info(s));
                return respond(out, id, Ptp.OK);
            }
            case Ptp.GET_OBJECT: {
                Shot s = card.get(p.getInt());
                PtpIp.send(out, PtpIp.START_DATA, PtpIp.body(12).putInt(id).putLong(s.data.length));
                int end = s.data.length - sentShort;
                for (int i = 0; i < end; i += chunk) {
                    if (cutAfter >= 0 && i >= cutAfter) {
                        cutAfter = -1;
                        cut();
                        return false;
                    }
                    if (slowMs > 0) pause(slowMs);
                    int n = Math.min(chunk, end - i);
                    boolean last = i + n >= end;
                    PtpIp.send(out, last ? PtpIp.END_DATA : PtpIp.DATA,
                            PtpIp.body(4 + n).putInt(id).put(s.data, i, n));
                }
                return respond(out, id, Ptp.OK);
            }
            default:
                return respond(out, id, Ptp.NOT_SUPPORTED);
        }
    }

    private static void pause(int ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    private static boolean respond(OutputStream out, int id, int code) throws IOException {
        PtpIp.send(out, PtpIp.RESPONSE, PtpIp.body(6).putShort((short) code).putInt(id));
        return true;
    }

    private static void data(OutputStream out, int id, byte[] d) throws IOException {
        PtpIp.send(out, PtpIp.START_DATA, PtpIp.body(12).putInt(id).putLong(d.length));
        PtpIp.send(out, PtpIp.END_DATA, PtpIp.body(4 + d.length).putInt(id).put(d));
    }

    private static byte[] list(int... v) {
        ByteBuffer b = PtpIp.body(4 + 4 * v.length).putInt(v.length);
        for (int x : v) b.putInt(x);
        return b.array();
    }

    static final class Out {
        final ByteArrayOutputStream b = new ByteArrayOutputStream();

        Out n(long v, int bytes) {
            for (int i = 0; i < bytes; i++) b.write((int) (v >> (8 * i)));
            return this;
        }

        Out codes(int... c) {
            n(c.length, 4);
            for (int x : c) n(x, 2);
            return this;
        }

        Out text(String t) {
            if (t.isEmpty()) return n(0, 1);
            n(t.length() + 1, 1);
            for (char c : t.toCharArray()) n(c, 2);
            return n(0, 2);
        }
    }

    private byte[] device() {
        boolean sony = mode != Mode.NO_CARD;
        Out o = new Out().n(100, 2).n(0x11, 4).n(100, 2).text(sony ? "Sony PTP Extensions" : "").n(0, 2);
        if (sony) o.codes(0x1001, 0x1002, 0x1003, 0x1004, 0x1007, 0x1008, 0x1009, 0x100B, 0x9201, 0x9202);
        else o.codes(0x1001, 0x1002, 0x1003, 0x1004, 0x1007, 0x1008, 0x1009);
        return o.codes(mode == Mode.NO_EVENTS ? new int[0] : new int[]{0x4002}).codes().codes().codes(0x3801)
                .text(sony ? "Sony Corporation" : "Otra").text("ILCE-6700").text("2.00").text("SERIE-SECRETA-123")
                .b.toByteArray();
    }

    private static byte[] info(Shot s) {
        boolean folder = s.data == null;
        return new Out().n(0x10001, 4).n(folder ? 0x3001 : 0x3801, 2).n(0, 2).n(folder ? 0 : s.data.length, 4)
                .n(0x3808, 2).n(0, 4).n(160, 4).n(120, 4).n(6192, 4).n(4128, 4).n(24, 4).n(0, 4).n(0, 2).n(0, 4)
                .n(0, 4).text(s.name).text("20261224T120000").text("").text("").b.toByteArray();
    }

    /** Foto inventada: un degradado con ruido, sin nada real. */
    static byte[] picture(int w, int h, int seed) throws IOException {
        java.awt.image.BufferedImage im = new java.awt.image.BufferedImage(w, h, 1);
        java.util.Random r = new java.util.Random(seed);
        int base = r.nextInt(0xFFFFFF);
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                int v = (x * 255 / w + r.nextInt(24)) & 255;
                im.setRGB(x, y, ((base >> 16 & 255) * v / 255) << 16 | ((base >> 8 & 255) * y / h) << 8 | v);
            }
        }
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        javax.imageio.ImageIO.write(im, "jpg", b);
        return b.toByteArray();
    }

    /** {@code FakeCamera [MODO] [segundos entre fotos] [dirección]} */
    public static void main(String[] a) throws Exception {
        Mode m = a.length > 0 ? Mode.valueOf(a[0]) : Mode.STANDARD;
        int every = a.length > 1 ? Integer.parseInt(a[1]) : 8;
        FakeCamera c = new FakeCamera(m, Ptp.PORT, InetAddress.getByName(a.length > 2 ? a[2] : "127.0.0.1"));
        for (int i = 0; i < 40; i++) c.put("DSC0" + (1000 + i) + ".JPG", new byte[]{1});
        System.out.println("Cámara simulada " + m + " en el puerto " + Ptp.PORT);
        for (int i = 0; ; i++) {
            Thread.sleep(every * 1000L);
            if (c.eventSockets.isEmpty()) continue;
            c.shoot("DSC0" + (2000 + i) + ".JPG", picture(3000, 2000, i));
            c.shoot("DSC0" + (2000 + i) + ".ARW", new byte[3_000_000]);
            System.out.println("Foto " + (i + 1));
        }
    }
}
