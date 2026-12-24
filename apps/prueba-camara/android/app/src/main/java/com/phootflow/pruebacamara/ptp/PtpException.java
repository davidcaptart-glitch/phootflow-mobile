package com.phootflow.pruebacamara.ptp;

import java.io.IOException;

public class PtpException extends IOException {
    public enum Kind {
        /** La cámara no acepta a este móvil (InitFail). */ REFUSED,
        /** La cámara dice que está ocupada con otro. */ BUSY,
        /** No contesta a tiempo. */ SILENT,
        /** Contesta que no a una petición. */ ANSWER,
        /** Se ha cortado. */ LOST,
        /** Contesta algo que no es el protocolo. */ PROTOCOL
    }

    public final Kind kind;
    public final int code;

    public PtpException(Kind kind, int code, String message) {
        super(message);
        this.kind = kind;
        this.code = code;
    }
}
