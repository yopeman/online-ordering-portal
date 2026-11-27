"use client";

import { useState } from "react";
import Image from "next/image";
import { Loader2, Share2, Megaphone, Store } from "lucide-react";

import { publishStoreToSocialMediaAction } from "@/app/actions/businesses";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { useTranslation } from "@/components/providers/app-provider";

export interface PublishBusinessSocialModalProps {
  open: boolean;
  onClose: () => void;
  business: {
    id: string;
    name: string;
    slug: string;
    description?: string;
    category?: string;
    location?: string;
    imageUrl?: string;
  };
}

export function PublishBusinessSocialModal({
  open,
  onClose,
  business,
}: PublishBusinessSocialModalProps) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  if (!open) return null;

  async function handlePublish() {
    setBusy(true);
    setError(null);
    setStatusMessage(t("business.publishSocialPublishing"));

    try {
      const result = await publishStoreToSocialMediaAction(business.id);
      if (result.ok && result.viewUrl) {
        setStatusMessage(t("business.publishSocialRedirecting"));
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
          <span>{t("business.publishSocialTitle")}</span>
        </div>
      }
      description={t("business.publishSocialDescription")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t("business.publishSocialSkip")}
          </Button>
          <Button onClick={handlePublish} disabled={busy} className="gap-2">
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Share2 className="h-4 w-4" />
            )}
            {statusMessage ?? t("business.publishSocialButton")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {/* Store preview card */}
        <div className="flex gap-4 rounded-xl border border-border bg-surface-muted/60 p-3 sm:p-4">
          <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-lg border border-border bg-surface">
            {business.imageUrl ? (
              <Image
                src={business.imageUrl}
                alt={business.name}
                fill
                sizes="80px"
                unoptimized={
                  business.imageUrl.startsWith("http://") ||
                  business.imageUrl.startsWith("https://") ||
                  business.imageUrl.startsWith("data:") ||
                  business.imageUrl.startsWith("/uploads/")
                }
                className="object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-muted-foreground/40">
                <Store className="h-7 w-7 stroke-[1.5]" />
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="truncate font-semibold text-foreground text-base">
                {business.name}
              </h3>
              {business.category ? (
                <Badge tone="neutral">{business.category}</Badge>
              ) : null}
            </div>

            {business.location ? (
              <p className="truncate text-xs text-muted-foreground">
                {business.location}
              </p>
            ) : null}

            {business.description ? (
              <p className="line-clamp-2 text-xs text-muted-foreground pt-0.5">
                {business.description}
              </p>
            ) : null}

            <p className="truncate text-xs text-muted-foreground/80 pt-0.5">
              <span className="font-medium text-foreground/70">Browse store: </span>
              <span className="text-primary font-mono">/store/{business.slug}</span>
            </p>
          </div>
        </div>

        {/* Informational note */}
        {/* <div className="rounded-lg border border-primary-border/40 bg-primary-soft/40 p-3 text-xs text-foreground/80 leading-relaxed">
          {t("business.publishSocialHint")}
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
