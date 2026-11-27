"use client";

import { useState } from "react";
import { Share2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ShareModal } from "@/components/ui/share-modal";

export interface ShareProductButtonProps {
  businessId?: string;
  productId?: string;
  productName: string;
  businessName?: string;
  description?: string;
  priceFormatted?: string;
  imageUrl?: string;
  url?: string;
  label?: string;
  title?: string;
  copiedLabel?: string;
  variant?: "primary" | "secondary" | "ghost" | "subtle";
  size?: "sm" | "md" | "lg" | "icon";
  className?: string;
  isOwner?: boolean;
}

export function ShareProductButton({
  businessId,
  productId,
  productName,
  businessName,
  description = "",
  priceFormatted,
  imageUrl,
  url,
  label,
  title,
  variant = "secondary",
  size = "md",
  className = "",
  isOwner = false,
}: ShareProductButtonProps) {
  const [open, setOpen] = useState(false);

  const displayLabel = label ?? (size === "icon" ? undefined : "Share");
  const accessibilityLabel = displayLabel || title || "Share";

  return (
    <>
      <Button
        type="button"
        variant={variant}
        size={size}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
        className={`gap-1.5 transition-all ${className}`}
        aria-label={accessibilityLabel}
        title={title || displayLabel}
      >
        <Share2 className="h-4 w-4 text-primary" />
        {displayLabel ? <span>{displayLabel}</span> : null}
      </Button>

      <ShareModal
        open={open}
        onClose={() => setOpen(false)}
        businessId={businessId}
        productId={productId}
        type="product"
        title={productName}
        subtitle={businessName}
        description={description}
        priceFormatted={priceFormatted}
        imageUrl={imageUrl}
        url={url}
        isOwner={isOwner}
      />
    </>
  );
}
