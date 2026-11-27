"use client";

import { useState } from "react";
import { Megaphone } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useTranslation } from "@/components/providers/app-provider";
import { PublishBusinessSocialModal } from "./publish-business-social-modal";

export interface PublishBusinessSocialButtonProps {
  businessId: string;
  businessName: string;
  slug: string;
  description?: string;
  category?: string;
  location?: string;
  imageUrl?: string;
  variant?: "primary" | "secondary" | "ghost" | "subtle";
  size?: "sm" | "md" | "lg" | "icon";
  className?: string;
  title?: string;
}

export function PublishBusinessSocialButton({
  businessId,
  businessName,
  slug,
  description = "",
  category = "",
  location = "",
  imageUrl,
  variant = "secondary",
  size = "icon",
  className = "",
  title,
}: PublishBusinessSocialButtonProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  const displayTitle = title || t("business.publishSocialTitle");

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
        aria-label={displayTitle}
        title={displayTitle}
      >
        <Megaphone className="h-4 w-4 text-primary" />
      </Button>

      <PublishBusinessSocialModal
        open={open}
        onClose={() => setOpen(false)}
        business={{
          id: businessId,
          name: businessName,
          slug,
          description,
          category,
          location,
          imageUrl,
        }}
      />
    </>
  );
}
