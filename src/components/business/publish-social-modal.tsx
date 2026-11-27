"use client";

import { useState } from "react";
import Image from "next/image";
import { ImageOff, Loader2, Share2, Megaphone } from "lucide-react";

import { publishProductToSocialMediaAction } from "@/app/actions/catalog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { useTranslation } from "@/components/providers/app-provider";

export interface PublishSocialProductInfo {
  id: string;
  name: string;
  slug?: string;
  category?: string;
  description?: string;
  price: number;
  currency: string;
  image?: string;
  details?: Record<string, unknown>;
}

export function PublishProductSocialModal({
  open,
  onClose,
  product,
  businessName,
}: {
  open: boolean;
  onClose: () => void;
  product: PublishSocialProductInfo;
  businessName?: string;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  if (!open) return null;

  async function handlePublish() {
    setBusy(true);
    setError(null);
    setStatusMessage(t("catalog.publishSocialPublishing"));

    try {
      const result = await publishProductToSocialMediaAction(product.id);
      if (result.ok && result.viewUrl) {
        setStatusMessage(t("catalog.publishSocialRedirecting"));
        window.location.href = result.viewUrl;
      } else {
        setError(result.error ?? t("errors.generic"));
        setBusy(false);
        setStatusMessage(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("errors.generic"));
      setBusy(false);
      setStatusMessage(null);
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      size="md"
      title={
        <div className="flex items-center gap-2">
          <Megaphone className="h-5 w-5 text-primary" />
          <span>{t("catalog.publishSocialTitle")}</span>
        </div>
      }
      description={t("catalog.publishSocialDescription")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t("catalog.publishSocialSkip")}
          </Button>
          <Button onClick={handlePublish} disabled={busy} className="gap-2">
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Share2 className="h-4 w-4" />
            )}
            {statusMessage ?? t("catalog.publishSocialButton")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {/* Product preview card */}
        <div className="flex gap-4 rounded-xl border border-border bg-surface-muted/60 p-3 sm:p-4">
          <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-lg border border-border bg-surface">
            {product.image ? (
              <Image
                src={product.image}
                alt={product.name}
                fill
                sizes="80px"
                unoptimized={
                  product.image.startsWith("http://") ||
                  product.image.startsWith("https://") ||
                  product.image.startsWith("data:") ||
                  product.image.startsWith("/uploads/")
                }
                className="object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-muted-foreground/40">
                <ImageOff className="h-6 w-6 stroke-[1.5]" />
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="truncate font-semibold text-foreground text-base">
                {product.name}
              </h3>
              {product.category ? (
                <Badge tone="neutral">{product.category}</Badge>
              ) : null}
            </div>

            <p className="text-sm font-bold text-primary">
              {product.price} {product.currency}
            </p>

            {businessName ? (
              <p className="truncate text-xs text-muted-foreground">
                {businessName}
              </p>
            ) : null}

            {product.description ? (
              <p className="line-clamp-2 text-xs text-muted-foreground pt-0.5">
                {product.description}
              </p>
            ) : null}

            {product.slug ? (
              <p className="truncate text-xs text-muted-foreground/80 pt-0.5">
                <span className="font-medium text-foreground/70">Link: </span>
                <span className="text-primary font-mono">/products/{product.slug}</span>
              </p>
            ) : null}
          </div>
        </div>

        {/* Informational note */}
        {/* <div className="rounded-lg border border-primary-border/40 bg-primary-soft/40 p-3 text-xs text-foreground/80 leading-relaxed">
          {t("catalog.publishSocialHint")}
        </div> */}

        {/* Error message */}
        {error ? (
          <p
            role="alert"
            className="rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger"
          >
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
