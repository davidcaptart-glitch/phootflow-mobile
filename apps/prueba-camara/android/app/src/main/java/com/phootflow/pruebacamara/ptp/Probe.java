package com.phootflow.pruebacamara.ptp;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.net.InetAddress;
import java.net.Socket;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.TreeMap;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.LongSupplier;

/**
 * La prueba entera, sin pantalla: encontrar la cámara, presentarse, mirar qué hay y esperar fotos nuevas.
 * Solo operaciones estándar. Si la cámara quiere el saludo propio de Sony, lo dice y se para.
 */
public final class Probe implements Runnable {
    public enum End {
        STOPPED, NO_CAMERA, LOCKED, REFUSED, BUSY, SILENT, SONY_ONLY, NO_CARD, LOST, FAILED
    }

    public interface Listener {
        void status(String text);

        void progress(long done, long total);

        /** El archivo se borra al volver de aquí: quien quiera enseñarlo, lo lee ahora. */
        void photo(File file, ObjectInfo info, long bytes, long copyMs, long waitMs);

        void end(End why, String text);
    }

    public static final class Times {
        /** Lo que se espera a que la cámara acepte: puede estar preguntando en su pantalla. */
        public int accept = 30000;
        public int answer = 12000;
        /** Cada cuánto se mira la lista, por si la cámara no avisa. */
        public int poll = 2000;
        public int retry = 3000;
        public int retries = 10;
    }

    private static final int NEW = 1, LOST = 2;

    private final Finder finder;
    private final List<InetAddress> likely, rest;
    private final byte[] guid;
    private final File folder;
    private final Report report;
    private final Listener listener;
    private final LongSupplier clock;
    private final Times times;
    private final boolean wantRaw;

    private final AtomicBoolean stop = new AtomicBoolean();
    private final LinkedBlockingQueue<int[]> queue = new LinkedBlockingQueue<>();
    private final TreeMap<Integer, Integer> vendorEvents = new TreeMap<>();
    private final List<Long> shots = new ArrayList<>();
    private volatile PtpIp client;
    private Set<Integer> seen;
    private InetAddress address;
    private DeviceInfo info;

    public Probe(Finder finder, List<InetAddress> likely, List<InetAddress> rest, byte[] guid, File folder,
                 boolean wantRaw, Report report, Listener listener, LongSupplier clock, Times times) {
        this.finder = finder;
        this.likely = likely;
        this.rest = rest;
        this.guid = guid;
        this.folder = folder;
        this.wantRaw = wantRaw;
        this.report = report;
        this.listener = listener;
        this.clock = clock;
        this.times = times;
    }

    /** «Disparo ahora»: para medir desde el disparo, que la cámara no lo dice con precisión. */
    public void shot() {
        synchronized (shots) {
            shots.add(clock.getAsLong());
        }
        report.shot();
        report.add("Has pulsado «Disparo ahora».");
    }

    /** Termina lo que esté copiando (como mucho 4 s) y se despide de la cámara. */
    public void stop() {
        stop.set(true);
        queue.offer(new int[]{0});
        Thread t = new Thread(() -> {
            try {
                Thread.sleep(4000);
            } catch (InterruptedException ignored) {
                return;
            }
            PtpIp c = client;
            if (c != null) c.abort();
        }, "corte");
        t.setDaemon(true);
        t.start();
    }

    @Override
    public void run() {
        End why;
        String text;
        try {
            why = first();
            text = words(why);
        } catch (PtpException e) {
            why = stop.get() ? End.STOPPED : why(e);
            text = why == End.FAILED ? "La prueba ha fallado: " + e.getMessage() + "." : words(why);
            if (!stop.get()) report.add("Fin: " + e.getMessage() + ".");
        } catch (IOException | RuntimeException e) {
            why = stop.get() ? End.STOPPED : End.FAILED;
            text = why == End.STOPPED ? words(why)
                    : "La prueba ha fallado por un error de la app (" + e.getClass().getSimpleName() + ").";
            if (why == End.FAILED) report.add(text);
        }
        PtpIp c = client;
        client = null;
        if (c != null) c.close();
        noteVendor();
        report.verdict(text);
        listener.end(why, text);
    }

    private End first() throws IOException {
        say("Buscando la cámara…");
        long t = clock.getAsLong();
        Finder.Found f = finder.find(likely, rest, stop);
        if (stop.get()) {
            PtpIp.shut(f.socket);
            return End.STOPPED;
        }
        report.add("Búsqueda: " + Report.seconds(clock.getAsLong() - t) + ". Equipos que contestan: " + f.alive
                + ". Puerta de fotos (15740): " + (f.socket != null ? "abierta" : "cerrada")
                + ". Puerta con clave (22): " + (f.locked ? "abierta" : "no") + ".");
        if (f.socket == null) return f.locked ? End.LOCKED : End.NO_CAMERA;
        address = f.address;
        connect(f.socket);

        int[] stores;
        int[] handles;
        try {
            stores = client.storages();
            report.add("La cámara enseña " + usable(stores) + " tarjeta(s).");
            if (usable(stores) == 0) return info.sony() ? End.SONY_ONLY : End.NO_CARD;
            handles = client.handles();
        } catch (PtpException e) {
            if (stop.get() || !info.sony() || e.kind == PtpException.Kind.PROTOCOL) throw e;
            report.add("Al pedirle la lista de fotos: " + e.getMessage() + ".");
            return End.SONY_ONLY;
        }
        report.add("Hay " + handles.length + " archivos y carpetas en la tarjeta. No se copian: solo los nuevos.");
        seen = new HashSet<>();
        for (int h : handles) seen.add(h);
        return watch();
    }

    private void connect(Socket socket) throws IOException {
        say("Presentándome a la cámara. Si te pregunta algo en su pantalla, decides tú.");
        long t = clock.getAsLong();
        try {
            client = PtpIp.open(socket, () -> finder.dial(address, 4000), guid, "PhootFlow prueba",
                    times.accept, times.answer, new PtpIp.Events() {
                        @Override
                        public void event(int code, int[] params) {
                            noted(code, params);
                        }

                        @Override
                        public void lost() {
                            queue.offer(new int[]{LOST});
                        }
                    });
        } catch (PtpException e) {
            report.add("Al presentarme: " + e.getMessage() + ".");
            throw e;
        }
        report.add("Aceptado en " + Report.seconds(clock.getAsLong() - t) + ".");
        DeviceInfo was = info;
        info = client.deviceInfo();
        if (was == null) {
            report.add("Cámara: " + info.maker + " " + info.model + ", versión " + info.version + ".");
            List<String> own = new ArrayList<>();
            for (int o : info.operations) if (Ptp.isVendor(o)) own.add(Ptp.hex(o));
            report.add("Dice que sabe: lista de fotos " + yes(info.has(Ptp.GET_OBJECT_HANDLES)) + ", copiar "
                    + yes(info.has(Ptp.GET_OBJECT)) + ", avisar de foto nueva "
                    + yes(info.hasEvent(Ptp.EVENT_OBJECT_ADDED)) + ". Órdenes propias de la marca: "
                    + (own.isEmpty() ? "ninguna" : String.join(" ", own)) + ".");
        }
        client.openSession();
        report.add("Sesión abierta.");
    }

    private void noted(int code, int[] params) {
        if (code == Ptp.EVENT_OBJECT_ADDED && params.length > 0) {
            queue.offer(new int[]{NEW, params[0]});
        } else if (Ptp.isVendor(code)) {
            synchronized (vendorEvents) {
                vendorEvents.merge(code, 1, Integer::sum);
            }
        }
    }

    private End watch() throws IOException {
        waiting();
        while (!stop.get()) {
            try {
                int[] what = queue.poll(times.poll, TimeUnit.MILLISECONDS);
                if (stop.get()) break;
                if (what != null && what[0] == LOST) {
                    throw new PtpException(PtpException.Kind.LOST, 0, "la cámara ha cerrado la conexión");
                }
                if (what != null && what[0] == NEW) {
                    if (seen.add(what[1])) take(what[1], true);
                } else {
                    for (int h : client.handles()) {
                        if (stop.get()) break;
                        if (seen.add(h)) take(h, false);
                    }
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                break;
            } catch (PtpException e) {
                if (stop.get()) break;
                if (e.kind == PtpException.Kind.ANSWER && e.code == Ptp.DEVICE_BUSY) continue;
                if (e.kind != PtpException.Kind.LOST && e.kind != PtpException.Kind.SILENT) throw e;
                report.add("Corte: " + e.getMessage() + ".");
                if (!again()) return stop.get() ? End.STOPPED : End.LOST;
            }
        }
        return End.STOPPED;
    }

    private boolean again() {
        for (int i = 1; i <= times.retries && !stop.get(); i++) {
            client.abort();
            say("Se ha cortado. Vuelvo a intentarlo (" + i + " de " + times.retries + "). Sigue disparando: las fotos "
                    + "están en tu tarjeta.");
            try {
                Thread.sleep(times.retry);
                connect(finder.dial(address, 4000));
                queue.clear();
                Set<Integer> now = new HashSet<>();
                for (int h : client.handles()) now.add(h);
                boolean same = seen.isEmpty();
                for (int h : seen) same |= now.contains(h);
                if (!same) {
                    // la cámara ha renumerado: sin esto copiaría la tarjeta entera
                    seen = now;
                    report.add("La cámara ha cambiado los números de sus fotos: empiezo a contar desde aquí.");
                }
                report.add("Conectado otra vez, al intento " + i + ".");
                waiting();
                return true;
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return false;
            } catch (IOException e) {
                report.add("Intento " + i + ": " + PtpIp.explain(e).getMessage() + ".");
            }
        }
        return false;
    }

    private void take(int handle, boolean byEvent) throws IOException {
        long noticed = clock.getAsLong();
        File file = new File(folder, "prueba.tmp");
        try {
            ObjectInfo o = patient(() -> client.info(handle));
            if (o.format == Ptp.FORMAT_FOLDER) return;
            if (!o.photo() && !(wantRaw && o.raw())) {
                report.add("Nuevo " + o.kind() + " de " + Report.size(o.size) + ": no se copia.");
                return;
            }
            int n = report.photos() + 1;
            say("Llega la foto " + n + " (" + o.kind() + ", " + Report.size(o.size) + ")…");
            long begin = clock.getAsLong();
            long bytes = patient(() -> {
                try (FileOutputStream out = new FileOutputStream(file)) {
                    return client.copy(handle, out, listener::progress);
                }
            });
            long end = clock.getAsLong();
            long copyMs = Math.max(1, end - begin);
            long wait = waited(end, o);
            String bad = bad(file, o, bytes);
            if (bad != null) report.failed();
            else report.photo(bytes, copyMs, wait, byEvent);
            report.add("Foto " + n + ": " + o.kind() + ", " + Report.size(bytes) + ", " + o.width + " × " + o.height
                    + ". Copiada en " + Report.seconds(copyMs) + " (" + Report.size(bytes * 1000 / copyMs)
                    + " por segundo). " + (byEvent ? "Avisó la cámara" : "La encontró la app al mirar la lista")
                    + (begin - noticed > 1000 ? " y tuvo que esperar " + Report.seconds(begin - noticed) : "")
                    + (wait >= 0 ? ". Desde «Disparo ahora»: " + Report.seconds(wait) : "")
                    + (bad == null ? ". Entera." : ". FALLO: " + bad + "."));
            if (bad == null) listener.photo(file, o, bytes, copyMs, wait);
            waiting();
        } catch (PtpException e) {
            // tras un corte se vuelve a pedir; si la cámara dice que no, se apunta y se sigue
            if (e.kind != PtpException.Kind.ANSWER) {
                seen.remove(handle);
                throw e;
            }
            report.failed();
            report.add("Una foto nueva no se ha podido copiar: " + e.getMessage() + ".");
            waiting();
        } finally {
            if (file.exists() && !file.delete()) file.deleteOnExit();
        }
    }

    private interface Job<T> {
        T run() throws IOException;
    }

    /** La cámara puede estar aún guardando la foto en la tarjeta: se insiste unos segundos. */
    private <T> T patient(Job<T> job) throws IOException {
        for (int i = 0; ; i++) {
            try {
                return job.run();
            } catch (PtpException e) {
                boolean wait = e.kind == PtpException.Kind.ANSWER
                        && (e.code == Ptp.DEVICE_BUSY || e.code == Ptp.ACCESS_DENIED);
                if (!wait || i >= 20 || stop.get()) throw e;
                try {
                    Thread.sleep(300);
                } catch (InterruptedException x) {
                    Thread.currentThread().interrupt();
                    throw e;
                }
            }
        }
    }

    /** El RAW y el JPG son del mismo disparo: solo la foto normal gasta la marca. */
    private long waited(long end, ObjectInfo o) {
        if (!o.photo()) return -1;
        synchronized (shots) {
            return shots.isEmpty() ? -1 : end - shots.remove(0);
        }
    }

    private static String bad(File f, ObjectInfo o, long bytes) throws IOException {
        if (bytes == 0) return "llega vacía";
        if (o.size != 0xFFFFFFFFL && o.size != 0 && o.size != bytes) {
            return "la cámara anunció " + Report.size(o.size);
        }
        if (o.kind().startsWith("JP")) {
            try (FileInputStream in = new FileInputStream(f)) {
                if (in.read() != 0xFF || in.read() != 0xD8) return "no es un JPG";
            }
        }
        return null;
    }

    private void waiting() {
        say(report.photos() == 0 ? "Conectada. Haz una foto con la cámara." : "Conectada. Esperando la siguiente foto.");
    }

    private void say(String s) {
        listener.status(s);
    }

    private static String yes(boolean b) {
        return b ? "sí" : "no";
    }

    private static int usable(int[] stores) {
        int n = 0;
        for (int s : stores) if ((s & 0xFFFF) != 0) n++;
        return n;
    }

    private void noteVendor() {
        synchronized (vendorEvents) {
            if (vendorEvents.isEmpty()) return;
            StringBuilder s = new StringBuilder("Avisos propios de la marca (no se usan): ");
            vendorEvents.forEach((k, v) -> s.append(Ptp.hex(k)).append(" × ").append(v).append("  "));
            report.add(s.toString().trim());
        }
    }

    private static End why(PtpException e) {
        switch (e.kind) {
            case REFUSED: return End.REFUSED;
            case BUSY: return End.BUSY;
            case SILENT: return End.SILENT;
            case LOST: return End.LOST;
            default: return End.FAILED;
        }
    }

    private String words(End why) {
        switch (why) {
            case STOPPED:
                if (report.photos() > 0) {
                    return "Funciona: han llegado " + report.photos() + " fotos por wifi, sin cables ni otra app.";
                }
                if (client == null) return "Parada antes de conectar.";
                synchronized (vendorEvents) {
                    if (!vendorEvents.isEmpty()) {
                        return "Conecta, pero no ha llegado ninguna foto. La cámara avisa de cosas con mensajes "
                                + "propios de Sony, no con los estándar.";
                    }
                }
                return "Conecta, pero no ha llegado ninguna foto.";
            case NO_CAMERA:
                return "No encuentro la cámara en esta red. Mira que siga conectada y con el menú que dicen los pasos.";
            case LOCKED:
                return "La cámara está, pero pide usuario y contraseña (Autenticac. acceso). La prueba no la salta. "
                        + "Puedes desactivarla tú en la cámara mientras pruebas y volver a activarla después.";
            case REFUSED:
                return "La cámara no acepta este móvil: pide su propio emparejamiento. La prueba se para aquí, sin "
                        + "saltárselo.";
            case BUSY:
                return "La cámara dice que está ocupada con otro equipo. Cierra Creators’ App, apágala y enciéndela, y "
                        + "prueba otra vez.";
            case SILENT:
                return "La cámara está, pero no contesta. Mira si pregunta algo en su pantalla y prueba otra vez.";
            case SONY_ONLY:
                return "La cámara contesta y dice quién es, pero no enseña sus fotos con el protocolo estándar. Lo más "
                        + "probable es que antes quiera el saludo propio de Sony. La prueba se para aquí.";
            case NO_CARD:
                return "La cámara contesta, pero dice que no tiene tarjeta.";
            case LOST:
                return "La conexión se ha cortado y no vuelve."
                        + (report.photos() > 0 ? " Antes llegaron " + report.photos() + " fotos." : "");
            default:
                return "La prueba ha fallado.";
        }
    }
}
