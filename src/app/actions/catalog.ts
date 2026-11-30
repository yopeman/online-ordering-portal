"use server";

import { revalidatePath } from "next/cache";

import { logActivity } from "@/lib/activity";
import { requireUser } from "@/lib/auth/guards";
import { connectDB } from "@/lib/db";
import { Attachment, Business, Catalog, User, readCatalogDetails } from "@/lib/models";
import { countProducts, listAttachments } from "@/lib/queries";
import { uniqueSlug } from "@/lib/slug";
import { getTranslator } from "@/lib/i18n-server";
import { withRemark } from "@/lib/remark";

import type { ActionState } from "./businesses";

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

/** `[{ key, value }]` rows from the product Details table. */
function parseDetails(value: string): Record<string, unknown> {
  const rows = parseJson(value);
  if (!Array.isArray(rows)) return {};

  const details: Record<string, unknown> = {};
  for (const row of rows) {
    const raw = row as Record<string, unknown>;
    const key = typeof raw.key === "string" ? raw.key.trim() : "";
    const value = typeof raw.value === "string" ? raw.value.trim() : "";
    if (key) details[key] = value;
  }
  return details;
}

export interface ProductFile {
  url: string;
  name: string;
  type: "image" | "file";
  order: number;
}

/** Files uploaded through the product drop zone. */
function parseFiles(value: string): ProductFile[] {
  const rows = parseJson(value);
  if (!Array.isArray(rows)) return [];

  return rows
    .map((row) => row as Record<string, unknown>)
    .filter(
      (row) =>
        typeof row.url === "string" &&
        (row.url.startsWith("data:") ||
          row.url.startsWith("/uploads/") ||
          row.url.startsWith("http://") ||
          row.url.startsWith("https://")),
    )
    .map((row, index) => {
      const url = row.url as string;
      const rawName = typeof row.name === "string" ? row.name.trim() : "";
      const name =
        rawName || (url.startsWith("data:") ? "Attachment" : url.split("/").pop() ?? "Attachment");

      return {
        url,
        name,
        type: row.type === "file" ? ("file" as const) : ("image" as const),
        order: index,
      };
    })
    .slice(0, 20);
}

async function syncAttachments(
  productId: string,
  files: ProductFile[],
): Promise<string> {
  await Attachment.deleteMany({ parentEntity: "catalog", parentId: productId });

  if (files.length > 0) {
    await Attachment.insertMany(
      files.map((file) => ({
        parentEntity: "catalog",
        parentId: productId,
        url: file.url,
        alt: file.name,
        kind: file.type,
        order: file.order,
      })),
    );
  }

  return files.find((file) => file.type === "image")?.url ?? "";
}

async function ownedBusiness(businessId: string) {
  const user = await requireUser();
  await connectDB();
  const business = await Business.findOne({ _id: businessId, owner: user.id });
  return { user, business };
}

export async function createProductAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getTranslator();
  const businessId = str(formData.get("businessId"));
  const { user, business } = await ownedBusiness(businessId);

  if (!business) return { ok: false, error: t("errors.notFound") };

  const name = str(formData.get("name"));
  const category = str(formData.get("category"));
  const details = parseDetails(str(formData.get("details")));
  const price = Number(str(formData.get("price")) || 0);
  const currency = str(formData.get("currency")) || "ETB";
  const files = parseFiles(str(formData.get("files")));
  const isActive = str(formData.get("isActive")) !== "false";

  if (name.length < 2) return { ok: false, error: t("errors.validation") };
  if (!Number.isFinite(price) || price < 0) {
    return { ok: false, error: t("errors.validation") };
  }

  const existing = await countProducts(businessId);
  const owner = await User.findById(business.owner).select("maxCatalogs").lean();
  const maxCatalogs = owner?.maxCatalogs ?? 50;

  if (existing >= maxCatalogs) {
    return { ok: false, error: t("dashboard.catalogLimit", { max: maxCatalogs }) };
  }

  const slug = await uniqueSlug(
    name,
    async (candidate) => Boolean(await Catalog.exists({ slug: candidate })),
  );

  const product = await Catalog.create({
    name,
    slug,
    business: businessId,
    category,
    price,
    currency,
    isActive,
    details,
  });

  const image = await syncAttachments(product._id.toString(), files);
  if (image) {
    product.image = image;
    await product.save();
  }

  await logActivity({
    businessId,
    action: "catalog.created",
    detail: `**${user.name}** added the product **${product.name}** (${currency} ${price}).`,
    actorId: user.id,
  });

  revalidatePath(`/businesses/${businessId}/catalog`);
  revalidatePath(`/products/${slug}`);
  revalidatePath(`/store/${business.slug}`);
  revalidatePath("/marketplace");

  return {
    ok: true,
    message: t("settings.saved"),
    product: {
      id: product._id.toString(),
      name: product.name,
      slug: product.slug,
      category: product.category,
      description: typeof details.description === "string" ? details.description : "",
      price: product.price,
      currency: product.currency,
      image: product.image,
      details: product.details as Record<string, unknown>,
    },
  };
}

export async function updateProductAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getTranslator();
  const businessId = str(formData.get("businessId"));
  const productId = str(formData.get("productId"));
  const { user, business } = await ownedBusiness(businessId);

  if (!business) return { ok: false, error: t("errors.notFound") };

  const product = await Catalog.findOne({ _id: productId, business: businessId });
  if (!product) return { ok: false, error: t("errors.notFound") };

  const name = str(formData.get("name"));
  const category = str(formData.get("category"));
  const details = parseDetails(str(formData.get("details")));
  const price = Number(str(formData.get("price")) || 0);
  const currency = str(formData.get("currency")) || "ETB";
  const files = parseFiles(str(formData.get("files")));
  const isActive = str(formData.get("isActive")) !== "false";

  if (name.length < 2) return { ok: false, error: t("errors.validation") };
  if (!Number.isFinite(price) || price < 0) {
    return { ok: false, error: t("errors.validation") };
  }

  const slug = await uniqueSlug(
    name,
    async (candidate) =>
      Boolean(await Catalog.exists({ slug: candidate, _id: { $ne: productId } })),
  );

  product.name = name;
  product.slug = slug;
  product.category = category;
  product.price = price;
  product.currency = currency;
  product.isActive = isActive;
  product.details = { ...readCatalogDetails(product.details), ...details };
  await product.save();

  const image = await syncAttachments(productId, files);
  product.image = image;
  await product.save();

  await logActivity({
    businessId,
    action: "catalog.updated",
    detail: `**${user.name}** updated the product **${product.name}**.`,
    actorId: user.id,
  });

  revalidatePath(`/businesses/${businessId}/catalog`);
  revalidatePath(`/products/${slug}`);
  revalidatePath(`/store/${business.slug}`);
  revalidatePath("/marketplace");

  return {
    ok: true,
    message: t("settings.saved"),
    product: {
      id: product._id.toString(),
      name: product.name,
      slug: product.slug,
      category: product.category,
      description: typeof details.description === "string" ? details.description : "",
      price: product.price,
      currency: product.currency,
      image: product.image,
      details: product.details as Record<string, unknown>,
    },
  };
}

export async function deleteProductAction(formData: FormData): Promise<void> {
  const businessId = str(formData.get("businessId"));
  const productId = str(formData.get("productId"));
  const { user, business } = await ownedBusiness(businessId);

  if (!business) return;

  const product = await Catalog.findOne({ _id: productId, business: businessId });
  if (!product) return;

  await Promise.all([
    Catalog.deleteOne({ _id: productId }),
    Attachment.deleteMany({ parentEntity: "catalog", parentId: productId }),
  ]);

  await logActivity({
    businessId,
    action: "catalog.deleted",
    detail: `**${user.name}** deleted the product **${product.name}**.`,
    actorId: user.id,
  });

  revalidatePath(`/businesses/${businessId}/catalog`);
  revalidatePath(`/store/${business.slug}`);
  revalidatePath("/marketplace");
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

function formatProductText(product: {
  name: string;
  category?: string;
  price: number;
  currency: string;
  details?: Record<string, unknown>;
  orderUrl?: string;
}): string {
  const lines: string[] = [
    product.name,
    product.category ? `Category: ${product.category}` : null,
    `Price: ${product.price} ${product.currency}`,
  ].filter(Boolean) as string[];

  if (product.details && typeof product.details === "object") {
    for (const [key, val] of Object.entries(product.details)) {
      if (val !== undefined && val !== null && val !== "" && key !== "description") {
        const label = key.charAt(0).toUpperCase() + key.slice(1);
        lines.push(`${label}: ${Array.isArray(val) ? val.join(", ") : String(val)}`);
      }
    }
    if (product.details.description) {
      lines.push(`Description: ${String(product.details.description)}`);
    }
  }

  if (product.orderUrl) {
    lines.push(`\nOrder here: ${product.orderUrl}`);
  }

  return lines.join("\n");
}

export async function publishProductToSocialMediaAction(productId: string): Promise<{
  ok: boolean;
  viewUrl?: string;
  error?: string;
}> {
  const user = await requireUser();
  await connectDB();

  const isObjectId = /^[0-9a-fA-F]{24}$/.test(productId);
  const product = isObjectId
    ? await Catalog.findById(productId)
    : await Catalog.findOne({ slug: productId });
  if (!product) {
    return { ok: false, error: "Product not found." };
  }

  const business = await Business.findOne({ _id: product.business, owner: user.id });
  if (!business) {
    return { ok: false, error: "Unauthorized or business not found." };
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
  const orderUrl = withRemark(`${appUrl}/products/${product.slug}`, "social");

  const productDetails = readCatalogDetails(product.details);
  const productTextContent = formatProductText({
    name: product.name,
    category: product.category,
    price: product.price,
    currency: product.currency,
    details: productDetails,
    orderUrl,
  });

  // Collect all product images without duplicates
  const imageUrls: string[] = [];
  if (product.image && typeof product.image === "string" && product.image.trim()) {
    imageUrls.push(product.image.trim());
  }

  const attachments = await Attachment.find({
    parentEntity: "catalog",
    parentId: product._id,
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

  const detailsArray: Array<{
    type: "text" | "image";
    text?: string;
    path?: string;
    order: number;
    mime_type?: string;
  }> = [
    {
      type: "text",
      text: productTextContent,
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
      title: product.name,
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