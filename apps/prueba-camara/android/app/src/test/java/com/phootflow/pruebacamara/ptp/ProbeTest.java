package com.phootflow.pruebacamara.ptp;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.function.BooleanSupplier;

import org.junit.After;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

public class ProbeTest {
    @Rule public TemporaryFolder tmp = new TemporaryFolder();
    private FakeCamera cam;
    private Probe probe;
    private Report report;
    private volatile Probe.End end;
    private volatile String endText = "";
    private final List<String> states = new java.util.concurrent.CopyOnWriteArrayList<>();
    private final List<byte[]> photos = Collections.synchronizedList(new ArrayList<>());
    private final List<Long> waits = Collections.synchronizedList(new ArrayList<>());

    @After public void down() throws Exception {
        if (probe != null) probe.stop();
        if (cam != null) cam.close();
    }

    private void start(FakeCamera c, boolean raw) throws Exception {
        cam = c;
        start(c.server.getLocalPort(), 1, raw);
    }

    private void start(int port, int ssh, boolean raw) throws Exception {
        report = new Report(System::currentTimeMillis);
        Probe.Times t = new Probe.Times();
        t.accept = 700;
        t.answer = 700;
        t.poll = 120;
        t.retry = 60;
        t.retries = 4;
        probe = new Probe(new Finder(Socket::new, port, ssh), List.of(InetAddress.getLoopbackAddress()), List.of(),
                new byte[16], tmp.getRoot(), raw, report, new Probe.Listener() {
            @Override public void status(String s) {
                states.add(s);
            }

            @Override public void progress(long done, long total) {}

            @Override public void photo(File f, ObjectInfo i, long bytes, long copyMs, long waitMs) {
                try {
                    photos.add(Files.readAllBytes(f.toPath()));
                    waits.add(waitMs);
                } catch (Exception e) {
                    throw new IllegalStateException(e);
                }
            }

            @Override public void end(Probe.End why, String text) {
                endText = text;
                end = why;
            }
        }, System::currentTimeMillis, t);
        new Thread(probe).start();
    }

    private static void until(BooleanSupplier ok) throws Exception {
        long limit = System.currentTimeMillis() + 8000;
        while (!ok.getAsBoolean()) {
            assertTrue("no ha pasado a tiempo", System.currentTimeMillis() < limit);
            Thread.sleep(10);
        }
    }

    private void ready() throws Exception {
        until(() -> states.stream().anyMatch(s -> s.startsWith("Conectada")));
    }

    private void finish() throws Exception {
        probe.stop();
        until(() -> end != null);
    }

    private static byte[] jpg(int size, int seed) {
        byte[] b = new byte[size];
        new java.util.Random(seed).nextBytes(b);
        b[0] = (byte) 0xFF;
        b[1] = (byte) 0xD8;
        return b;
    }

    @Test public void copiesOnlyNewPhotosAndOnlyReads() throws Exception {
        FakeCamera c = new FakeCamera(FakeCamera.Mode.STANDARD);
        for (int i = 0; i < 30; i++) c.put("DSC1.JPG", jpg(100, i));
        start(c, false);
        ready();
        probe.shot();
        byte[] a = jpg(500_000, 1), b = jpg(70_001, 2);
        c.shoot("DSC2.JPG", a);
        c.shoot("DSC2.ARW", new byte[1000]);
        c.shoot("DSC3.JPG", b);
        until(() -> photos.size() == 2);
        finish();
        assertEquals(Probe.End.STOPPED, end);
        assertTrue(java.util.Arrays.equals(a, photos.get(0)));
        assertTrue(java.util.Arrays.equals(b, photos.get(1)));
        assertTrue(waits.get(0) >= 0);
        assertEquals(-1L, (long) waits.get(1));
        assertTrue(endText, endText.contains("han llegado 2 fotos"));
        assertTrue(Ptp.READ_ONLY.containsAll(c.asked));
        assertTrue("se despide", c.asked.contains(Ptp.CLOSE_SESSION));
        assertEquals("la copia de prueba no se queda", 0, tmp.getRoot().list().length);
        assertTrue(report.text(), report.text().contains("Nuevo ARW"));
    }

    @Test public void reportHasNoPersonalData() throws Exception {
        start(new FakeCamera(FakeCamera.Mode.STANDARD), false);
        ready();
        cam.shoot("DSC_SECRETO.JPG", jpg(5000, 1));
        until(() -> photos.size() == 1);
        finish();
        String t = report.text();
        assertFalse(t, t.contains("SERIE-SECRETA"));
        assertFalse(t, t.contains("SECRETO"));
        assertFalse(t, t.contains("127.0.0.1"));
        assertTrue(t, t.contains("ILCE-6700, versión 2.00"));
    }

    @Test public void findsPhotosWithoutEvents() throws Exception {
        start(new FakeCamera(FakeCamera.Mode.NO_EVENTS), false);
        ready();
        cam.shoot("A.JPG", jpg(5000, 1));
        until(() -> photos.size() == 1);
        finish();
        assertTrue(report.text(), report.text().contains("0 porque avisó la cámara, 1 porque"));
    }

    @Test public void rawOnlyIfAsked() throws Exception {
        start(new FakeCamera(FakeCamera.Mode.STANDARD), true);
        ready();
        cam.shoot("A.ARW", new byte[4000]);
        until(() -> photos.size() == 1);
    }

    @Test public void waitsWhileTheCameraIsSaving() throws Exception {
        start(new FakeCamera(FakeCamera.Mode.NO_EVENTS), false);
        ready();
        int h = cam.put("A.JPG", jpg(5000, 1));
        cam.card.get(h).busy = 2;
        until(() -> photos.size() == 1);
    }

    @Test public void refusedStopsWithoutInsisting() throws Exception {
        start(new FakeCamera(FakeCamera.Mode.REFUSES), false);
        until(() -> end != null);
        assertEquals(Probe.End.REFUSED, end);
        assertTrue(cam.asked.isEmpty());
        assertTrue(endText, endText.contains("sin saltárselo"));
    }

    @Test public void busyAndMute() throws Exception {
        start(new FakeCamera(FakeCamera.Mode.BUSY), false);
        until(() -> end != null);
        assertEquals(Probe.End.BUSY, end);
        cam.close();
        end = null;
        start(new FakeCamera(FakeCamera.Mode.MUTE), false);
        until(() -> end != null);
        assertEquals(Probe.End.SILENT, end);
    }

    @Test public void sonyGreetingIsReportedNeverSent() throws Exception {
        for (FakeCamera.Mode m : new FakeCamera.Mode[]{FakeCamera.Mode.SONY_SILENT, FakeCamera.Mode.SONY_EMPTY}) {
            end = null;
            start(new FakeCamera(m), false);
            until(() -> end != null);
            assertEquals(Probe.End.SONY_ONLY, end);
            assertFalse(cam.asked.contains(Ptp.SONY_CONNECT));
            assertTrue(report.text(), report.text().contains("0x9201"));
            cam.close();
        }
    }

    @Test public void noCard() throws Exception {
        start(new FakeCamera(FakeCamera.Mode.NO_CARD), false);
        until(() -> end != null);
        assertEquals(Probe.End.NO_CARD, end);
    }

    @Test public void nobodyThereAndPasswordOn() throws Exception {
        int free;
        try (ServerSocket s = new ServerSocket(0)) {
            free = s.getLocalPort();
        }
        start(free, 1, false);
        until(() -> end != null);
        assertEquals(Probe.End.NO_CAMERA, end);
        end = null;
        try (ServerSocket ssh = new ServerSocket(0)) {
            Thread t = new Thread(() -> {
                try (Socket s = ssh.accept(); OutputStream o = s.getOutputStream()) {
                    o.write("SSH-2.0-x\r\n".getBytes());
                    o.flush();
                    Thread.sleep(300);
                } catch (Exception ignored) {
                    // fin
                }
            });
            t.start();
            start(free, ssh.getLocalPort(), false);
            until(() -> end != null);
        }
        assertEquals(Probe.End.LOCKED, end);
    }

    @Test public void aCutPhotoIsCopiedAgainWhole() throws Exception {
        start(new FakeCamera(FakeCamera.Mode.STANDARD), false);
        ready();
        cam.cutAfter = 100_000;
        byte[] a = jpg(600_000, 3);
        cam.shoot("A.JPG", a);
        until(() -> photos.size() == 1);
        assertTrue(java.util.Arrays.equals(a, photos.get(0)));
        assertTrue(report.text(), report.text().contains("Conectado otra vez"));
    }

    @Test public void renumberedCardIsNotCopied() throws Exception {
        FakeCamera c = new FakeCamera(FakeCamera.Mode.NO_EVENTS);
        for (int i = 0; i < 20; i++) c.put("A.JPG", jpg(100, i));
        start(c, false);
        ready();
        c.cut();
        c.renumber();
        until(() -> report.text().contains("cambiado los números"));
        c.shoot("B.JPG", jpg(300, 1));
        until(() -> photos.size() == 1);
        Thread.sleep(300);
        assertEquals(1, photos.size());
    }

    @Test public void cameraGoneForGood() throws Exception {
        start(new FakeCamera(FakeCamera.Mode.STANDARD), false);
        ready();
        cam.close();
        until(() -> end != null);
        assertEquals(Probe.End.LOST, end);
    }

    @Test public void shortPhotoIsNotCounted() throws Exception {
        start(new FakeCamera(FakeCamera.Mode.STANDARD), false);
        ready();
        cam.sentShort = 1000;
        cam.shoot("A.JPG", jpg(50_000, 1));
        until(() -> report.text().contains("Corte: han llegado"));
        cam.sentShort = 0;
        until(() -> photos.size() == 1);
        assertEquals(50_000, photos.get(0).length);
    }

    @Test public void answersTheCameraProbeAndCountsVendorEvents() throws Exception {
        start(new FakeCamera(FakeCamera.Mode.STANDARD), false);
        ready();
        cam.probe();
        cam.event(0xC201, 0xFFFFC001);
        until(() -> cam.probeAnswers == 1);
        Thread.sleep(100);
        finish();
        assertTrue(report.text(), report.text().contains("0xC201 × 1"));
        assertTrue(endText, endText.contains("propios de Sony"));
        assertEquals(0, photos.size());
    }

    @Test public void nothingButReadingCanBeAsked() throws Exception {
        cam = new FakeCamera(FakeCamera.Mode.STANDARD);
        try (PtpIp p = PtpIp.open(new Socket(cam.server.getInetAddress(), cam.server.getLocalPort()),
                () -> new Socket(cam.server.getInetAddress(), cam.server.getLocalPort()), new byte[16], "x", 700, 700,
                new PtpIp.Events() {
                    @Override public void event(int code, int[] params) {}

                    @Override public void lost() {}
                })) {
            java.lang.reflect.Method ask = PtpIp.class.getDeclaredMethod("ask", OutputStream.class,
                    PtpIp.Progress.class, int.class, int[].class);
            ask.setAccessible(true);
            for (int op : new int[]{0x100B, 0x100C, 0x100D, 0x100E, 0x100F, 0x1016, 0x9201, 0x9207}) {
                Exception e = assertThrows(Exception.class, () -> ask.invoke(p, null, null, op, new int[0]));
                assertTrue(e.getCause() instanceof IllegalArgumentException);
            }
        }
        assertTrue(Ptp.READ_ONLY.containsAll(cam.asked));
    }

    @Test public void neighbours() throws Exception {
        List<InetAddress> n = Finder.neighbours(InetAddress.getByName("192.168.43.1"));
        assertEquals(253, n.size());
        assertFalse(n.contains(InetAddress.getByName("192.168.43.1")));
    }
}
