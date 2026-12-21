type JsonObject = Record<string, unknown>;

type SupabaseConfig = {
  supabaseUrl: string;
  anonKey: string;
  serviceRoleKey: string;
};

type OrderStatus = "received" | "preparing" | "ready_for_delivery" | "out_for_delivery" | "delivered" | "completed";
type EmployeeRole = "Keuken" | "Bezorger";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};

const activeStatuses: Record<EmployeeRole, OrderStatus[]> = {
  Keuken: ["received", "preparing"],
  Bezorger: ["ready_for_delivery", "out_for_delivery", "delivered"]
};

const expectedStatuses: Record<EmployeeRole, Record<string, OrderStatus>> = {
  Keuken: {
    preparing: "received",
    ready_for_delivery: "preparing"
  },
  Bezorger: {
    out_for_delivery: "ready_for_delivery",
    delivered: "out_for_delivery",
    completed: "delivered"
  }
};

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

function getAdminHeaders(config: SupabaseConfig): HeadersInit {
  return {
    apikey: config.serviceRoleKey,
    Authorization: "Bearer " + config.serviceRoleKey,
    "Content-Type": "application/json"
  };
}

async function getEmployeeRole(config: SupabaseConfig, userId: string): Promise<EmployeeRole | null> {
  const result = await requestJson(
    config.supabaseUrl
      + "/rest/v1/Employees?select=role&user_id=eq."
      + encodeURIComponent(userId),
    getAdminHeaders(config)
  );

  if (!result.response.ok) {
    throw new Error(getErrorMessage(result.data, "De medewerkersrol kon niet worden gecontroleerd."));
  }
  if (!Array.isArray(result.data) || result.data.length > 1) {
    throw new Error("Supabase stuurde een ongeldig medewerkersprofiel terug.");
  }

  const role = result.data[0] && (result.data[0] as JsonObject).role;
  return role === "Keuken" || role === "Bezorger" ? role : null;
}

async function getActiveOrders(
  config: SupabaseConfig,
  role: EmployeeRole
): Promise<JsonObject[]> {
  const statuses = activeStatuses[role];
  const orderFields = role === "Bezorger"
    ? "id,status,created_at,delivery_address,postcode,house_number,house_addition,distance_meters,delivery_fee,subtotal,total"
    : "id,status,created_at,subtotal,delivery_fee,total";
  const orderResult = await requestJson(
    config.supabaseUrl
      + "/rest/v1/Orders?select=" + orderFields
      + "&status=in.(" + statuses.join(",") + ")"
      + "&order=created_at.asc",
    getAdminHeaders(config)
  );

  if (!orderResult.response.ok || !Array.isArray(orderResult.data)) {
    throw new Error(getErrorMessage(orderResult.data, "Bestellingen konden niet worden geladen."));
  }
  if (orderResult.data.length === 0) {
    return [];
  }

  const orders = orderResult.data as JsonObject[];
  const orderIds = orders.map((order) => String(order.id)).join(",");
  const itemResult = await requestJson(
    config.supabaseUrl
      + "/rest/v1/OrderItems?select=order_id,dish_id,dish_title,unit_price,quantity"
      + "&order_id=in.(" + encodeURIComponent(orderIds) + ")",
    getAdminHeaders(config)
  );

  if (!itemResult.response.ok || !Array.isArray(itemResult.data)) {
    throw new Error(getErrorMessage(itemResult.data, "Bestelregels konden niet worden geladen."));
  }

  const items = itemResult.data as JsonObject[];
  return orders.map((order) => ({
    ...order,
    items: items.filter((item) => String(item.order_id) === String(order.id))
  }));
}

function getExpectedStatus(role: EmployeeRole, newStatus: unknown): OrderStatus | null {
  if (typeof newStatus !== "string") {
    return null;
  }

  return expectedStatuses[role][newStatus] || null;
}

async function updateOrderStatus(
  config: SupabaseConfig,
  userId: string,
  role: EmployeeRole,
  data: JsonObject
): Promise<unknown> {
  const orderId = data.orderId;
  const newStatus = data.status;
  const expectedStatus = getExpectedStatus(role, newStatus);

  if (typeof orderId !== "number"
      || !Number.isSafeInteger(orderId)
      || orderId < 1
      || !expectedStatus
      || typeof newStatus !== "string") {
    throw new Error("De statuswijziging is ongeldig of niet toegestaan.");
  }

  const result = await requestJson(
    config.supabaseUrl + "/rest/v1/rpc/update_customer_order_status",
    getAdminHeaders(config),
    "POST",
    {
      p_user_id: userId,
      p_order_id: Number(orderId),
      p_expected_status: expectedStatus,
      p_new_status: newStatus
    }
  );

  if (!result.response.ok || !result.data || typeof result.data !== "object") {
    throw new Error(getErrorMessage(result.data, "De bestelstatus kon niet worden gewijzigd."));
  }

  return result.data;
}

async function handleRequest(request: Request): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse({ message: "Deze aanvraagmethode wordt niet ondersteund." }, 405);
  }

  const authorization = request.headers.get("Authorization");
  const bearerMatch = authorization && authorization.match(/^Bearer\s+(.+)$/i);
  if (!bearerMatch) {
    return jsonResponse({ message: "Log in met een medewerkersaccount." }, 401);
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
  if (data.action !== "list" && data.action !== "update-status") {
    return jsonResponse({ message: "De opgegeven actie wordt niet ondersteund." }, 400);
  }

  try {
    const userResult = await requestJson(
      config.supabaseUrl + "/auth/v1/user",
      {
        apikey: config.anonKey,
        Authorization: bearerMatch[0]
      }
    );

    if (!userResult.response.ok || !userResult.data || typeof userResult.data !== "object") {
      return jsonResponse({ message: "Je sessie is ongeldig of verlopen. Log opnieuw in." }, 401);
    }

    const userId = (userResult.data as JsonObject).id;
    if (typeof userId !== "string") {
      return jsonResponse({ message: "Je medewerkersaccount kon niet worden gecontroleerd." }, 401);
    }

    const role = await getEmployeeRole(config, userId);
    if (!role) {
      return jsonResponse({ message: "Deze pagina is alleen beschikbaar voor bevoegde medewerkers." }, 403);
    }

    if (data.action === "list") {
      const orders = await getActiveOrders(config, role);
      return jsonResponse({ orders: orders });
    }

    const order = await updateOrderStatus(config, userId, role, data);
    return jsonResponse({ order: order });
  } catch (error) {
    return jsonResponse(
      { message: "Bestellingen verwerken is mislukt: " + (error as Error).message },
      502
    );
  }
}

Deno.serve(handleRequest);
