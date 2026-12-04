"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/session";
import { getEntitlements } from "@/lib/plans";
import { setFeatureEnabled } from "@/lib/features";

const toggleSchema = z.object({
  key: z.string().min(1).max(64),
  enabled: z.boolean(),
});

export interface FeatureToggleResult {
  ok: boolean;
  error?: string;
}

/**
 * Persists a module activation toggle for the signed-in user.
 * Enforced server-side: Pro-only modules cannot be enabled on Free.
 */
export async function toggleFeature(input: {
  key: string;
  enabled: boolean;
}): Promise<FeatureToggleResult> {
  const context = await requireUser();
  const parsed = toggleSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "درخواست نامعتبر است" };

  const { entitlements } = await getEntitlements(context.user.id, context.user.role);
  // Feature Management itself is a Pro-exclusive capability.
  if (entitlements.plan !== "PRO") {
    return { ok: false, error: "مدیریت امکانات ویژه نسخه حرفه‌ای است" };
  }
  const result = await setFeatureEnabled(
    context.user.id,
    entitlements.plan,
    parsed.data.key,
    parsed.data.enabled,
  );
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/settings/features");
  revalidatePath("/dashboard");
  return { ok: true };
}
