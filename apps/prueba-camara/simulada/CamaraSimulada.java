package com.phootflow.pruebacamara.ptp;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.InetAddress;

/** Una cámara de mentira en el PC, para probar la app en el emulador: cada N segundos «dispara» una foto inventada. */
public final class CamaraSimulada {
    private CamaraSimulada() {}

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

    /** {@code CamaraSimulada [MODO] [segundos entre fotos] [dirección]} */
    public static void main(String[] a) throws Exception {
        FakeCamera.Mode m = a.length > 0 ? FakeCamera.Mode.valueOf(a[0]) : FakeCamera.Mode.STANDARD;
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
