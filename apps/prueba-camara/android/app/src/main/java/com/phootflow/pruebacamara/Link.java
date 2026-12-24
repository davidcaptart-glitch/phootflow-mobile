package com.phootflow.pruebacamara;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.RouteInfo;
import android.net.wifi.WifiNetworkSpecifier;
import android.os.Build;
import android.os.PatternMatcher;

import com.phootflow.pruebacamara.ptp.Finder;

import java.io.IOException;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.Socket;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Por dónde se habla con la cámara. Con la wifi de la cámara, solo los enchufes de la prueba van por ella y el resto
 * del móvil sigue con sus datos; con la wifi que comparte el móvil, la cámara es una vecina más.
 */
final class Link {
    interface Ready {
        void ready(Link link);

        void failed(String why);

        void lost();
    }

    final List<InetAddress> likely = new ArrayList<>(), rest = new ArrayList<>();
    Finder.Sockets sockets;

    private Link() {}

    // ---- la wifi de la cámara ----------------------------------------------------------------------------------

    /** Con clave, Android enseña las wifis «DIRECT-…» que ve y David elige; sin ella, la que ya tenga puesta. */
    static ConnectivityManager.NetworkCallback camera(Context c, String password, String manual, Ready ready) {
        ConnectivityManager cm = c.getSystemService(ConnectivityManager.class);
        NetworkRequest.Builder b = new NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
                .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        if (password != null) {
            b.setNetworkSpecifier(new WifiNetworkSpecifier.Builder()
                    .setSsidPattern(new PatternMatcher("DIRECT-", PatternMatcher.PATTERN_PREFIX))
                    .setWpa2Passphrase(password).build());
        }
        ConnectivityManager.NetworkCallback cb = new ConnectivityManager.NetworkCallback() {
            private boolean told;

            @Override
            public void onLinkPropertiesChanged(Network n, LinkProperties p) {
                if (told) return;
                Link l = new Link();
                l.sockets = () -> n.getSocketFactory().createSocket();
                try {
                    if (!manual.isEmpty()) l.likely.add(InetAddress.getByName(manual));
                } catch (IOException e) {
                    told = true;
                    ready.failed("Esa dirección no vale.");
                    return;
                }
                for (RouteInfo r : p.getRoutes()) add(l.likely, r.getGateway());
                if (Build.VERSION.SDK_INT >= 30) add(l.likely, p.getDhcpServerAddress());
                boolean own = false;
                for (LinkAddress a : p.getLinkAddresses()) {
                    if (a.getAddress() instanceof Inet4Address) {
                        own = true;
                        l.rest.addAll(Finder.neighbours(a.getAddress()));
                    }
                }
                if (!own) return;   // todavía sin dirección
                told = true;
                ready.ready(l);
            }

            @Override
            public void onUnavailable() {
                ready.failed(password == null ? "El móvil no está unido a ninguna wifi."
                        : "No me he unido a la wifi de la cámara. Mira la contraseña y que la cámara siga encendida.");
            }

            @Override
            public void onLost(Network n) {
                ready.lost();
            }
        };
        cm.requestNetwork(b.build(), cb, password == null ? 8000 : 90000);
        return cb;
    }

    private static void add(List<InetAddress> to, InetAddress a) {
        if (a instanceof Inet4Address && !a.isAnyLocalAddress() && !to.contains(a)) to.add(a);
    }

    // ---- la wifi que comparte el móvil -------------------------------------------------------------------------

    /** null si el móvil no está compartiendo su wifi. */
    static Link hotspot(Context c) {
        ConnectivityManager cm = c.getSystemService(ConnectivityManager.class);
        Set<String> outside = new HashSet<>();   // las redes por las que el móvil sale: datos, wifi, VPN
        for (Network n : cm.getAllNetworks()) {
            LinkProperties p = cm.getLinkProperties(n);
            if (p != null && p.getInterfaceName() != null) outside.add(p.getInterfaceName());
        }
        try {
            for (NetworkInterface i : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!i.isUp() || i.isLoopback() || i.isPointToPoint() || outside.contains(i.getName())) continue;
                String name = i.getName();
                if (!name.contains("wlan") && !name.startsWith("ap") && !name.startsWith("softap")) continue;
                for (InetAddress a : Collections.list(i.getInetAddresses())) {
                    if (!(a instanceof Inet4Address) || !a.isSiteLocalAddress()) continue;
                    Link l = new Link();
                    l.rest.addAll(Finder.neighbours(a));
                    l.sockets = () -> {
                        Socket s = new Socket();
                        s.bind(new InetSocketAddress(a, 0));
                        return s;
                    };
                    return l;
                }
            }
        } catch (IOException ignored) {
            // no se pueden mirar las redes: como si no hubiera
        }
        return null;
    }

    // ---- lo que le pasa al resto del móvil ----------------------------------------------------------------------

    /** Si el móvil conserva internet mientras habla con la cámara. No envía nada para saberlo. */
    static String internet(Context c) {
        ConnectivityManager cm = c.getSystemService(ConnectivityManager.class);
        Network n = cm.getActiveNetwork();
        NetworkCapabilities k = n == null ? null : cm.getNetworkCapabilities(n);
        if (k == null || !k.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)) {
            return "El móvil no tiene internet ahora mismo.";
        }
        String by = k.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) ? "por los datos móviles"
                : k.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ? "por otra wifi" : "";
        return ("El móvil conserva internet " + by).trim() + ".";
    }

    static boolean vpn(Context c) {
        ConnectivityManager cm = c.getSystemService(ConnectivityManager.class);
        for (Network n : cm.getAllNetworks()) {
            NetworkCapabilities k = cm.getNetworkCapabilities(n);
            if (k != null && k.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) return true;
        }
        return false;
    }
}
