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

type WeeklyShopHour = {
  day_of_week: number;
  opening_time: string | null;
  closing_time: string | null;
};

type ShopStatus = {
  isOpen: boolean;
  dayOfWeek: number;
  dayName: string;
  date: string;
  isDateClosed: boolean;
  closureReason: string | null;
  openingTime: string | null;
  closingTime: string | null;
};

type WeatherStatus = {
  weatherCode: number;
  rainIntensity: "light" | "moderate" | "heavy" | null;
};

const restaurantOrigin = "4.94727118,52.5107366";
const pdokEndpoint = "https://api.pdok.nl/bzk/locatieserver/search/v3_1/free";
const bikeOsrmEndpoint = "https://routing.openstreetmap.de/routed-bike/route/v1/driving";
const weatherCacheMilliseconds = 10 * 60 * 1000;
const rainIntensityByWeatherCode: Record<number, WeatherStatus["rainIntensity"]> = {
  51: "light",
  53: "moderate",
  55: "heavy",
  56: "light",
  57: "moderate",
  61: "light",
  63: "moderate",
  65: "heavy",
  66: "light",
  67: "heavy",
  80: "light",
  81: "moderate",
  82: "heavy"
};
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};
let weatherCache: { status: WeatherStatus; expiresAt: number } | null = null;
let weatherRequest: Promise<WeatherStatus> | null = null;

class DeliveryRangeError extends Error {
  distanceMeters: number;

  constructor(distanceMeters: number) {
    super("Dit adres ligt buiten ons bezorggebied van 6 km.");
    this.distanceMeters = distanceMeters;
  }
}

class ShopClosedError extends Error {
  constructor(message = "De winkel is momenteel gesloten en neemt geen bestellingen aan.") {
    super(message);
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

function getNetherlandsDayAndTime(): { dayOfWeek: number; time: string; date: string } {
  const date = new Date();
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Amsterdam",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const days: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6
  };

  if (typeof values.weekday !== "string" || days[values.weekday] === undefined
      || typeof values.hour !== "string" || typeof values.minute !== "string"
      || typeof values.year !== "string" || typeof values.month !== "string"
      || typeof values.day !== "string") {
    throw new Error("De Nederlandse datum en tijd konden niet worden bepaald.");
  }

  return {
    dayOfWeek: days[values.weekday],
    time: values.hour + ":" + values.minute,
    date: values.year + "-" + values.month + "-" + values.day
  };
}

function isWithinHours(time: string, openingTime: string | null, closingTime: string | null): boolean {
  if (!openingTime || !closingTime) {
    return false;
  }

  if (closingTime > openingTime) {
    return time >= openingTime && time < closingTime;
  }
  if (closingTime < openingTime) {
    return time >= openingTime;
  }
  return false;
}

async function getShopStatus(config: SupabaseConfig): Promise<ShopStatus> {
  const now = getNetherlandsDayAndTime();
  const previousDay = (now.dayOfWeek + 6) % 7;
  const serviceHeaders = {
    apikey: config.serviceRoleKey,
    Authorization: "Bearer " + config.serviceRoleKey
  };
  const [result, closureResult] = await Promise.all([
    requestJson(
      config.supabaseUrl
        + "/rest/v1/ShopHours?select=day_of_week,opening_time,closing_time&order=day_of_week.asc",
      serviceHeaders
    ),
    requestJson(
      config.supabaseUrl
        + "/rest/v1/ShopClosures?select=closed_date,reason&closed_date=eq."
        + now.date
        + "&limit=1",
      serviceHeaders
    )
  ]);

  if (!result.response.ok || !Array.isArray(result.data)) {
    throw new Error(getErrorMessage(result.data, "De openingstijden konden niet worden geladen."));
  }
  if (!closureResult.response.ok || !Array.isArray(closureResult.data)) {
    throw new Error(getErrorMessage(closureResult.data, "De sluitingsdagen konden niet worden geladen."));
  }

  const hours = result.data.filter((row): row is WeeklyShopHour =>
    Boolean(row)
    && typeof row === "object"
    && Number.isInteger((row as WeeklyShopHour).day_of_week)
  );
  const today = hours.find((row) => row.day_of_week === now.dayOfWeek);
  const yesterday = hours.find((row) => row.day_of_week === previousDay);
  const dateClosure = closureResult.data[0] as JsonObject | undefined;
  const todayOpeningTime = today?.opening_time?.slice(0, 5) || null;
  const todayClosingTime = today?.closing_time?.slice(0, 5) || null;
  const yesterdayOpeningTime = yesterday?.opening_time?.slice(0, 5) || null;
  const yesterdayClosingTime = yesterday?.closing_time?.slice(0, 5) || null;
  const isOpenToday = Boolean(today && isWithinHours(now.time, todayOpeningTime, todayClosingTime));
  const isOpenFromPreviousDay = Boolean(
    yesterday
    && yesterdayOpeningTime
    && yesterdayClosingTime
    && yesterdayOpeningTime > yesterdayClosingTime
    && now.time < yesterdayClosingTime
  );

  return {
    isOpen: !dateClosure && (isOpenToday || isOpenFromPreviousDay),
    dayOfWeek: now.dayOfWeek,
    dayName: new Intl.DateTimeFormat("nl-NL", {
      timeZone: "Europe/Amsterdam",
      weekday: "long"
    }).format(new Date()),
    date: now.date,
    isDateClosed: Boolean(dateClosure),
    closureReason: typeof dateClosure?.reason === "string" ? dateClosure.reason : null,
    openingTime: todayOpeningTime,
    closingTime: todayClosingTime
  };
}

async function getWeatherStatus(): Promise<WeatherStatus> {
  if (weatherCache && weatherCache.expiresAt > Date.now()) {
    return weatherCache.status;
  }
  if (weatherRequest) {
    return weatherRequest;
  }

  weatherRequest = fetchWeatherStatus();
  try {
    const status = await weatherRequest;
    weatherCache = {
      status: status,
      expiresAt: Date.now() + weatherCacheMilliseconds
    };
    return status;
  } finally {
    weatherRequest = null;
  }
}

async function fetchWeatherStatus(): Promise<WeatherStatus> {
  const search = new URLSearchParams({
    latitude: "52.5107366",
    longitude: "4.94727118",
    current: "weather_code",
    timezone: "Europe/Amsterdam"
  });
  const response = await fetch(
    "https://api.open-meteo.com/v1/forecast?" + search.toString()
  );
  const result = await readJson(response);
  if (!response.ok || !result || typeof result !== "object") {
    throw new Error(getErrorMessage(result, "Open-Meteo kon het actuele weer niet ophalen."));
  }

  const current = (result as JsonObject).current;
  if (!current || typeof current !== "object") {
    throw new Error("Open-Meteo stuurde geen actuele weergegevens terug.");
  }

  const weatherCode = (current as JsonObject).weather_code;
  if (typeof weatherCode !== "number"
      || !Number.isInteger(weatherCode)
      || weatherCode < 0
      || weatherCode > 99) {
    throw new Error("Open-Meteo stuurde een ongeldige weercode terug.");
  }

  return {
    weatherCode: weatherCode,
    rainIntensity: rainIntensityByWeatherCode[weatherCode] || null
  };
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
  if (action !== "quote" && action !== "create"
      && action !== "shop-status" && action !== "weather-status") {
    return jsonResponse({ message: "De opgegeven actie wordt niet ondersteund." }, 400);
  }

  try {
    if (action === "shop-status") {
      return jsonResponse(await getShopStatus(config));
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

    if (action === "weather-status") {
      return jsonResponse(await getWeatherStatus());
    }

    const address = normalizeAddress(data);
    if (!address) {
      return jsonResponse({ message: "Vul een geldige Nederlandse postcode en huisnummer in." }, 400);
    }

    if (action === "quote") {
      const quote = await calculateDeliveryQuote(address);
      return jsonResponse({ ...quote });
    }

    const initialShopStatus = await getShopStatus(config);
    if (!initialShopStatus.isOpen) {
      throw new ShopClosedError(initialShopStatus.isDateClosed
        ? "De winkel is op deze datum gesloten en neemt geen bestellingen aan."
        : undefined);
    }

    const items = normalizeCartItems(data.items);
    if (!items) {
      return jsonResponse({ message: "Je bestelling bevat geen geldige gerechten." }, 400);
    }

    const quote = await calculateDeliveryQuote(address);
    const finalShopStatus = await getShopStatus(config);
    if (!finalShopStatus.isOpen) {
      throw new ShopClosedError(finalShopStatus.isDateClosed
        ? "De winkel is op deze datum gesloten en neemt geen bestellingen aan."
        : undefined);
    }

    const adminHeaders = {
      apikey: config.serviceRoleKey,
      Authorization: "Bearer " + config.serviceRoleKey,
      "Content-Type": "application/json"
    };
    const orderResult = await requestJson(
      config.supabaseUrl + "/rest/v1/rpc/create_customer_order",
      adminHeaders,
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
      return jsonResponse({ message: error.message }, 403);
    }
    if (action === "shop-status") {
      return jsonResponse(
        { message: "Openingstijden controleren is mislukt: " + (error as Error).message },
        502
      );
    }
    if (action === "weather-status") {
      return jsonResponse(
        { message: "Het actuele weer controleren is mislukt: " + (error as Error).message },
        502
      );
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
