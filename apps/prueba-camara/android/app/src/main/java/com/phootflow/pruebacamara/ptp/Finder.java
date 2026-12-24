package com.phootflow.pruebacamara.ptp;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/** Busca la cámara en la red del móvil: solo pregunta si las dos puertas (15740 y 22) están abiertas. */
public final class Finder {
    /** Crea un enchufe sin conectar, atado a la red que toca. */
    public interface Sockets {
        Socket create() throws IOException;
    }

    public static final class Found {
        /** Conectado al 15740, o null si no contesta. */
        public Socket socket;
        public InetAddress address;
        /** Contesta un SSH y no el 15740: la «Autenticac. acceso» de Sony está activada. */
        public boolean locked;
        /** Equipos que han dado señales de vida. */
        public int alive;
    }

    private final Sockets sockets;
    final int port, sshPort;

    public Finder(Sockets sockets) {
        this(sockets, Ptp.PORT, 22);
    }

    Finder(Sockets sockets, int port, int sshPort) {
        this.sockets = sockets;
        this.port = port;
        this.sshPort = sshPort;
    }

    public Socket dial(InetAddress a, int timeoutMs) throws IOException {
        return dial(a, port, timeoutMs);
    }

    private Socket dial(InetAddress a, int p, int timeoutMs) throws IOException {
        Socket s = sockets.create();
        try {
            s.connect(new InetSocketAddress(a, p), timeoutMs);
            return s;
        } catch (IOException e) {
            PtpIp.shut(s);
            throw e;
        }
    }

    private boolean ssh(InetAddress a, int timeoutMs) {
        try (Socket s = dial(a, sshPort, timeoutMs)) {
            s.setSoTimeout(timeoutMs * 2);
            return PtpIp.banner(s.getInputStream()).startsWith("SSH-");
        } catch (IOException e) {
            return false;
        }
    }

    /** Primero las direcciones más probables, de una en una; si no, todas las demás a la vez. */
    public Found find(List<InetAddress> likely, List<InetAddress> rest, AtomicBoolean stop) {
        Found f = new Found();
        for (InetAddress a : likely) {
            if (stop.get()) return f;
            look(a, 2500, f);
            if (f.socket != null) return f;
        }
        ExecutorService pool = Executors.newFixedThreadPool(48);
        for (InetAddress a : rest) {
            if (likely.contains(a)) continue;
            pool.execute(() -> {
                if (!stop.get() && !done(f)) look(a, 900, f);
            });
        }
        pool.shutdown();
        try {
            pool.awaitTermination(40, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        pool.shutdownNow();
        return f;
    }

    private static boolean done(Found f) {
        synchronized (f) {
            return f.socket != null;
        }
    }

    private void look(InetAddress a, int timeoutMs, Found f) {
        Socket s = null;
        boolean alive = false;
        try {
            s = dial(a, port, timeoutMs);
        } catch (java.net.ConnectException e) {
            // «rechazada» = hay alguien, pero no es esa puerta
            alive = e.getMessage() == null || !e.getMessage().contains("ETIMEDOUT")
                    && !e.getMessage().contains("EHOSTUNREACH");
        } catch (IOException ignored) {
            // nadie en esa dirección
        }
        boolean locked = s == null && ssh(a, timeoutMs);
        synchronized (f) {
            if (s != null && f.socket == null) {
                f.socket = s;
                f.address = a;
                f.locked = false;
                s = null;
            } else if (locked && f.socket == null) {
                f.locked = true;
                f.address = a;
            }
            if (alive || locked || f.address == a) f.alive++;
        }
        PtpIp.shut(s);
    }

    /** Las direcciones vecinas (la red /24 del móvil), sin la suya. */
    public static List<InetAddress> neighbours(InetAddress own) {
        List<InetAddress> out = new ArrayList<>();
        byte[] me = own.getAddress();
        if (me.length != 4) return out;
        for (int i = 1; i < 255; i++) {
            if (i == (me[3] & 0xFF)) continue;
            try {
                out.add(InetAddress.getByAddress(new byte[]{me[0], me[1], me[2], (byte) i}));
            } catch (java.net.UnknownHostException impossible) {
                throw new IllegalStateException(impossible);
            }
        }
        return out;
    }
}
