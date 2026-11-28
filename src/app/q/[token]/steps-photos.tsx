"use client";

import { useRef, useState } from "react";
import { Camera, ImagePlus, RotateCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fill, t } from "@/lib/i18n";
import type { CustomerRoom } from "@/lib/server/customer-flow";
import { compressImage, uploadWithRetry } from "./upload";

interface Pending {
  clientId: string;
  roomId: string;
  preview: string;
  blob: Blob;
  status: "uploading" | "retrying" | "failed";
  error?: string;
}

export function ExamplePhoto() {
  return (
    <figure className="rounded-lg border border-zinc-200 bg-white p-3">
      <svg viewBox="0 0 320 180" className="w-full rounded" role="img" aria-label={t.customer.examplePhoto}>
        <rect width="320" height="180" fill="#f1ede6" />
        <polygon points="0,180 60,120 260,120 320,180" fill="#d8cfc0" />
        <rect x="60" y="20" width="200" height="100" fill="#ebe5da" />
        <rect x="80" y="80" width="90" height="35" rx="6" fill="#7c8b9a" />
        <rect x="74" y="70" width="18" height="45" rx="5" fill="#6b7a89" />
        <rect x="158" y="70" width="18" height="45" rx="5" fill="#6b7a89" />
        <rect x="190" y="60" width="50" height="55" fill="#a0785a" />
        <rect x="110" y="128" width="70" height="18" rx="3" fill="#8b6b4f" />
        <rect x="200" y="35" width="40" height="25" fill="#cfd8e3" stroke="#999" />
        <circle cx="30" cy="30" r="10" fill="#f7d774" />
      </svg>
      <figcaption className="mt-2 text-xs text-zinc-600">{t.customer.examplePhoto}</figcaption>
      <ul className="mt-2 list-disc pl-5 text-xs text-zinc-600">
        {t.customer.photosTips.map((tip) => (
          <li key={tip}>{tip}</li>
        ))}
      </ul>
    </figure>
  );
}

export function PhotosStep({
  token,
  rooms,
  onChanged,
}: {
  token: string;
  rooms: CustomerRoom[];
  onChanged: () => Promise<void>;
}) {
  const [pending, setPending] = useState<Pending[]>([]);
  const [error, setError] = useState<string | null>(null);

  const patch = (clientId: string, p: Partial<Pending>) =>
    setPending((list) => list.map((x) => (x.clientId === clientId ? { ...x, ...p } : x)));

  async function upload(item: Pending) {
    patch(item.clientId, { status: "uploading", error: undefined });
    const outcome = await uploadWithRetry(
      `/api/q/${token}/photos`,
      () => {
        const fd = new FormData();
        fd.set("roomId", item.roomId);
        fd.set("clientId", item.clientId);
        fd.set("file", item.blob, "photo.jpg");
        return fd;
      },
      () => patch(item.clientId, { status: "retrying" }),
    );
    if (outcome.ok) {
      setPending((list) => list.filter((x) => x.clientId !== item.clientId));
      URL.revokeObjectURL(item.preview);
      await onChanged();
    } else {
      patch(item.clientId, { status: "failed", error: outcome.error });
      if (outcome.error === "invalid_image") setError(t.customer.invalidImage);
      if (outcome.error === "too_many_photos") setError(t.customer.tooManyPhotos);
    }
  }

  async function addFiles(roomId: string, files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    const items: Pending[] = [];
    for (const file of Array.from(files)) {
      const blob = await compressImage(file);
      items.push({
        clientId: crypto.randomUUID(),
        roomId,
        blob,
        preview: URL.createObjectURL(blob),
        status: "uploading",
      });
    }
    setPending((list) => [...list, ...items]);
    // Sequential uploads behave better on weak mobile connections than parallel ones.
    for (const it of items) await upload(it);
  }

  async function removePhoto(photoId: string) {
    await fetch(`/api/q/${token}/photos?photoId=${photoId}`, { method: "DELETE" });
    await onChanged();
  }

  return (
    <div className="flex flex-col gap-4">
      <ExamplePhoto />
      {error && <p className="text-sm text-red-600">{error}</p>}
      {rooms.map((room) => (
        <RoomPhotos
          key={room.id}
          room={room}
          pending={pending.filter((p) => p.roomId === room.id)}
          onFiles={(f) => addFiles(room.id, f)}
          onRetry={(p) => upload(p)}
          onRemove={removePhoto}
        />
      ))}
    </div>
  );
}

function RoomPhotos({
  room,
  pending,
  onFiles,
  onRetry,
  onRemove,
}: {
  room: CustomerRoom;
  pending: Pending[];
  onFiles: (f: FileList | null) => void;
  onRetry: (p: Pending) => void;
  onRemove: (id: string) => void;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const count = room.photos.length;
  return (
    <section
      className="rounded-lg border border-zinc-200 bg-white p-4"
      data-testid={`room-photos-${room.name}`}
    >
      <div className="flex items-baseline justify-between">
        <h3 className="font-semibold">{room.name}</h3>
        <span className="text-xs text-zinc-500">
          {count ? fill(t.customer.photoCount, { n: count }) : t.customer.noPhotosYet}
        </span>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {room.photos.map((p) => (
          <div key={p.id} className="relative aspect-square overflow-hidden rounded bg-zinc-100">
            {/* eslint-disable-next-line @next/next/no-img-element -- private signed URL */}
            <img src={p.url} alt="" className="h-full w-full object-cover" />
            <button
              type="button"
              onClick={() => onRemove(p.id)}
              className="absolute right-1 top-1 rounded-full bg-black/60 p-1.5 text-white"
              aria-label={t.customer.deletePhoto}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
        {pending.map((p) => (
          <div key={p.clientId} className="relative aspect-square overflow-hidden rounded bg-zinc-100">
            {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
            <img src={p.preview} alt="" className="h-full w-full object-cover opacity-60" />
            <div className="absolute inset-0 flex items-center justify-center p-1 text-center text-[11px] font-medium">
              {p.status === "failed" ? (
                <button
                  type="button"
                  onClick={() => onRetry(p)}
                  className="flex flex-col items-center gap-1 text-red-700"
                >
                  <RotateCw className="h-4 w-4" />
                  {t.customer.uploadFailed}
                </button>
              ) : (
                <span>{p.status === "retrying" ? t.customer.retrying : t.customer.uploading}</span>
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button type="button" variant="default" onClick={() => camera.current?.click()}>
          <Camera className="h-4 w-4" /> {t.customer.takePhoto}
        </Button>
        <Button type="button" variant="outline" onClick={() => gallery.current?.click()}>
          <ImagePlus className="h-4 w-4" /> {t.customer.chooseFromGallery}
        </Button>
      </div>
      <input
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        data-testid={`camera-${room.name}`}
        onChange={(e) => {
          onFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={gallery}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        data-testid={`gallery-${room.name}`}
        onChange={(e) => {
          onFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </section>
  );
}
