"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { logActivity } from "@/lib/activity";
import { requireUser } from "@/lib/auth/guards";
import { connectDB } from "@/lib/db";
import { Activity, Attachment, Business, Catalog, Order, readContacts, readDetails } from "@/lib/models";
import type { BusinessContact, BusinessDetails, OrderFormField } from "@/lib/models";
import { countBusinesses, listAttachments } from "@/lib/queries";
import { uniqueSlug } from "@/lib/slug";
import { getTranslator } from "@/lib/i18n-server";
import { withRemark } from "@/lib/remark";

export interface ActionState {
  ok: boolean;
  error?: string;
  message?: string;
  product?: {
    id: string;
    name: string;
    slug: string;
    category?: string;
    description?: string;
    price: number;
    currency: string;
    image?: string;
    details?: Record<string, unknown>;
  };
}

function str(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value.trim() : "";
}

function parseJson(value: string): unknown {
  if (!value) return [];
  try {
    return JSON.parse(value);
  } catch {
    return [];
  }
}

/** `[{ key, value }]` rows from the Details table. */
function parseDetails(value: string): BusinessDetails {
  const rows = parseJson(value);
  if (!Array.isArray(rows)) return {};

  const details: BusinessDetails = {};
  for (const row of rows) {
    const raw = row as Record<string, unknown>;
    const key = typeof raw.key === "string" ? raw.key.trim() : "";
    const value = typeof raw.value === "string" ? raw.value.trim() : "";
    if (key) details[key] = value;
  }
  return details;
}

/** `[{ type, target }]` rows from the Contact Channels table. */
function parseContacts(value: string): BusinessContact[] {
  const rows = parseJson(value);
  return readContacts(rows).slice(0, 20);
}

export interface UploadedRow {
  url: string;
  name?: string;
  size?: number;
  type?: string;
  order?: number;
}

export interface BusinessFile {
  url: string;
  name: string;
  type: "image" | "file";
  order: number;
}

/** Files uploaded through the drop zone. */
function parseFiles(value: string): BusinessFile[] {
  const rows = parseJson(value);
  if (!Array.isArray(rows)) return [];

  return rows
    .map((row) => row as UploadedRow)
    .filter(
      (row) =>
        typeof row.url === "string" &&
        (row.url.startsWith("data:") ||
          row.url.startsWith("/uploads/") ||
          row.url.startsWith("http://") ||
          row.url.startsWith("https://")),
    )
    .map((row, index) => ({
      url: row.url,
      name:
        row.name && row.name.trim()
          ? row.name.trim()
          : row.url.startsWith("data:")
            ? "Attachment"
            : row.url.split("/").pop() ?? "Attachment",
      type: row.type === "file" ? ("file" as const) : ("image" as const),
      order: index,
    }))
    .slice(0, 20);
}

const ORDER_FIELD_TYPES = ["text", "textarea", "tel", "email", "select"] as const;

/** `[{ name, type }]` rows from the Order Forms table. */
function parseOrderFormTemplates(value: string): OrderFormField[] {
  const rows = parseJson(value);
  if (!Array.isArray(rows)) return [];

  const usedKeys = new Set<string>();

  return rows
    .map((row, index) => {
      const raw = row as Record<string, unknown>;
      const label = typeof raw.name === "string" ? raw.name.trim() : "";
      const type = ORDER_FIELD_TYPES.includes(
        raw.type as (typeof ORDER_FIELD_TYPES)[number],
      )
        ? (raw.type as OrderFormField["type"])
        : "text";

      const baseKey =
        label
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "_")
          .replace(/^_+|_+$/g, "")
          .slice(0, 24) || `field_${index + 1}`;

      let key = baseKey;
      let suffix = 2;
      while (usedKeys.has(key)) key = `${baseKey}_${suffix++}`;
      usedKeys.add(key);

      const options =
        type === "select" && Array.isArray(raw.options)
          ? raw.options
              .map((opt) => (typeof opt === "string" ? opt.trim() : ""))
              .filter((opt) => opt.length > 0)
          : [];

      return {
        key,
        label,
        type,
        options,
        required: index < 2,
      } satisfies OrderFormField;
    })
    .filter((field) => field.label.length > 0)
    .slice(0, 20);
}

/** Replaces the business attachments with the ones currently in the form. */
async function syncAttachments(
  businessId: string,
  files: UploadedRow[],
): Promise<string> {
  await Attachment.deleteMany({ parentEntity: "business", parentId: businessId });

  if (files.length === 0) return "";

  await Attachment.insertMany(
    files.map((file) => ({
      parentEntity: "business",
      parentId: businessId,
      url: file.url,
      alt: file.name,
      kind: file.type === "file" ? "file" : "image",
      order: file.order,
    })),
  );

  return files[0]?.url ?? "";
}

export async function createBusinessAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  const t = await getTranslator();

  const name = str(formData.get("name"));
  const details = parseDetails(str(formData.get("details")));
  const orderFormTemplates = parseOrderFormTemplates(str(formData.get("orderForms")));
  const contactPhones = parseContacts(str(formData.get("contacts")));
  const files = parseFiles(str(formData.get("files")));

  if (name.length < 2) return { ok: false, error: t("errors.validation") };

  await connectDB();

  const owned = await countBusinesses(user.id);
  if (owned >= user.maxBusinesses) {
    return {
      ok: false,
      error: t("dashboard.limitReached", { max: user.maxBusinesses }),
    };
  }

  const slug = await uniqueSlug(
    name,
    async (candidate) => Boolean(await Business.exists({ slug: candidate })),
  );

  const business = await Business.create({
    name,
    slug,
    owner: user.id,
    contactPhones,
    details,
    orderFormTemplates,
    status: "visible",
    isActive: true,
  });

  const image = await syncAttachments(business._id.toString(), files);
  if (image) {
    business.image = image;
    await business.save();
  }

  await logActivity({
    businessId: business._id.toString(),
    action: "business.created",
    detail: `**${user.name}** created the business **${business.name}**.`,
    actorId: user.id,
    isRead: true,
  });

  revalidatePath("/businesses");
  revalidatePath("/marketplace");
  redirect(`/businesses/${business._id.toString()}/catalog`);
}

export async function updateBusinessAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  const t = await getTranslator();

  const businessId = str(formData.get("businessId"));
  const name = str(formData.get("name"));
  const details = parseDetails(str(formData.get("details")));
  const orderFormTemplates = parseOrderFormTemplates(str(formData.get("orderForms")));
  const contactPhones = parseContacts(str(formData.get("contacts")));
  const files = parseFiles(str(formData.get("files")));
  const statusInput = str(formData.get("status"));
  const isActiveInput = str(formData.get("isActive"));
  const status: "visible" | "hide" =
    statusInput === "hide" || isActiveInput === "false" || isActiveInput === "off"
      ? "hide"
      : "visible";
  const isActive = status === "visible";

  if (name.length < 2) return { ok: false, error: t("errors.validation") };

  await connectDB();

  const business = await Business.findOne({ _id: businessId, owner: user.id });
  if (!business) return { ok: false, error: t("errors.notFound") };

  const slug = await uniqueSlug(
    name,
    async (candidate) =>
      Boolean(await Business.exists({ slug: candidate, _id: { $ne: businessId } })),
  );

  business.name = name;
  business.slug = slug;
  business.contactPhones = contactPhones;
  business.details = details;
  business.orderFormTemplates = orderFormTemplates;
  business.status = status;
  business.isActive = isActive;
  await business.save();

  const image = await syncAttachments(businessId, files);
  business.image = image;
  await business.save();

  await logActivity({
    businessId,
    action: "business.updated",
    detail: `**${user.name}** updated the business details.`,
    actorId: user.id,
    isRead: true,
  });

  revalidatePath(`/businesses/${businessId}`, "layout");
  revalidatePath(`/businesses/${businessId}/settings`);
  revalidatePath(`/businesses/${businessId}`);
  revalidatePath("/businesses");
  revalidatePath("/marketplace");
  revalidatePath(`/store/${slug}`);

  return { ok: true, message: t("settings.saved") };
}

export async function deleteBusinessAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const businessId = str(formData.get("businessId"));
  const confirmation = str(formData.get("confirmation"));

  await connectDB();

  const business = await Business.findOne({ _id: businessId, owner: user.id }).lean();
  if (!business || business.name !== confirmation) return;

  const productIds = await Catalog.find({ business: businessId })
    .distinct("_id")
    .then((ids) => ids.map((id) => id.toString()));

  await Promise.all([
    Catalog.deleteMany({ business: businessId }),
    Order.deleteMany({ business: businessId }),
    Activity.deleteMany({ business: businessId }),
    Attachment.deleteMany({
      $or: [
        { parentId: businessId, parentEntity: "business" },
        { parentId: { $in: productIds }, parentEntity: "catalog" },
      ],
    }),
  ]);
  await Business.deleteOne({ _id: businessId });

  revalidatePath("/businesses");
  revalidatePath("/marketplace");
  redirect("/businesses");
}

function inferMimeType(url: string): string {
  if (url.startsWith("data:")) {
    const match = url.match(/^data:([^;]+);/);
    if (match) return match[1];
  }
  const cleanUrl = url.split("?")[0].toLowerCase();
  if (cleanUrl.endsWith(".png")) return "image/png";
  if (cleanUrl.endsWith(".webp")) return "image/webp";
  if (cleanUrl.endsWith(".gif")) return "image/gif";
  if (cleanUrl.endsWith(".svg")) return "image/svg+xml";
  if (cleanUrl.endsWith(".avif")) return "image/avif";
  return "image/jpeg";
}

export async function publishStoreToSocialMediaAction(businessId: string): Promise<{
  ok: boolean;
  viewUrl?: string;
  error?: string;
}> {
  const user = await requireUser();
  await connectDB();

  const isObjectId = /^[0-9a-fA-F]{24}$/.test(businessId);
  const business = isObjectId
    ? await Business.findOne({ _id: businessId, owner: user.id })
    : await Business.findOne({ slug: businessId, owner: user.id });
  if (!business) {
    return { ok: false, error: "Business not found or unauthorized." };
  }

  let baseUrl = (process.env.CONTENT_CREATION_APP_BASE_URL || "").trim().replace(/\/+$/, "");
  const apiKey = (process.env.CONTENT_CREATION_MS_INTEGRATION_API_KEY || "").trim();

  if (!baseUrl || !apiKey) {
    return {
      ok: false,
      error:
        "Content creation service is not configured. Please set CONTENT_CREATION_APP_BASE_URL and CONTENT_CREATION_MS_INTEGRATION_API_KEY in .env.",
    };
  }

  if (!baseUrl.startsWith("http://") && !baseUrl.startsWith("https://")) {
    baseUrl = `http://${baseUrl}`;
  }

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/+$/, "");
  const storeUrl = withRemark(`${appUrl}/store/${business.slug}`, "social");

  const lines: string[] = [
    business.name,
    business.category ? `Category: ${business.category}` : null,
    business.location ? `Location: ${business.location}` : null,
  ].filter(Boolean) as string[];

  const details = readDetails(business.details);
  if (details.description && typeof details.description === "string") {
    lines.push(`Description: ${details.description}`);
  }
  for (const [key, val] of Object.entries(details)) {
    if (key !== "description" && val !== undefined && val !== null && val !== "") {
      const label = key.charAt(0).toUpperCase() + key.slice(1);
      lines.push(`${label}: ${Array.isArray(val) ? val.join(", ") : String(val)}`);
    }
  }

  lines.push(`\nBrowse store: ${storeUrl}`);
  const storeTextContent = lines.join("\n");

  // Collect all store images without duplicates
  const imageUrls: string[] = [];
  if (business.image && typeof business.image === "string" && business.image.trim()) {
    imageUrls.push(business.image.trim());
  }

  const attachments = await Attachment.find({
    parentEntity: "business",
    parentId: business._id,
    kind: "image",
  })
    .sort({ order: 1, createdAt: 1 })
    .lean();

  for (const att of attachments) {
    if (att.url && typeof att.url === "string" && att.url.trim()) {
      const trimmed = att.url.trim();
      if (!imageUrls.includes(trimmed)) {
        imageUrls.push(trimmed);
      }
    }
  }

  // If no store-specific images are found, include sample product images from the store
  if (imageUrls.length === 0) {
    const sampleProducts = await Catalog.find({
      business: business._id,
      image: { $exists: true, $ne: "" },
    })
      .limit(5)
      .lean();
    for (const p of sampleProducts) {
      if (
        p.image &&
        typeof p.image === "string" &&
        p.image.trim() &&
        !imageUrls.includes(p.image.trim())
      ) {
        imageUrls.push(p.image.trim());
      }
    }
  }

  const detailsArray: Array<{
    type: "text" | "image";
    text?: string;
    path?: string;
    order: number;
    mime_type?: string;
  }> = [
    {
      type: "text",
      text: storeTextContent,
      order: 1,
    },
  ];

  let currentOrder = 2;
  for (let rawUrl of imageUrls) {
    if (rawUrl.startsWith("/")) {
      rawUrl = `${appUrl}${rawUrl}`;
    }
    detailsArray.push({
      type: "image",
      path: rawUrl,
      order: currentOrder++,
      mime_type: inferMimeType(rawUrl),
    });
  }

  const payload = {
    name: user.name,
    email: user.email,
    content: {
      title: business.name,
      status: "draft" as const,
      details: detailsArray,
      detail: detailsArray,
    },
  };

  try {
    const res = await fetch(`${baseUrl}/api/v1/integrations/contents`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": apiKey,
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      let errMsg = `Failed to publish (${res.status})`;
      try {
        const errorJson = await res.json();
        if (errorJson.detail) {
          errMsg =
            typeof errorJson.detail === "string"
              ? errorJson.detail
              : JSON.stringify(errorJson.detail);
        } else if (errorJson.message) {
          errMsg = errorJson.message;
        }
      } catch {}
      return { ok: false, error: errMsg };
    }

    const data = await res.json();
    if (!data.view_url) {
      return { ok: false, error: "The response did not contain a valid view_url." };
    }

    return { ok: true, viewUrl: data.view_url };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to connect to Content Creation service.",
    };
  }
}

export async function openContentCreatorAction(): Promise<{
  ok: boolean;
  viewUrl?: string;
  error?: string;
}> {
  const user = await requireUser();

  let baseUrl = (process.env.CONTENT_CREATION_APP_BASE_URL || "").trim().replace(/\/+$/, "");
  const apiKey = (process.env.CONTENT_CREATION_MS_INTEGRATION_API_KEY || "").trim();

  if (!baseUrl || !apiKey) {
    return {
      ok: false,
      error:
        "Content creation service is not configured. Please set CONTENT_CREATION_APP_BASE_URL and CONTENT_CREATION_MS_INTEGRATION_API_KEY in .env.",
    };
  }

  if (!baseUrl.startsWith("http://") && !baseUrl.startsWith("https://")) {
    baseUrl = `http://${baseUrl}`;
  }

  const payload = {
    name: user.name,
    email: user.email,
  };

  try {
    const res = await fetch(`${baseUrl}/api/v1/integrations/contents`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": apiKey,
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      let errMsg = `Failed to connect to Content Creator (${res.status})`;
      try {
        const errorJson = await res.json();
        if (errorJson.detail) {
          errMsg =
            typeof errorJson.detail === "string"
              ? errorJson.detail
              : JSON.stringify(errorJson.detail);
        } else if (errorJson.message) {
          errMsg = errorJson.message;
        }
      } catch {}
      return { ok: false, error: errMsg };
    }

    const data = await res.json();
    if (!data.view_url) {
      return { ok: false, error: "The response did not contain a valid view_url." };
    }

    return { ok: true, viewUrl: data.view_url };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to connect to Content Creation service.",
    };
  }
}