package com.phootflow.pruebacamara.ptp;

/** Lo que la cámara cuenta de sí misma. El número de serie se lee y se tira: no debe salir en el registro. */
public final class DeviceInfo {
    public final String maker, model, version;
    public final int[] operations, events;

    DeviceInfo(byte[] data) throws PtpException {
        Dataset d = new Dataset(data);
        d.u16();
        d.u32();
        d.u16();
        d.text();
        d.u16();
        operations = d.array16();
        events = d.array16();
        d.array16();
        d.array16();
        d.array16();
        maker = d.text();
        model = d.text();
        version = d.text();
    }

    public boolean has(int operation) {
        for (int o : operations) if (o == operation) return true;
        return false;
    }

    public boolean hasEvent(int event) {
        for (int e : events) if (e == event) return true;
        return false;
    }

    public boolean sony() {
        return maker.toLowerCase(java.util.Locale.ROOT).contains("sony") || has(Ptp.SONY_CONNECT);
    }
}
