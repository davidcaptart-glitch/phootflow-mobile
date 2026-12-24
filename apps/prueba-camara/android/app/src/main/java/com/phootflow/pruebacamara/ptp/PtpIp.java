package com.phootflow.pruebacamara.ptp;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.Closeable;
import java.io.DataInputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;

/**
 * PTP por la red (PTP/IP, ISO 15740), escrito a partir del estándar. Dos conexiones: una para pedir y otra por la
 * que la cámara avisa. No hay ninguna función que mande datos a la cámara.
 */
public final class PtpIp implements Closeable {
    /** Abre otra conexión con la misma cámara (y por la misma red). */
    public interface Dialer {
        Socket dial() throws IOException;
    }

    public interface Events {
        void event(int code, int[] params);

        /** La cámara ha cerrado el canal de avisos. */
        void lost();
    }

    public interface Progress {
        void bytes(long done, long total);
    }

    static final int INIT_COMMAND = 1, INIT_COMMAND_ACK = 2, INIT_EVENT = 3, INIT_EVENT_ACK = 4, INIT_FAIL = 5,
            REQUEST = 6, RESPONSE = 7, EVENT = 8, START_DATA = 9, DATA = 10, CANCEL = 11, END_DATA = 12,
            PROBE = 13, PROBE_ACK = 14;

    /** Lo que no es una foto cabe de sobra; más es una respuesta rota. */
    static final int MAX_SMALL = 16 * 1024 * 1024;

    private final Socket command, events;
    private final DataInputStream in;
    private final OutputStream out;
    private int transaction;
    private volatile boolean closed;

    private PtpIp(Socket command, DataInputStream in, Socket events) throws IOException {
        this.command = command;
        this.in = in;
        this.out = command.getOutputStream();
        this.events = events;
    }

    /**
     * @param command conexión ya abierta (la que encontró la cámara: cerrarla y abrir otra la deja «ocupada»)
     * @param waitMs lo que se espera a que la cámara acepte, por si pregunta en su pantalla
     */
    public static PtpIp open(Socket command, Dialer dialer, byte[] guid, String name, int waitMs, int timeoutMs,
                             Events listener) throws IOException {
        Socket ev = null;
        try {
            command.setTcpNoDelay(true);
            command.setSoTimeout(waitMs);
            byte[] who = (name + "\0").getBytes(StandardCharsets.UTF_16LE);
            ByteBuffer hello = body(16 + who.length + 4);
            hello.put(guid, 0, 16).put(who).putInt(0x00010000);
            send(command.getOutputStream(), INIT_COMMAND, hello);
            DataInputStream in = new DataInputStream(new BufferedInputStream(command.getInputStream(), 1 << 16));
            ByteBuffer ack = expect(in, INIT_COMMAND_ACK);
            if (ack.remaining() < 4) throw broken("saludo cortado");
            int connection = ack.getInt();

            ev = dialer.dial();
            ev.setTcpNoDelay(true);
            ev.setSoTimeout(timeoutMs);
            send(ev.getOutputStream(), INIT_EVENT, body(4).putInt(connection));
            DataInputStream evIn = new DataInputStream(ev.getInputStream());
            expect(evIn, INIT_EVENT_ACK);
            ev.setSoTimeout(0);
            command.setSoTimeout(timeoutMs);
            PtpIp p = new PtpIp(command, in, ev);
            Thread t = new Thread(() -> p.listen(evIn, listener), "avisos");
            t.setDaemon(true);
            t.start();
            return p;
        } catch (IOException e) {
            shut(command);
            shut(ev);
            throw explain(e);
        }
    }

    // ---- peticiones -------------------------------------------------------------------------------------------

    public DeviceInfo deviceInfo() throws IOException {
        return new DeviceInfo(small(Ptp.GET_DEVICE_INFO));
    }

    public void openSession() throws IOException {
        transaction = 0;
        try {
            ask(null, null, Ptp.OPEN_SESSION, 1);
        } catch (PtpException e) {
            if (e.code != Ptp.SESSION_ALREADY_OPEN) throw e;
        }
    }

    public int[] storages() throws IOException {
        return new Dataset(small(Ptp.GET_STORAGE_IDS)).array32();
    }

    public int[] handles() throws IOException {
        return new Dataset(small(Ptp.GET_OBJECT_HANDLES, 0xFFFFFFFF, 0, 0)).array32();
    }

    public ObjectInfo info(int handle) throws IOException {
        return new ObjectInfo(small(Ptp.GET_OBJECT_INFO, handle));
    }

    /** Copia una foto. Devuelve los bytes que han llegado; si llegan menos de los anunciados, es un corte. */
    public long copy(int handle, OutputStream to, Progress progress) throws IOException {
        return ask(to, progress, Ptp.GET_OBJECT, handle);
    }

    private byte[] small(int operation, int... params) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        ask(b, null, operation, params);
        return b.toByteArray();
    }

    private synchronized long ask(OutputStream to, Progress progress, int operation, int... params)
            throws IOException {
        if (!Ptp.READ_ONLY.contains(operation)) {
            throw new IllegalArgumentException("Esta app solo lee: " + Ptp.hex(operation));
        }
        int id = operation == Ptp.OPEN_SESSION ? 0 : ++transaction;
        try {
            ByteBuffer req = body(10 + 4 * params.length);
            req.putInt(1).putShort((short) operation).putInt(id);
            for (int p : params) req.putInt(p);
            send(out, REQUEST, req);
            return receive(id, to, progress, operation == Ptp.GET_OBJECT);
        } catch (IOException e) {
            throw explain(e);
        }
    }

    private long receive(int id, OutputStream to, Progress progress, boolean big) throws IOException {
        long total = -1, done = 0;
        byte[] chunk = new byte[1 << 16];
        while (true) {
            int length = Integer.reverseBytes(in.readInt());
            int type = Integer.reverseBytes(in.readInt());
            long left = (length & 0xFFFFFFFFL) - 8;
            if (type == DATA || type == END_DATA) {
                if (left < 4) throw broken("trozo cortado");
                in.readInt();
                left -= 4;
                if (!big && done + left > MAX_SMALL) throw broken("respuesta demasiado grande");
                while (left > 0) {
                    int n = in.read(chunk, 0, (int) Math.min(chunk.length, left));
                    if (n < 0) throw new EOFException();
                    if (to != null) save(to, chunk, n);
                    left -= n;
                    done += n;
                    if (progress != null) progress.bytes(done, total);
                }
                continue;
            }
            ByteBuffer b = rest(in, left);
            if (type == START_DATA) {
                if (b.remaining() < 12) throw broken("anuncio cortado");
                b.getInt();
                total = b.getLong();
                if (total == 0xFFFFFFFFL) total = -1;
            } else if (type == RESPONSE) {
                if (b.remaining() < 6) throw broken("respuesta cortada");
                int code = b.getShort() & 0xFFFF;
                if (b.getInt() != id) continue;   // de una petición anterior
                if (code != Ptp.OK) {
                    throw new PtpException(PtpException.Kind.ANSWER, code, "la cámara contesta " + Ptp.hex(code));
                }
                if (total >= 0 && done != total) {
                    throw new PtpException(PtpException.Kind.LOST, 0, "han llegado " + done + " de " + total);
                }
                return done;
            } else if (type == PROBE) {
                send(out, PROBE_ACK, body(0));
            } else if (type == CANCEL) {
                throw new PtpException(PtpException.Kind.LOST, 0, "la cámara ha cancelado el envío");
            } else if (type == INIT_FAIL) {
                throw refused(b);
            }
        }
    }

    private static void save(OutputStream to, byte[] chunk, int n) throws PtpException {
        try {
            to.write(chunk, 0, n);
        } catch (IOException e) {
            throw new PtpException(PtpException.Kind.PROTOCOL, 0, "no se puede guardar en el móvil: ¿queda sitio?");
        }
    }

    // ---- avisos de la cámara ----------------------------------------------------------------------------------

    private void listen(DataInputStream evIn, Events listener) {
        try {
            while (!closed) {
                int length = Integer.reverseBytes(evIn.readInt());
                int type = Integer.reverseBytes(evIn.readInt());
                ByteBuffer b = rest(evIn, (length & 0xFFFFFFFFL) - 8);
                if (type == PROBE) {
                    send(events.getOutputStream(), PROBE_ACK, body(0));   // «¿sigues ahí?»
                } else if (type == EVENT && b.remaining() >= 6) {
                    int code = b.getShort() & 0xFFFF;
                    b.getInt();
                    int[] params = new int[b.remaining() / 4];
                    for (int i = 0; i < params.length; i++) params[i] = b.getInt();
                    listener.event(code, params);
                }
            }
        } catch (IOException e) {
            if (!closed) listener.lost();
        }
    }

    /** Se despide si puede y cierra. */
    @Override
    public void close() {
        if (closed) return;
        closed = true;
        try {
            command.setSoTimeout(1500);
            ask(null, null, Ptp.CLOSE_SESSION);
        } catch (IOException ignored) {
            // ya no contesta: se cierra igual
        }
        shut(command);
        shut(events);
    }

    /** Corta en el acto, también una foto a medias. */
    public void abort() {
        closed = true;
        shut(command);
        shut(events);
    }

    // ---- paquetes ---------------------------------------------------------------------------------------------

    static ByteBuffer body(int size) {
        return ByteBuffer.allocate(size).order(ByteOrder.LITTLE_ENDIAN);
    }

    static void send(OutputStream out, int type, ByteBuffer body) throws IOException {
        byte[] data = body.array();
        ByteBuffer p = body(8 + data.length);
        p.putInt(8 + data.length).putInt(type).put(data);
        synchronized (out) {
            out.write(p.array());
            out.flush();
        }
    }

    static ByteBuffer rest(DataInputStream in, long size) throws IOException {
        if (size < 0 || size > MAX_SMALL) throw broken("paquete imposible");
        byte[] data = new byte[(int) size];
        in.readFully(data);
        return ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN);
    }

    private static ByteBuffer expect(DataInputStream in, int wanted) throws IOException {
        int length = Integer.reverseBytes(in.readInt());
        int type = Integer.reverseBytes(in.readInt());
        ByteBuffer b = rest(in, (length & 0xFFFFFFFFL) - 8);
        if (type == INIT_FAIL) throw refused(b);
        if (type != wanted) throw broken("contesta otra cosa (" + type + ")");
        return b;
    }

    private static PtpException refused(ByteBuffer b) {
        int reason = b.remaining() >= 4 ? b.getInt() : 0;
        return new PtpException(reason == 2 ? PtpException.Kind.BUSY : PtpException.Kind.REFUSED, reason,
                "la cámara no acepta la conexión (motivo " + reason + ")");
    }

    private static PtpException broken(String what) {
        return new PtpException(PtpException.Kind.PROTOCOL, 0, what);
    }

    static IOException explain(IOException e) {
        if (e instanceof PtpException) return e;
        if (e instanceof SocketTimeoutException) {
            return new PtpException(PtpException.Kind.SILENT, 0, "la cámara no contesta");
        }
        return new PtpException(PtpException.Kind.LOST, 0, "se ha cortado la conexión");
    }

    static void shut(Socket s) {
        if (s == null) return;
        try {
            s.close();
        } catch (IOException ignored) {
            // ya estaba cerrada
        }
    }

    /** Lee hasta el primer fin de línea, para reconocer un servidor SSH por su saludo. */
    static String banner(InputStream in) throws IOException {
        StringBuilder s = new StringBuilder();
        int c;
        while (s.length() < 80 && (c = in.read()) >= 0 && c != '\n') s.append((char) c);
        return s.toString();
    }
}
