type JsonObject = Record<string, unknown>;
type SupabaseConfig = {
  supabaseUrl: string;
  anonKey: string;
  serviceRoleKey: string;
};

const employeeRoles = new Set(["Bezorger", "Keuken"]);
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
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

function getString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isOwner(user: JsonObject): boolean {
  const metadata = user.app_metadata;
  if (!metadata || typeof metadata !== "object") {
    return false;
  }

  const ownerClaim = (metadata as JsonObject)["is-super-admin"];
  return ownerClaim === true || ownerClaim === "true";
}

function isEmployeeRole(value: unknown): value is string {
  return typeof value === "string" && employeeRoles.has(value);
}

function getUserId(value: unknown): string {
  const userId = getString(value);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)
    ? userId
    : "";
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
    return jsonResponse({ message: "Log in met een Eigenaar-account." }, 401);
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
  const action = getString(data.action);
  if (!["create", "update", "delete"].includes(action)) {
    return jsonResponse({ message: "De opgegeven actie wordt niet ondersteund." }, 400);
  }

  const userHeaders = {
    apikey: config.anonKey,
    Authorization: bearerMatch[0]
  };

  try {
    const authResult = await requestJson(
      config.supabaseUrl + "/auth/v1/user",
      userHeaders
    );

    if (!authResult.response.ok || !authResult.data || typeof authResult.data !== "object") {
      return jsonResponse({ message: "Je sessie is ongeldig of verlopen. Log opnieuw in." }, 401);
    }

    const requester = authResult.data as JsonObject;
    if (!isOwner(requester)) {
      return jsonResponse({ message: "Alleen een Eigenaar kan medewerkers beheren." }, 403);
    }

    const adminHeaders = {
      apikey: config.serviceRoleKey,
      Authorization: "Bearer " + config.serviceRoleKey,
      "Content-Type": "application/json"
    };
    const adminUsersPath = config.supabaseUrl + "/auth/v1/admin/users";

    if (action === "create") {
      const name = getString(data.name);
      const email = getString(data.email).toLowerCase();
      const password = typeof data.password === "string" ? data.password : "";
      const role = data.role;

      if (!name || name.length > 100 || !email || !email.includes("@")) {
        return jsonResponse({ message: "Vul een geldige naam en e-mailadres in." }, 400);
      }
      if (password.length < 6) {
        return jsonResponse({ message: "Het wachtwoord moet minimaal 6 tekens bevatten." }, 400);
      }
      if (!isEmployeeRole(role)) {
        return jsonResponse({ message: "Kies een geldige medewerkersrol." }, 400);
      }

      const result = await requestJson(
        adminUsersPath,
        adminHeaders,
        "POST",
        {
          email: email,
          password: password,
          email_confirm: true,
          user_metadata: { name: name },
          app_metadata: { role: role }
        }
      );

      if (!result.response.ok) {
        return jsonResponse(
          { message: getErrorMessage(result.data, "Het medewerkersaccount kon niet worden aangemaakt.") },
          result.response.status
        );
      }

      return jsonResponse({ user: result.data }, 201);
    }

    const userId = getUserId(data.userId);
    if (!userId) {
      return jsonResponse({ message: "Het medewerkersaccount-id is ongeldig." }, 400);
    }

    const currentResult = await requestJson(
      adminUsersPath + "/" + encodeURIComponent(userId),
      adminHeaders
    );
    if (!currentResult.response.ok || !currentResult.data || typeof currentResult.data !== "object") {
      return jsonResponse({ message: "Het medewerkersaccount kon niet worden gevonden." }, 404);
    }

    const currentUser = currentResult.data as JsonObject;
    const currentMetadata = currentUser.app_metadata;
    const currentAppMetadata = currentMetadata && typeof currentMetadata === "object"
      ? currentMetadata as JsonObject
      : {};

    if (!isEmployeeRole(currentAppMetadata.role)) {
      return jsonResponse({ message: "Dit account is geen medewerkersaccount." }, 403);
    }

    if (action === "delete") {
      const result = await requestJson(
        adminUsersPath + "/" + encodeURIComponent(userId),
        adminHeaders,
        "DELETE"
      );

      if (!result.response.ok) {
        return jsonResponse(
          { message: getErrorMessage(result.data, "Het medewerkersaccount kon niet worden verwijderd.") },
          result.response.status
        );
      }

      return jsonResponse({ user_id: userId });
    }

    const name = getString(data.name);
    const email = getString(data.email).toLowerCase();
    const role = data.role;
    const password = data.password;

    if (!name || name.length > 100 || !email || !email.includes("@")) {
      return jsonResponse({ message: "Vul een geldige naam en e-mailadres in." }, 400);
    }
    if (!isEmployeeRole(role)) {
      return jsonResponse({ message: "Kies een geldige medewerkersrol." }, 400);
    }
    if (password !== undefined && (typeof password !== "string" || password.length < 6)) {
      return jsonResponse({ message: "Het wachtwoord moet minimaal 6 tekens bevatten." }, 400);
    }

    const currentUserMetadata = currentUser.user_metadata;
    const userMetadata = currentUserMetadata && typeof currentUserMetadata === "object"
      ? currentUserMetadata as JsonObject
      : {};
    const update: JsonObject = {
      email: email,
      email_confirm: true,
      user_metadata: { ...userMetadata, name: name },
      app_metadata: { ...currentAppMetadata, role: role }
    };
    if (typeof password === "string" && password) {
      update.password = password;
    }

    const result = await requestJson(
      adminUsersPath + "/" + encodeURIComponent(userId),
      adminHeaders,
      "PUT",
      update
    );

    if (!result.response.ok) {
      return jsonResponse(
        { message: getErrorMessage(result.data, "De medewerker kon niet worden bijgewerkt.") },
        result.response.status
      );
    }

    return jsonResponse({ user: result.data });
  } catch (error) {
    return jsonResponse(
      { message: "Supabase-aanvraag mislukt: " + (error as Error).message },
      502
    );
  }
}

Deno.serve(handleRequest);
