const supabaseUrl = "https://vttfwwpvrdxapapfwmhc.supabase.co";
const supabaseKey = "sb_publishable_Xr1KWdQZs_D2dcC4Oo9YmQ_O1eUJ0kh";
const sessionKey = "yamie-supabase-session";

export const dishesPath = "/rest/v1/Dishes";

export function getHeaders(accessToken) {
  const headers = {
    apikey: supabaseKey
  };

  if (accessToken) {
    headers.Authorization = "Bearer " + accessToken;
  }

  return headers;
}

export async function supabaseRequest(path, options) {
  const response = await fetch(supabaseUrl + path, options);
  let result = null;

  if (response.status !== 204) {
    try {
      result = await response.json();
    } catch (error) {
      throw new Error("Supabase stuurde een ongeldig antwoord terug.");
    }
  }

  if (!response.ok) {
    throw new Error(
      (result && (result.message || result.msg || result.error_description))
        || "De aanvraag bij Supabase is mislukt."
    );
  }

  return result;
}

export function authRequest(endpoint, data, accessToken) {
  const headers = getHeaders(accessToken);
  headers["Content-Type"] = "application/json";

  const options = {
    method: "POST",
    headers: headers
  };

  if (data) {
    options.body = JSON.stringify(data);
  }

  return supabaseRequest("/auth/v1/" + endpoint, options);
}

export function updatePassword(accessToken, password) {
  const headers = getHeaders(accessToken);
  headers["Content-Type"] = "application/json";

  return supabaseRequest("/auth/v1/user", {
    method: "PUT",
    headers: headers,
    body: JSON.stringify({ password: password })
  });
}

export function clearSavedSession() {
  localStorage.removeItem(sessionKey);
  sessionStorage.removeItem(sessionKey);
}

export function saveSession(result, rememberMe) {
  if (!result.access_token || !result.user) {
    return false;
  }

  const session = {
    access_token: result.access_token,
    refresh_token: result.refresh_token,
    expires_at: Date.now() + (result.expires_in || 3600) * 1000,
    user: result.user
  };

  clearSavedSession();
  const storage = rememberMe ? localStorage : sessionStorage;
  storage.setItem(sessionKey, JSON.stringify(session));
  return true;
}

export function readSavedSession() {
  let saved = localStorage.getItem(sessionKey);
  let storage = localStorage;

  if (!saved) {
    saved = sessionStorage.getItem(sessionKey);
    storage = sessionStorage;
  }

  if (!saved) {
    return null;
  }

  try {
    const session = JSON.parse(saved);
    if (!session.user || !session.access_token) {
      clearSavedSession();
      return null;
    }

    return { session: session, storage: storage };
  } catch (error) {
    clearSavedSession();
    return null;
  }
}

export async function getValidSession() {
  const saved = readSavedSession();
  if (!saved) {
    return null;
  }

  const session = saved.session;
  if (session.expires_at > Date.now()) {
    return session;
  }

  if (!session.refresh_token) {
    clearSavedSession();
    return null;
  }

  const refreshed = await authRequest(
    "token?grant_type=refresh_token",
    { refresh_token: session.refresh_token }
  );

  if (!saveSession(refreshed, saved.storage === localStorage)) {
    clearSavedSession();
    return null;
  }

  return refreshed;
}

export function isOwner(user) {
  const appMetadata = user && user.app_metadata;
  return Boolean(
    appMetadata
    && (appMetadata["is-super-admin"] === true || appMetadata["is-super-admin"] === "true")
  );
}
