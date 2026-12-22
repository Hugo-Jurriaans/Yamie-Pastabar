import { getHeaders, supabaseRequest } from "./supabase.js";

export async function getShopStatus() {
  const result = await supabaseRequest("/functions/v1/create-customer-order", {
    method: "POST",
    headers: {
      ...getHeaders(),
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ action: "shop-status" })
  });

  if (!result || typeof result.isOpen !== "boolean") {
    throw new Error("De openingstijden zijn ongeldig teruggestuurd.");
  }

  return result;
}
