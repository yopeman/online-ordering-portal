"use client";

import { useState } from "react";
import {
  LogOut,
  ShieldCheck,
  ShoppingCart,
  ChartNoAxesCombined,
  UserCircle2,
  Sparkles,
  Loader2,
} from "lucide-react";

import { Dropdown } from "@/components/ui/dropdown";
import { Avatar } from "@/components/ui/avatar";
import { useApp } from "@/components/providers/app-provider";
import { openContentCreatorAction } from "@/app/actions/businesses";

export interface UserMenuData {
  name: string;
  email: string;
  image: string;
  isAdmin: boolean;
}

/**
 * Account menu lives on the client so icons and the logout action can stay
 * interactive; the header only passes serialisable user data.
 */
export function UserMenu({ name, email, image, isAdmin }: UserMenuData) {
  const { t } = useApp();
  const [loading, setLoading] = useState(false);

  const handleOpenContentCreator = async () => {
    setLoading(true);
    try {
      const result = await openContentCreatorAction();
      if (result.ok && result.viewUrl) {
        window.location.href = result.viewUrl;
      } else {
        alert(result.error || "Failed to open Content Creator app.");
        setLoading(false);
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to open Content Creator app.");
      setLoading(false);
    }
  };

  return (
    <Dropdown
      label={t("nav.account")}
      trigger={<Avatar name={name} src={image} size="sm" />}
      items={[
        {
          key: "account",
          label: (
            <span className="flex flex-col">
              <span className="font-medium">{name}</span>
              <span className="text-xs text-muted-foreground">{email}</span>
            </span>
          ),
          icon: UserCircle2,
        },
        {
          key: "businesses",
          label: t("nav.myBusinesses"),
          icon: ChartNoAxesCombined,
          href: "/businesses",
        },
        {
          key: "content-creator",
          label: (
            <span className="flex items-center justify-between w-full">
              <span>{t("nav.contentCreator")}</span>
              {loading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-primary ml-auto" />
              ) : null}
            </span>
          ),
          icon: Sparkles,
          onSelect: handleOpenContentCreator,
        },
        ...(isAdmin
          ? [
              {
                key: "admin",
                label: t("nav.admin"),
                icon: ShieldCheck,
                href: "/admin",
              },
            ]
          : []),
        {
          key: "marketplace",
          label: t("nav.marketplace"),
          icon: ShoppingCart,
          href: "/marketplace",
        },
        {
          key: "logout",
          label: t("nav.logout"),
          icon: LogOut,
          href: "/api/auth/logout",
          onSelect: () => {
            try {
              localStorage.removeItem("yope_session");
              sessionStorage.removeItem("yope_session");
              document.cookie =
                "yope_session=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0";
              document.cookie =
                "yope_session=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0; Secure; SameSite=None; Partitioned";
            } catch {}
            window.location.replace("/api/auth/logout");
          },
        },
      ]}
    />
  );
}
