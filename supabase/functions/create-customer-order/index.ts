type JsonObject = Record<string, unknown>;

type SupabaseConfig = {
  supabaseUrl: string;
  anonKey: string;
  serviceRoleKey: string;
};

type DeliveryAddress = {
  postcode: string;
  houseNumber: number;
  addition: string;
};

type ResolvedAddress = {
  label: string;
  longitude: number;
  latitude: number;
};

type DeliveryQuote = {
  address: string;
  distanceMeters: number;
  deliveryFee: number;
};

type CartItem = {
  dishId: string;
  quantity: number;
};

type ShopStatus = {
  isOpen: boolean;
  dayOfWeek: number;
  openingTime: string | null;
  closingTime: string | null;
};

const restaurantOrigin = "4.94727118,52.5107366";
const pdokEndpoint = "https://api.pdok.nl/bzk/locatieserver/search/v3_1/free";
const bikeOsrmEndpoint = "https://routing.openstreetmap.de/routed-bike/route/v1/driving";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};

class DeliveryRangeError extends Error {
  distanceMeters: number;

  constructor(distanceMeters: number) {
    super("Dit adres ligt buiten ons bezorggebied van 6 km.");
    this.distanceMeters = distanceMeters;
  }
}

class ShopClosedError extends Error {
  constructor() {
    super("De winkel is momenteel gesloten en neemt geen bestellingen aan.");
  }
}

function jsonResponse(body: JsonObject, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status: status,
    headers: corsHeaders
  });
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) {
    return null;
  }

  try {
    return JSON.parse(text);
  } catch {
    return { message: text };
  }
}

function getErrorMessage(data: unknown, fallback: string): string {
  if (!data || typeof data !== "object") {
    return fallback;
  }

  const result = data as JsonObject;
  const message = result.message || result.msg || result.error_description;
  return typeof message === "string" ? message : fallback;
}

function getConfig(): SupabaseConfig {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    throw new Error("De Supabase-omgevingsvariabelen voor de functie ontbreken.");
  }

  return {
    supabaseUrl: supabaseUrl.replace(/\/+$/, ""),
    anonKey: anonKey,
    serviceRoleKey: serviceRoleKey
  };
}

async function requestJson(
  url: string,
  headers: HeadersInit,
  method = "GET",
  body?: JsonObject
): Promise<{ response: Response; data: unknown }> {
  const response = await fetch(url, {
    method: method,
    headers: headers,
    body: body ? JSON.stringify(body) : undefined
  });

  return {
    response: response,
    data: await readJson(response)
  };
}

function getServiceRoleHeaders(config: SupabaseConfig): HeadersInit {
  return {
    apikey: config.serviceRoleKey,
    Authorization: "Bearer " + config.serviceRoleKey,
    "Content-Type": "application/json"
  };
}

function getMinutesFromTime(value: unknown): number | null {
  if (typeof value !== "string") {
    return null;
  }

  const match = value.match(/^(\d{2}):(\d{2})/);
  if (!match) {
    return null;
  }

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) {
    return null;
  }

  return hours * 60 + minutes;
}

function getNetherlandsMinutes(date: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Amsterdam",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date);
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  const minute = Number(parts.find((part) => part.type === "minute")?.value);

  if (!Number.isInteger(hour) || !Number.isInteger(minute)) {
    throw new Error("De Nederlandse lokale tijd kon niet worden bepaald.");
  }
  return hour * 60 + minute;
}

function getNetherlandsDayOfWeek(date: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Amsterdam",
    weekday: "short"
  }).formatToParts(date);
  const weekday = parts.find((part) => part.type === "weekday")?.value;
  const dayNumbers: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6
  };
  const dayOfWeek = weekday ? dayNumbers[weekday] : undefined;

  if (dayOfWeek === undefined) {
    throw new Error("De Nederlandse weekdag kon niet worden bepaald.");
  }
  return dayOfWeek;
}

async function getShopStatus(config: SupabaseConfig): Promise<ShopStatus> {
  const now = new Date();
  const dayOfWeek = getNetherlandsDayOfWeek(now);
  const currentMinutes = getNetherlandsMinutes(now);
  const result = await requestJson(
    config.supabaseUrl
      + "/rest/v1/ShopHours?select=opening_time,closing_time&day_of_week=eq."
      + dayOfWeek,
    getServiceRoleHeaders(config)
  );
  if (!result.response.ok || !Array.isArray(result.data) || result.data.length > 1) {
    throw new Error(getErrorMessage(result.data, "De openingstijden konden niet worden gecontroleerd."));
  }

  const setting = result.data[0] as JsonObject | undefined;
  const openingTime = setting && typeof setting.opening_time === "string"
    ? setting.opening_time
    : null;
  const closingTime = setting && typeof setting.closing_time === "string"
    ? setting.closing_time
    : null;
  if (!openingTime || !closingTime) {
    return {
      isOpen: false,
      dayOfWeek: dayOfWeek,
      openingTime: null,
      closingTime: null
    };
  }

  const openingMinutes = getMinutesFromTime(openingTime);
  const closingMinutes = getMinutesFromTime(closingTime);
  if (openingMinutes === null || closingMinutes === null || openingMinutes === closingMinutes) {
    throw new Error("De ingestelde winkelopeningstijden zijn ongeldig.");
  }

  const isOpen = closingMinutes > openingMinutes
    ? currentMinutes >= openingMinutes && currentMinutes < closingMinutes
    : currentMinutes >= openingMinutes || currentMinutes < closingMinutes;

  return {
    isOpen: isOpen,
    dayOfWeek: dayOfWeek,
    openingTime: openingTime.slice(0, 5),
    closingTime: closingTime.slice(0, 5)
  };
}

async function requireShopOpen(config: SupabaseConfig): Promise<void> {
  const status = await getShopStatus(config);
  if (!status.isOpen) {
    throw new ShopClosedError();
  }
}

function normalizeAddress(data: JsonObject): DeliveryAddress | null {
  const postcode = typeof data.postcode === "string"
    ? data.postcode.replace(/\s+/g, "").toUpperCase()
    : "";
  const houseNumberValue = String(data.houseNumber || "").trim();
  const addition = typeof data.addition === "string" ? data.addition.trim() : "";

  if (!/^\d{4}[A-Z]{2}$/.test(postcode)
      || !/^\d{1,5}$/.test(houseNumberValue)
      || addition.length > 10) {
    return null;
  }

  return {
    postcode: postcode,
    houseNumber: Number(houseNumberValue),
    addition: addition
  };
}

function isMatchingAddition(doc: JsonObject, addition: string): boolean {
  if (!addition) {
    return true;
  }

  const normalizedAddition = addition.toUpperCase();
  return String(doc.huisletter || "").toUpperCase() === normalizedAddition
    || String(doc.huisnummertoevoeging || "").toUpperCase() === normalizedAddition;
}

async function findDeliveryAddress(address: DeliveryAddress): Promise<ResolvedAddress> {
  const search = new URLSearchParams({
    q: "postcode:" + address.postcode + " AND huisnummer:" + address.houseNumber,
    rows: "10",
    fl: "weergavenaam,centroide_ll,postcode,huisnummer,huisletter,huisnummertoevoeging"
  });
  const response = await fetch(pdokEndpoint + "?" + search.toString());
  const result = await readJson(response);

  if (!response.ok || !result || typeof result !== "object") {
    throw new Error("De adresservice van PDOK is tijdelijk niet beschikbaar.");
  }

  const responseData = (result as JsonObject).response;
  const docs = responseData && typeof responseData === "object"
    ? (responseData as JsonObject).docs
    : null;

  if (!Array.isArray(docs)) {
    throw new Error("PDOK stuurde een ongeldig adresresultaat terug.");
  }

  const matches = docs.filter((doc) =>
    doc
    && typeof doc === "object"
    && String((doc as JsonObject).postcode || "").replace(/\s+/g, "").toUpperCase() === address.postcode
    && Number((doc as JsonObject).huisnummer) === address.houseNumber
    && isMatchingAddition(doc as JsonObject, address.addition)
  );

  if (matches.length === 0) {
    throw new Error("Geen adres gevonden voor deze postcode en dit huisnummer.");
  }
  if (matches.length > 1) {
    throw new Error("Er zijn meerdere adressen gevonden. Vul de huisnummertoevoeging in.");
  }

  const match = matches[0] as JsonObject;
  const label = match.weergavenaam;
  const centroid = match.centroide_ll;
  const point = typeof centroid === "string"
    ? centroid.match(/^POINT\((-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)\)$/)
    : null;

  if (typeof label !== "string" || !point) {
    throw new Error("PDOK kon geen geldige locatie voor dit adres bepalen.");
  }

  return {
    label: label,
    longitude: Number(point[1]),
    latitude: Number(point[2])
  };
}

async function calculateDeliveryQuote(address: DeliveryAddress): Promise<DeliveryQuote> {
  const destination = await findDeliveryAddress(address);
  const routeUrl = bikeOsrmEndpoint
    + "/" + restaurantOrigin
    + ";" + destination.longitude + "," + destination.latitude
    + "?overview=false&steps=false&alternatives=false";
  const response = await fetch(routeUrl);
  const result = await readJson(response);

  if (!response.ok || !result || typeof result !== "object") {
    throw new Error("De fietsroute kon niet worden berekend.");
  }

  const routes = (result as JsonObject).routes;
  if ((result as JsonObject).code !== "Ok" || !Array.isArray(routes) || !routes[0]) {
    throw new Error("Er kon geen fietsroute naar dit adres worden gevonden.");
  }

  const distance = (routes[0] as JsonObject).distance;
  if (typeof distance !== "number" || !Number.isFinite(distance) || distance < 0) {
    throw new Error("De fietsroute gaf een ongeldige afstand terug.");
  }

  const distanceMeters = Math.ceil(distance);
  if (distanceMeters > 6000) {
    throw new DeliveryRangeError(distanceMeters);
  }

  return {
    address: destination.label,
    distanceMeters: distanceMeters,
    deliveryFee: distanceMeters > 3000 ? 3.50 : 2.50
  };
}

function normalizeCartItems(value: unknown): CartItem[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > 30) {
    return null;
  }

  const items = value.map((item) => {
    if (!item || typeof item !== "object") {
      return null;
    }

    const data = item as JsonObject;
    const dishId = String(data.dishId || "").trim();
    const quantity = data.quantity;

    if (!/^[a-zA-Z0-9-]{1,80}$/.test(dishId)
        || typeof quantity !== "number"
        || !Number.isInteger(quantity)
        || quantity < 1
        || quantity > 99) {
      return null;
    }

    return { dishId: dishId, quantity: quantity };
  });

  return items.every((item) => item !== null) ? items as CartItem[] : null;
}

async function handleRequest(request: Request): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse({ message: "Deze aanvraagmethode wordt niet ondersteund." }, 405);
  }

  let config: SupabaseConfig;
  try {
    config = getConfig();
  } catch (error) {
    return jsonResponse({ message: (error as Error).message }, 500);
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonResponse({ message: "De aanvraag bevat geen geldige JSON." }, 400);
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return jsonResponse({ message: "De aanvraaggegevens zijn ongeldig." }, 400);
  }

  const data = payload as JsonObject;
  const action = data.action;
  if (action !== "shop-status" && action !== "quote" && action !== "create") {
    return jsonResponse({ message: "De opgegeven actie wordt niet ondersteund." }, 400);
  }

  try {
    if (action === "shop-status") {
      const shopStatus = await getShopStatus(config);
      const weekdayNames = [
        "zondag",
        "maandag",
        "dinsdag",
        "woensdag",
        "donderdag",
        "vrijdag",
        "zaterdag"
      ];
      const weekdayName = weekdayNames[shopStatus.dayOfWeek];
      return jsonResponse({
        ...shopStatus,
        message: shopStatus.isOpen
          ? "We zijn open op " + weekdayName + " voor bestellingen."
          : shopStatus.openingTime && shopStatus.closingTime
            ? "Vandaag (" + weekdayName + ") zijn we gesloten. Onze openingstijden zijn "
              + shopStatus.openingTime + " tot " + shopStatus.closingTime + "."
            : "We zijn vandaag (" + weekdayName + ") gesloten. Bestellen is momenteel niet mogelijk."
      });
    }

    const authorization = request.headers.get("Authorization");
    const bearerMatch = authorization && authorization.match(/^Bearer\s+(.+)$/i);
    if (!bearerMatch) {
      return jsonResponse({ message: "Log in om je bestelling te plaatsen." }, 401);
    }

    const userHeaders = {
      apikey: config.anonKey,
      Authorization: bearerMatch[0]
    };
    const authResult = await requestJson(
      config.supabaseUrl + "/auth/v1/user",
      userHeaders
    );

    if (!authResult.response.ok || !authResult.data || typeof authResult.data !== "object") {
      return jsonResponse({ message: "Je sessie is ongeldig of verlopen. Log opnieuw in." }, 401);
    }

    const customer = authResult.data as JsonObject;
    if (typeof customer.id !== "string") {
      return jsonResponse({ message: "Je account kon niet worden gecontroleerd." }, 401);
    }

    const address = normalizeAddress(data);
    if (!address) {
      return jsonResponse({ message: "Vul een geldige Nederlandse postcode en huisnummer in." }, 400);
    }

    if (action === "quote") {
      const quote = await calculateDeliveryQuote(address);
      return jsonResponse({ ...quote });
    }

    await requireShopOpen(config);

    const items = normalizeCartItems(data.items);
    if (!items) {
      return jsonResponse({ message: "Je bestelling bevat geen geldige gerechten." }, 400);
    }

    const quote = await calculateDeliveryQuote(address);
    await requireShopOpen(config);
    const orderResult = await requestJson(
      config.supabaseUrl + "/rest/v1/rpc/create_customer_order",
      getServiceRoleHeaders(config),
      "POST",
      {
        p_user_id: customer.id,
        p_postcode: address.postcode,
        p_house_number: address.houseNumber,
        p_house_addition: address.addition || null,
        p_delivery_address: quote.address,
        p_distance_meters: quote.distanceMeters,
        p_items: items.map((item) => ({
          dish_id: item.dishId,
          quantity: item.quantity
        }))
      }
    );

    if (!orderResult.response.ok || !orderResult.data || typeof orderResult.data !== "object") {
      return jsonResponse(
        { message: getErrorMessage(orderResult.data, "De bestelling kon niet worden opgeslagen.") },
        orderResult.response.status >= 400 && orderResult.response.status < 500
          ? orderResult.response.status
          : 500
      );
    }

    return jsonResponse({ order: orderResult.data });
  } catch (error) {
    if (error instanceof ShopClosedError) {
      return jsonResponse({ message: error.message, isOpen: false }, 403);
    }
    if (error instanceof DeliveryRangeError) {
      return jsonResponse({
        message: error.message,
        distanceMeters: error.distanceMeters
      }, 422);
    }

    return jsonResponse(
      { message: "Adrescontrole of bestelling is mislukt: " + (error as Error).message },
      502
    );
  }
}

Deno.serve(handleRequest);
