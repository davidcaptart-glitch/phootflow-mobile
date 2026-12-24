package com.phootflow.pruebacamara.ptp;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/** Lectura de los datos de PTP. Unos datos cortados dan un PtpException, nunca un fallo de la app. */
final class Dataset {
    private final ByteBuffer b;

    Dataset(byte[] data) {
        b = ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN);
    }

    private void need(int n) throws PtpException {
        if (n < 0 || b.remaining() < n) {
            throw new PtpException(PtpException.Kind.PROTOCOL, 0, "datos cortados");
        }
    }

    int u8() throws PtpException {
        need(1);
        return b.get() & 0xFF;
    }

    int u16() throws PtpException {
        need(2);
        return b.getShort() & 0xFFFF;
    }

    int i32() throws PtpException {
        need(4);
        return b.getInt();
    }

    long u32() throws PtpException {
        return i32() & 0xFFFFFFFFL;
    }

    int count(int size) throws PtpException {
        long n = u32();
        if (n * size > b.remaining()) {
            throw new PtpException(PtpException.Kind.PROTOCOL, 0, "lista cortada");
        }
        return (int) n;
    }

    int[] array16() throws PtpException {
        int[] out = new int[count(2)];
        for (int i = 0; i < out.length; i++) out[i] = u16();
        return out;
    }

    int[] array32() throws PtpException {
        int[] out = new int[count(4)];
        for (int i = 0; i < out.length; i++) out[i] = i32();
        return out;
    }

    /** Texto de PTP: número de letras (con el cero final) y UTF-16. */
    String text() throws PtpException {
        int n = u8();
        need(n * 2);
        StringBuilder s = new StringBuilder();
        for (int i = 0; i < n; i++) {
            char c = b.getChar();
            if (c != 0) s.append(c);
        }
        return s.toString();
    }
}
