package com.phootflow.pruebacamara.ptp;

import java.util.Set;

/** Códigos del estándar PTP (ISO 15740) que usa la prueba. Solo los de mirar y copiar. */
public final class Ptp {
    private Ptp() {}

    public static final int PORT = 15740;

    public static final int GET_DEVICE_INFO = 0x1001;
    public static final int OPEN_SESSION = 0x1002;
    public static final int CLOSE_SESSION = 0x1003;
    public static final int GET_STORAGE_IDS = 0x1004;
    public static final int GET_OBJECT_HANDLES = 0x1007;
    public static final int GET_OBJECT_INFO = 0x1008;
    public static final int GET_OBJECT = 0x1009;

    /**
     * Lo único que esta app puede pedir a la cámara. Borrar, disparar, guardar en la tarjeta y cambiar
     * ajustes no están, y {@link PtpIp} se niega a mandar nada que no esté aquí.
     */
    public static final Set<Integer> READ_ONLY = Set.of(GET_DEVICE_INFO, OPEN_SESSION, CLOSE_SESSION,
            GET_STORAGE_IDS, GET_OBJECT_HANDLES, GET_OBJECT_INFO, GET_OBJECT);

    public static final int OK = 0x2001;
    public static final int SESSION_NOT_OPEN = 0x2003;
    public static final int NOT_SUPPORTED = 0x2005;
    public static final int ACCESS_DENIED = 0x200F;
    public static final int DEVICE_BUSY = 0x2019;
    public static final int SESSION_ALREADY_OPEN = 0x201E;

    public static final int EVENT_OBJECT_ADDED = 0x4002;

    /** Saludo propio de Sony. Aquí solo se reconoce en la lista de la cámara; nunca se manda. */
    public static final int SONY_CONNECT = 0x9201;

    public static final int FORMAT_FOLDER = 0x3001;

    public static boolean isVendor(int code) {
        return (code & 0x8000) != 0;
    }

    public static String hex(int code) {
        return String.format("0x%04X", code);
    }
}
