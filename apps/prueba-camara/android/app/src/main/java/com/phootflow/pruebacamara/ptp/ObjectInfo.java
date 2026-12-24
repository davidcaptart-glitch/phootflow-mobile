package com.phootflow.pruebacamara.ptp;

import java.util.Locale;

public final class ObjectInfo {
    public final int format, width, height;
    public final long size;
    public final String name;

    ObjectInfo(byte[] data) throws PtpException {
        Dataset d = new Dataset(data);
        d.u32();
        format = d.u16();
        d.u16();
        size = d.u32();
        d.u16();
        d.u32();
        d.u32();
        d.u32();
        width = d.i32();
        height = d.i32();
        d.u32();
        d.u32();
        d.u16();
        d.u32();
        d.u32();
        name = d.text();
    }

    /** «JPG», «ARW»… por la extensión: el formato que dicen las cámaras para el RAW no es de fiar. */
    public String kind() {
        int dot = name.lastIndexOf('.');
        String ext = dot < 0 ? "" : name.substring(dot + 1).toUpperCase(Locale.ROOT);
        return ext.matches("[A-Z0-9]{2,4}") ? ext : "archivo";
    }

    public boolean photo() {
        String k = kind();
        return k.equals("JPG") || k.equals("JPEG") || k.equals("HIF") || k.equals("HEIC");
    }

    public boolean raw() {
        String k = kind();
        return k.equals("ARW") || k.equals("NEF") || k.equals("DNG") || k.equals("CR3") || k.equals("RAF");
    }
}
