// La cámara de atrás desde la página o la app: el visor para medir, la foto a su calidad y hacia dónde mira el móvil.
import { cleanJpeg, jpegSize } from "./jpeg";
import type { Bytes } from "./pack";
import { facing, type Facing } from "./ring";

interface Most { max: number; }
interface StillCapture { takePhoto(o?: object): Promise<Blob>; getPhotoCapabilities(): Promise<{ imageWidth?: Most; imageHeight?: Most }>; }
declare const ImageCapture: { new (t: MediaStreamTrack): StillCapture } | undefined;

export type NoCamera = "blocked" | "none" | "insecure";
/** Lo que se pierde en este móvil, para decirlo. */
export interface Limits { frames: boolean; motion: boolean; }

export const LOST = {
  frames: "Este navegador no deja hacer fotos de verdad: se sacan del vídeo y tienen menos detalle.",
  motion: "Este móvil no dice hacia dónde mira: el anillo cuenta fotos, no lados. Fíjate tú en dar la vuelta entera.",
  camera: {
    blocked: "No hay permiso para usar la cámara. Puedes darlo en los ajustes del navegador o de la app.",
    none: "No se ha podido abrir la cámara de este móvil.",
    insecure: "Esta página no se ha abierto de forma segura (https) y el navegador no deja usar la cámara.",
  } as Record<NoCamera, string>,
};

export class Camera {
  readonly video = document.createElement("video");
  at: Facing | null = null;
  limits: Limits = { frames: false, motion: true };
  private stream: MediaStream | null = null;
  private still: StillCapture | null = null;
  /** Sin pedir tamaño, Android puede dar la foto más pequeña que sabe hacer (240 × 320). */
  private size: object | undefined;
  private lock: { release(): Promise<void> } | null = null;
  private heard = false;
  private off = false;

  /** Hay que llamarla desde un toque: el iPhone solo pregunta por los sensores así. */
  async open(): Promise<NoCamera | null> {
    if (!navigator.mediaDevices?.getUserMedia) return window.isSecureContext ? "none" : "insecure";
    const D = window.DeviceOrientationEvent as (typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> }) | undefined;
    try { await D?.requestPermission?.(); } catch { /* sin sensores también se puede */ }
    window.addEventListener("deviceorientation", this.turned);
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 } } });
    } catch (e) {
      this.close();
      return (e as DOMException).name === "NotAllowedError" ? "blocked" : "none";
    }
    if (this.off) { this.close(); return "none"; }           // se ha cerrado la pantalla mientras preguntaba
    const track = this.stream.getVideoTracks()[0];
    try { this.still = typeof ImageCapture === "undefined" ? null : new ImageCapture(track); } catch { this.still = null; }
    try {
      const c = await this.still?.getPhotoCapabilities();
      if (c?.imageWidth?.max && c.imageHeight?.max) this.size = { imageWidth: c.imageWidth.max, imageHeight: c.imageHeight.max };
    } catch { /* se mira el tamaño de la foto que salga */ }
    if (this.off) { this.close(); return "none"; }
    this.limits.frames = !this.still;
    this.video.playsInline = this.video.muted = true;
    this.video.srcObject = this.stream;
    await this.video.play().catch(() => undefined);
    try { this.lock = await (navigator as unknown as { wakeLock: { request(k: string): Promise<{ release(): Promise<void> }> } }).wakeLock.request("screen"); } catch { this.lock = null; }
    setTimeout(() => { if (!this.heard) this.limits.motion = false; }, 1500);
    return null;
  }

  private turned = (e: DeviceOrientationEvent) => {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    this.heard = this.limits.motion = true;
    this.at = facing(e.alpha, e.beta, e.gamma);
  };

  get model(): string { return this.stream?.getVideoTracks()[0]?.label ?? ""; }
  get alive(): boolean { return this.stream?.getVideoTracks()[0]?.readyState === "live"; }

  async photo(): Promise<Bytes> {
    let blob: Blob | null = null;
    if (this.still) {
      try {
        blob = await this.still.takePhoto(this.size);
        if (blob.type !== "image/jpeg") blob = await reencode(blob);
        const video = Math.max(this.video.videoWidth, this.video.videoHeight);
        if (Math.max(...jpegSize(new Uint8Array(await blob.arrayBuffer()))) < video) blob = null;      // peor que el visor: mejor el visor
      } catch { blob = null; }
      if (!blob) { this.still = null; this.limits.frames = true; }
    }
    if (!blob) {
      const c = document.createElement("canvas");
      c.width = this.video.videoWidth; c.height = this.video.videoHeight;
      if (!c.width) throw new Error("La cámara aún no da imagen.");
      c.getContext("2d")!.drawImage(this.video, 0, 0);
      blob = await toJpeg(c);
    }
    return cleanJpeg(new Uint8Array(await blob.arrayBuffer())) as Bytes;
  }

  close(): void {
    this.off = true;
    window.removeEventListener("deviceorientation", this.turned);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
    void this.lock?.release().catch(() => undefined);
    this.lock = null;
  }
}

const toJpeg = (c: HTMLCanvasElement) => new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("No se ha podido guardar la foto."))), "image/jpeg", 0.95));

async function reencode(b: Blob): Promise<Blob> {
  const im = await createImageBitmap(b), c = document.createElement("canvas");
  c.width = im.width; c.height = im.height;
  c.getContext("2d")!.drawImage(im, 0, 0);
  im.close();
  return toJpeg(c);
}

/** Una foto elegida del móvil, sin su ubicación. Un HEIC se convierte si el móvil sabe abrirlo. */
export async function fromFile(f: Blob): Promise<Bytes> {
  const b = new Uint8Array(await f.arrayBuffer());
  if (b[0] === 0xff && b[1] === 0xd8) return cleanJpeg(b) as Bytes;
  return cleanJpeg(new Uint8Array(await (await reencode(f)).arrayBuffer())) as Bytes;
}
