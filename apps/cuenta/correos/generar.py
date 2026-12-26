"""Correos de la cuenta PhootFlow (Supabase › Authentication › Emails › Templates). `python generar.py` rehace los .html."""
from pathlib import Path

BASE = """<!doctype html>
<html lang="es"><body style="margin:0;padding:0;background:#f4f4f6;">
<div style="display:none;max-height:0;overflow:hidden;">{avance}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f6;padding:32px 12px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:14px;overflow:hidden;font-family:Inter,Segoe UI,Arial,sans-serif;color:#17171c;">
<tr><td style="background:#05070f;padding:22px 32px;color:#ffffff;font-size:20px;font-weight:700;"><img src="https://phootflow.com/logo.png" height="36" alt="PhootFlow" style="height:36px;width:auto;border:0;vertical-align:middle;"></td></tr>
<tr><td style="padding:32px;">
<h1 style="margin:0 0 14px;font-size:22px;line-height:1.3;">{titulo}</h1>
<p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#44444d;">{texto}</p>
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:#d1006a;border-radius:10px;"><a href="{{{{ .ConfirmationURL }}}}" style="display:inline-block;padding:13px 26px;color:#ffffff;font-size:15px;font-weight:600;text-decoration:none;">{boton}</a></td></tr></table>
<p style="margin:24px 0 0;font-size:13px;line-height:1.6;color:#6a6a74;">El enlace vale una hora y solo se puede usar una vez. Si el botón no funciona, copia esta dirección en el navegador:<br><a href="{{{{ .ConfirmationURL }}}}" style="color:#d1006a;word-break:break-all;">{{{{ .ConfirmationURL }}}}</a></p>
<p style="margin:20px 0 0;padding-top:18px;border-top:1px solid #ececf0;font-size:13px;line-height:1.6;color:#6a6a74;">{aviso}</p>
</td></tr></table>
<p style="font-family:Inter,Segoe UI,Arial,sans-serif;font-size:12px;color:#6a6a74;margin:18px 0 0;">PhootFlow · <a href="https://phootflow.com" style="color:#6a6a74;">phootflow.com</a> · ¿Dudas? hola@phootflow.com</p>
</td></tr></table></body></html>
"""

CORREOS = {
    "confirmar": ("Confirma tu correo", dict(
        titulo="Confirma tu correo", boton="Confirmar mi correo",
        texto="Gracias por crear tu cuenta de PhootFlow. Solo falta confirmar que este correo es tuyo.",
        aviso="¿No has creado ninguna cuenta? No hagas nada: sin confirmar, la cuenta no se activa.")),
    "recuperar": ("Cambia tu contraseña de PhootFlow", dict(
        titulo="Cambia tu contraseña", boton="Elegir otra contraseña",
        texto="Alguien ha pedido cambiar la contraseña de tu cuenta. Si has sido tú, elige una nueva aquí.",
        aviso="¿No has sido tú? No hagas nada: tu contraseña sigue siendo la misma.")),
    "entrar": ("Tu enlace para entrar en PhootFlow", dict(
        titulo="Entra en PhootFlow", boton="Entrar",
        texto="Pulsa el botón para entrar en tu cuenta sin contraseña.",
        aviso="¿No lo has pedido tú? No hagas nada y no compartas este correo con nadie.")),
    "cambiar_correo": ("Confirma el cambio de correo", dict(
        titulo="Confirma el cambio de correo", boton="Confirmar el cambio",
        texto="Has pedido que tu cuenta pase de {{ .Email }} a {{ .NewEmail }}. Confírmalo aquí.",
        aviso="¿No has sido tú? No confirmes nada y escríbenos a hola@phootflow.com.")),
}

if __name__ == "__main__":
    aqui = Path(__file__).parent
    for nombre, (asunto, d) in CORREOS.items():
        (aqui / f"{nombre}.html").write_text(BASE.format(avance=asunto, **d), encoding="utf-8", newline="\n")
        print(nombre, "·", asunto)
