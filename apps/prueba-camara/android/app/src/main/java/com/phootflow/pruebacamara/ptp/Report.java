package com.phootflow.pruebacamara.ptp;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.function.LongSupplier;

/**
 * El registro que lee David. Sin nombres de wifi, contraseñas, direcciones, número de serie ni nombres de
 * archivo: solo qué ha contestado la cámara y las medidas.
 */
public final class Report {
    private final LongSupplier clock;
    private final long start;
    private final List<String> head = new ArrayList<>(), lines = new ArrayList<>();
    private final List<Long> sizes = new ArrayList<>(), copies = new ArrayList<>(), waits = new ArrayList<>();
    private int events, polls, shots, failed;
    private String verdict = "Sin terminar.";

    public Report(LongSupplier clock) {
        this.clock = clock;
        this.start = clock.getAsLong();
    }

    public synchronized void head(String line) {
        head.add(line);
    }

    public synchronized void add(String line) {
        lines.add(String.format(Locale.ROOT, "%6s  %s", seconds(clock.getAsLong() - start), line));
        if (lines.size() > 1500) lines.remove(200);   // el principio es lo que explica la conexión
    }

    public synchronized void verdict(String v) {
        verdict = v;
    }

    synchronized void shot() {
        shots++;
    }

    synchronized void failed() {
        failed++;
    }

    synchronized void photo(long bytes, long copyMs, long waitMs, boolean byEvent) {
        sizes.add(bytes);
        copies.add(copyMs);
        if (waitMs >= 0) waits.add(waitMs);
        if (byEvent) events++;
        else polls++;
    }

    public synchronized int photos() {
        return sizes.size();
    }

    public synchronized String text() {
        StringBuilder s = new StringBuilder("PRUEBA DE LA CÁMARA POR WIFI · PhootFlow\n");
        for (String h : head) s.append(h).append('\n');
        s.append("\nRESULTADO\n").append(verdict).append('\n');
        if (!sizes.isEmpty()) {
            s.append("Fotos copiadas: ").append(sizes.size());
            if (failed > 0) s.append(" · con fallo: ").append(failed);
            s.append("\nTamaño: ").append(range(sizes, Report::size));
            s.append("\nCopiarla tarda: ").append(range(copies, Report::seconds));
            if (!waits.isEmpty()) {
                s.append("\nDesde «Disparo ahora» hasta tenerla entera: ").append(range(waits, Report::seconds));
            }
            s.append("\nSe ha sabido de ellas: ").append(events).append(" porque avisó la cámara, ")
                    .append(polls).append(" porque la app miró la lista\n");
        }
        if (shots > 0) s.append("Veces que pulsaste «Disparo ahora»: ").append(shots).append('\n');
        s.append("\nPASO A PASO (segundos desde que empezó)\n");
        for (String l : lines) s.append(l).append('\n');
        s.append("\nEste registro no lleva nombres de wifi, contraseñas, números de serie ni nombres de foto.\n");
        return s.toString();
    }

    private interface Show {
        String of(long v);
    }

    private static String range(List<Long> v, Show show) {
        List<Long> o = new ArrayList<>(v);
        o.sort(null);
        String mid = show.of(o.get(o.size() / 2));
        return o.size() == 1 ? mid
                : mid + " lo normal (de " + show.of(o.get(0)) + " a " + show.of(o.get(o.size() - 1)) + ")";
    }

    public static String seconds(long ms) {
        return String.format(Locale.ROOT, "%.1f s", ms / 1000.0).replace('.', ',');
    }

    public static String size(long bytes) {
        return String.format(Locale.ROOT, "%.1f MB", bytes / 1e6).replace('.', ',');
    }
}
