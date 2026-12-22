import { getHeaders, getValidSession, supabaseRequest } from "./supabase.js";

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

export async function getWeatherStatus() {
  const session = await getValidSession();
  if (!session) {
    throw new Error("Log in om het actuele weer te controleren.");
  }

  const result = await supabaseRequest("/functions/v1/create-customer-order", {
    method: "POST",
    headers: {
      ...getHeaders(session.access_token),
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ action: "weather-status" })
  });

  if (!result
      || typeof result.weatherCode !== "number"
      || !Number.isInteger(result.weatherCode)
      || result.weatherCode < 0
      || result.weatherCode > 99
      || !(result.rainIntensity === null
        || result.rainIntensity === "light"
        || result.rainIntensity === "moderate"
        || result.rainIntensity === "heavy")) {
    throw new Error("De actuele weergegevens zijn ongeldig teruggestuurd.");
  }

  return result;
}
