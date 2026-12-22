import { getHeaders, supabaseRequest } from "./supabase.js";

export async function getShopStatus() {
  const headers = getHeaders();
  headers["Content-Type"] = "application/json";

  return supabaseRequest("/functions/v1/create-customer-order", {
    method: "POST",
    headers: headers,
    body: JSON.stringify({ action: "shop-status" })
  });
}

export function formatShopHours(status) {
  const weekdays = [
    "zondag",
    "maandag",
    "dinsdag",
    "woensdag",
    "donderdag",
    "vrijdag",
    "zaterdag"
  ];
  const dayName = Number.isInteger(status.dayOfWeek) ? weekdays[status.dayOfWeek] : null;
  if (!status.openingTime || !status.closingTime) {
    return dayName ? dayName + " gesloten" : "Openingstijden zijn nog niet ingesteld";
  }
  return (dayName ? dayName + " " : "")
    + status.openingTime + " – " + status.closingTime;
}
